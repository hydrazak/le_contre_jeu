/** Claude via la page claude.ai : utilise le compte de la personne, sans clé. */
import { z } from 'zod';
import type { Sample } from '../platform';
import { CoachError, type Answer, type AskOptions, type CoachProvider, type CoachErrorKind, type Turn } from './types';

const TIER = { rapide: 'default', normal: 'default', profond: 'complex' } as const;

const CODES: Record<string, CoachErrorKind> = {
  cancelled: 'annule',
  rate_limited: 'limite',
  not_granted: 'indisponible',
  sampling_disabled: 'indisponible',
  not_declared: 'indisponible',
  capability_disabled: 'indisponible',
  capability_removed: 'indisponible',
  session_expired: 'indisponible',
  refused: 'refus',
  empty_completion: 'format',
  invalid_json: 'format',
  upstream_error: 'reseau',
};

function translate(e: unknown): CoachError {
  if (e instanceof CoachError) return e;
  if (e instanceof DOMException && e.name === 'AbortError') return new CoachError('annule');
  const code = (e as { code?: unknown } | null)?.code;
  const kind = typeof code === 'string' ? (CODES[code] ?? 'autre') : 'autre';
  return new CoachError(kind, e instanceof Error ? e.message : String(e));
}

export function sampleProvider(sample: Sample): CoachProvider {
  return {
    kind: 'claude.ai',

    async json<T>(system: string, prompt: string, schema: z.ZodType<T>, o: AskOptions): Promise<Answer<T>> {
      const shape = JSON.stringify(z.toJSONSchema(schema));
      const input = `${system}\n\n${prompt}\n\nRéponds uniquement par un objet JSON conforme à ce schéma, sans texte autour :\n${shape}`;
      let detail = '';
      // Rien ne garantit ici la forme de la réponse : une seule correction, avec la liste des champs fautifs.
      for (let attempt = 0; attempt < 2; attempt++) {
        let raw: unknown;
        try {
          raw = await sample.json(detail ? `${input}\n\nTa réponse précédente ne respectait pas le schéma :\n${detail}` : input, {
            signal: o.signal,
            modelTier: TIER[o.effort],
            cache: false,
          });
        } catch (e) {
          throw translate(e);
        }
        const parsed = schema.safeParse(raw);
        if (parsed.success) return { value: parsed.data, model: null, usage: null };
        detail = z.prettifyError(parsed.error).slice(0, 800);
      }
      throw new CoachError('format', detail);
    },

    async text(system: string, turns: Turn[], o: AskOptions): Promise<Answer<string>> {
      const input = turns.map((t, i) => ({ role: t.role, content: i === 0 ? `${system}\n\n${t.text}` : t.text }));
      try {
        // Certaines vues ne savent pas exécuter d'outils : Claude répond alors avec les seules données du message.
        const canUseTools = !!o.tools?.length && !!(await sample.limits().catch(() => null))?.tools;
        const res = await sample(input, {
          signal: o.signal,
          modelTier: TIER[o.effort],
          cache: false,
          ...(o.onText && { onText: ({ text }: { text: string }) => o.onText!(text) }),
          ...(canUseTools && {
            tools: o.tools!.map((t) => ({
              name: t.name,
              description: t.description,
              inputSchema: z.toJSONSchema(t.schema) as { type: 'object' },
              execute: async (raw: unknown) => {
                const args = t.schema.safeParse(raw);
                if (!args.success) throw new Error(`Arguments invalides : ${z.prettifyError(args.error)}`);
                o.onTool?.(t.label);
                return t.run(args.data);
              },
            })),
          }),
        });
        return { value: res.text.trim(), model: null, usage: null, cut: res.truncated };
      } catch (e) {
        throw translate(e);
      }
    },
  };
}
