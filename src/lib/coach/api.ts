/** Claude avec la clé API du joueur, directement depuis l'appareil, via le SDK officiel. */
import type { z } from 'zod';
import { modelInfo } from './models';
import { CoachError, type Answer, type AskOptions, type CoachProvider, type Effort, type Turn, type Usage } from './types';

/** L'effort moyen suffit au diagnostic : au-delà, la clé du joueur paie surtout de la réflexion en plus. */
const EFFORT: Record<Effort, 'low' | 'medium'> = { rapide: 'low', normal: 'medium', profond: 'medium' };
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';

interface RawUsage {
  input_tokens: number;
  output_tokens: number;
  cache_read_input_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
}

function costOf(model: string, u: RawUsage): Usage {
  const p = modelInfo(model);
  const read = u.cache_read_input_tokens ?? 0;
  const write = u.cache_creation_input_tokens ?? 0;
  const cost = (u.input_tokens * p.input + write * p.input * 1.25 + read * p.cacheRead + u.output_tokens * p.output) / 1e6;
  return { input: u.input_tokens + read + write, output: u.output_tokens, cost };
}

const addUsage = (a: Usage | null, b: Usage): Usage =>
  a ? { input: a.input + b.input, output: a.output + b.output, cost: (a.cost ?? 0) + (b.cost ?? 0) } : b;

type Sdk = typeof import('@anthropic-ai/sdk');

/** Traduit les erreurs typées du SDK, de la plus précise à la plus générale. */
function translate(e: unknown, sdk: Sdk): CoachError {
  const A = sdk.default;
  if (e instanceof CoachError) return e;
  if (e instanceof A.APIUserAbortError) return new CoachError('annule');
  if (e instanceof A.AuthenticationError) return new CoachError('cle');
  if (e instanceof A.PermissionDeniedError || e instanceof A.NotFoundError) return new CoachError('modele', e.message);
  if (e instanceof A.RateLimitError) return new CoachError('limite');
  if (e instanceof A.APIConnectionError) return new CoachError('reseau');
  if (e instanceof A.APIError) {
    if (e.type === 'billing_error') return new CoachError('credit');
    return new CoachError(e.status !== undefined && e.status >= 500 ? 'reseau' : 'autre', e.message);
  }
  if (e instanceof DOMException && e.name === 'AbortError') return new CoachError('annule');
  return new CoachError('autre', e instanceof Error ? e.message : String(e));
}

const isCut = (reason: string | null): boolean => reason === 'max_tokens' || reason === 'model_context_window_exceeded';

/** Vérifie la fin du message : on n'utilise une réponse structurée que si elle est complète. */
function checkStop(reason: string | null): void {
  if (reason === 'end_turn' || reason === 'stop_sequence') return;
  if (reason === 'refusal') throw new CoachError('refus');
  if (isCut(reason)) throw new CoachError('long');
  throw new CoachError('format', String(reason));
}

export function apiProvider(apiKey: string, model: string): CoachProvider {
  const load = async () => {
    const [sdk, helpers] = await Promise.all([import('@anthropic-ai/sdk'), import('@anthropic-ai/sdk/helpers/beta/zod')]);
    // La clé ne quitte l'appareil que pour l'API de Claude : c'est le cas prévu par cette option.
    const client = new sdk.default({ apiKey, dangerouslyAllowBrowser: true });
    return { sdk, client, ...helpers };
  };
  const relay = modelInfo(model).fallback ? { betas: [FALLBACK_BETA], fallbacks: 'default' as const } : {};

  return {
    kind: 'cle',

    async json<T>(system: string, prompt: string, schema: z.ZodType<T>, o: AskOptions): Promise<Answer<T>> {
      const { sdk, client, betaZodOutputFormat } = await load();
      try {
        const stream = client.beta.messages.stream(
          {
            model,
            max_tokens: 32000,
            system,
            messages: [{ role: 'user', content: prompt }],
            output_config: { effort: EFFORT[o.effort], format: betaZodOutputFormat(schema) },
            ...relay,
          },
          { signal: o.signal },
        );
        if (o.onText) stream.on('text', (_delta, full) => o.onText!(full));
        const message = await stream.finalMessage();
        checkStop(message.stop_reason);
        const value = message.parsed_output as T | null | undefined;
        if (value === null || value === undefined) throw new CoachError('format');
        return { value, model: message.model, usage: costOf(message.model, message.usage) };
      } catch (e) {
        throw translate(e, sdk);
      }
    },

    async text(system: string, turns: Turn[], o: AskOptions): Promise<Answer<string>> {
      const { sdk, client, betaZodTool } = await load();
      const request = {
        model,
        max_tokens: 16000,
        system,
        messages: turns.map((t) => ({ role: t.role, content: t.text })),
        output_config: { effort: EFFORT[o.effort] },
        cache_control: { type: 'ephemeral' as const },
        ...relay,
      };
      let usage: Usage | null = null;
      let served: string | null = null;
      let done = '';
      let cut = false;
      type Stream = ReturnType<typeof client.beta.messages.stream>;
      /** Lit un message jusqu'au bout ; renvoie vrai s'il attend le résultat d'un outil. */
      const read = async (stream: Stream): Promise<boolean> => {
        for await (const event of stream) {
          if (event.type === 'content_block_delta' && event.delta.type === 'text_delta') {
            done += event.delta.text;
            o.onText?.(done);
          }
        }
        const message = await stream.finalMessage();
        usage = addUsage(usage, costOf(message.model, message.usage));
        served = message.model;
        if (message.stop_reason === 'tool_use' || message.stop_reason === 'pause_turn') {
          if (done && !done.endsWith('\n\n')) done += '\n\n';
          return true;
        }
        if (isCut(message.stop_reason) && done.trim()) cut = true;
        else checkStop(message.stop_reason);
        return false;
      };
      try {
        if (o.tools?.length) {
          const tools = o.tools.map((t) =>
            betaZodTool({
              name: t.name,
              description: t.description,
              inputSchema: t.schema,
              eager_input_streaming: true,
              run: async (args) => {
                o.onTool?.(t.label);
                return t.run(args);
              },
            }),
          );
          const runner = client.beta.messages.toolRunner(
            // thread: false envoie la conversation entière : le relais entre modèles en a besoin.
            { ...request, tools, max_iterations: 8, stream: true, thread: false },
            { signal: o.signal },
          );
          for await (const stream of runner) await read(stream);
        } else {
          await read(client.beta.messages.stream(request, { signal: o.signal }));
        }
        if (!done.trim()) throw new CoachError('format');
        return { value: done.trim(), model: served, usage, cut };
      } catch (e) {
        throw translate(e, sdk);
      }
    },
  };
}
