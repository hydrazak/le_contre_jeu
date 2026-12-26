/** Appels à Claude, avec des réponses simulées : ce que l'app envoie, et ce qu'elle fait de la réponse. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { apiProvider } from '../src/lib/coach/api';
import { chat } from '../src/lib/coach/chat';
import { describeError, buildDigest } from '../src/lib/coach/digest';
import { diagnose, explainError } from '../src/lib/coach/coach';
import { whyError } from '../src/lib/training/why';
import { dropSentences, movesIn, unknownNumbers } from '../src/lib/coach/guard';
import { sampleProvider } from '../src/lib/coach/sample';
import type { CoachProvider } from '../src/lib/coach/types';
import type { Sample } from '../src/lib/platform';
import type { Engine } from '../src/lib/engine/uci';
import { buildProfile } from '../src/lib/stats/profile';
import { rulePlan } from '../src/lib/training/rules';
import { localText } from '../src/ui/Rich';
import { demo, demoAnalyses, demoNow } from './helpers';

const profile = buildProfile(demo.user, demo.games, demoAnalyses, 'rapid', demoNow);
const games = new Map(demo.games.map((g) => [g.id, g]));
const input = { profile, games, analyses: demoAnalyses };

type Block = { type: 'text'; text: string } | { type: 'tool_use'; id: string; name: string; input: unknown };

/** Flux d'événements tel que l'API de Claude le renvoie. */
function sse(blocks: Block[], stop = 'end_turn', model = 'claude-opus-5-6'): Response {
  const events: [string, unknown][] = [
    [
      'message_start',
      {
        type: 'message_start',
        message: { id: 'msg_1', type: 'message', role: 'assistant', model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1000, output_tokens: 1 } },
      },
    ],
  ];
  blocks.forEach((b, index) => {
    const start = b.type === 'text' ? { type: 'text', text: '' } : { ...b, input: {} };
    events.push(['content_block_start', { type: 'content_block_start', index, content_block: start }]);
    const parts = b.type === 'text' ? (b.text.match(/[\s\S]{1,40}/g) ?? []) : [JSON.stringify(b.input)];
    for (const p of parts) {
      const delta = b.type === 'text' ? { type: 'text_delta', text: p } : { type: 'input_json_delta', partial_json: p };
      events.push(['content_block_delta', { type: 'content_block_delta', index, delta }]);
    }
    events.push(['content_block_stop', { type: 'content_block_stop', index }]);
  });
  events.push(['message_delta', { type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 500 } }]);
  events.push(['message_stop', { type: 'message_stop' }]);
  return new Response(events.map(([e, d]) => `event: ${e}\ndata: ${JSON.stringify(d)}\n\n`).join(''), {
    headers: { 'content-type': 'text/event-stream' },
  });
}

interface Sent {
  url: string;
  headers: Headers;
  body: Record<string, any>;
}

function serve(...answers: (Response | (() => Response))[]): Sent[] {
  const sent: Sent[] = [];
  vi.stubGlobal('fetch', async (url: string | URL, init: RequestInit) => {
    sent.push({ url: String(url), headers: new Headers(init.headers), body: JSON.parse(String(init.body)) });
    const a = answers[Math.min(sent.length, answers.length) - 1];
    return typeof a === 'function' ? a() : a;
  });
  return sent;
}
const apiError = (status: number, type: string) => () =>
  new Response(JSON.stringify({ type: 'error', error: { type, message: type } }), {
    status,
    headers: { 'content-type': 'application/json', 'retry-after-ms': '1' },
  });

afterEach(() => vi.unstubAllGlobals());

describe('avec une clé API', () => {
  const coach = apiProvider('sk-test', 'claude-opus-5-6');
  const Shape = z.object({ a: z.number(), b: z.string().nullable() });

  it('demande un objet conforme au schéma et compte le coût', async () => {
    const sent = serve(sse([{ type: 'text', text: '{"a":3,"b":null}' }]));
    const r = await coach.json('système', 'question', Shape, { effort: 'profond' });
    expect(r.value).toEqual({ a: 3, b: null });
    expect(r.model).toBe('claude-opus-5-6');
    expect(r.usage).toEqual({ input: 1000, output: 500, cost: (1000 * 4 + 500 * 20) / 1e6 });
    const { url, headers, body } = sent[0];
    expect(url).toContain('https://api.anthropic.com/v1/messages');
    expect(headers.get('authorization')).toBe('Bearer sk-test');
    expect(headers.get('anthropic-dangerous-direct-browser-access')).toBe('true');
    expect(headers.get('anthropic-beta')).toContain('server-side-fallback-2026-07-01');
    expect(body).toMatchObject({ model: 'claude-opus-5-6', stream: true, system: 'système', fallbacks: 'default' });
    expect(body.output_config).toMatchObject({ effort: 'medium', format: { type: 'json_schema' } });
    for (const k of ['temperature', 'top_p', 'top_k', 'tool_choice', 'thinking']) expect(body).not.toHaveProperty(k);
  });

  it('n’envoie pas de relais pour un modèle qui n’en a pas', async () => {
    const sent = serve(sse([{ type: 'text', text: 'ok' }], 'end_turn', 'claude-haiku-5-5'));
    await apiProvider('k', 'claude-haiku-5-5').text('s', [{ role: 'user', text: 'q' }], { effort: 'rapide' });
    expect(sent[0].body).not.toHaveProperty('fallbacks');
    expect(sent[0].headers.get('anthropic-beta') ?? '').not.toContain('fallback');
  });

  it('écrit le texte au fur et à mesure, sans liste d’outils vide', async () => {
    const sent = serve(sse([{ type: 'text', text: 'Un texte assez long pour arriver en plusieurs morceaux, comme en vrai.' }]));
    const seen: string[] = [];
    const r = await coach.text('s', [{ role: 'user', text: 'q' }], { effort: 'rapide', onText: (t) => seen.push(t) });
    expect(seen.length).toBeGreaterThan(1);
    expect(seen.at(-1)).toBe(r.value);
    expect(r.cut).toBe(false);
    expect(sent[0].body).not.toHaveProperty('tools');
    expect(sent[0].body.output_config).toEqual({ effort: 'low' });
  });

  it('exécute un outil puis termine la réponse', async () => {
    const sent = serve(
      sse([{ type: 'text', text: 'Je regarde.' }, { type: 'tool_use', id: 'toolu_1', name: 'double', input: { n: 21 } }], 'tool_use'),
      sse([{ type: 'text', text: 'C’est 42.' }]),
    );
    const labels: string[] = [];
    const schema = z.object({ n: z.number() });
    const r = await coach.text('s', [{ role: 'user', text: 'q' }], {
      effort: 'normal',
      onTool: (l) => labels.push(l),
      tools: [{ name: 'double', description: 'Double un nombre.', label: 'Je calcule…', schema, run: async (a) => String((a as { n: number }).n * 2) }],
    });
    expect(r.value).toBe('Je regarde.\n\nC’est 42.');
    expect(labels).toEqual(['Je calcule…']);
    expect(sent).toHaveLength(2);
    expect(sent[0].body.tools).toHaveLength(1);
    const last = sent[1].body.messages.at(-1);
    expect(JSON.stringify(last)).toContain('"tool_use_id":"toolu_1"');
    expect(JSON.stringify(last)).toContain('42');
    expect(r.usage!.cost).toBeCloseTo((2 * (1000 * 4 + 500 * 20)) / 1e6, 9);
  });

  it.each([
    [401, 'authentication_error', 'cle'],
    [403, 'permission_error', 'modele'],
    [404, 'not_found_error', 'modele'],
    [429, 'rate_limit_error', 'limite'],
    [529, 'overloaded_error', 'reseau'],
  ])('traduit l’erreur %i', async (status, type, kind) => {
    serve(apiError(status, type));
    await expect(coach.text('s', [{ role: 'user', text: 'q' }], { effort: 'rapide' })).rejects.toMatchObject({ kind });
  });

  it('traduit les refus et les réponses coupées', async () => {
    serve(() => sse([], 'refusal'));
    await expect(coach.text('s', [{ role: 'user', text: 'q' }], { effort: 'rapide' })).rejects.toMatchObject({ kind: 'refus' });
    serve(() => sse([{ type: 'text', text: 'Début' }], 'max_tokens'));
    expect(await coach.text('s', [{ role: 'user', text: 'q' }], { effort: 'rapide' })).toMatchObject({ value: 'Début', cut: true });
    serve(() => sse([{ type: 'text', text: '{"a":' }], 'max_tokens'));
    await expect(coach.json('s', 'q', Shape, { effort: 'rapide' })).rejects.toHaveProperty('kind');
    serve(() => sse([{ type: 'text', text: '{"a":1,"b":null}' }], 'schema_enforcement_failed'));
    await expect(coach.json('s', 'q', Shape, { effort: 'rapide' })).rejects.toMatchObject({ kind: 'format' });
  });

  it('s’arrête quand le joueur annule', async () => {
    vi.stubGlobal('fetch', (_u: string, init: RequestInit) => new Promise((_r, reject) => init.signal!.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))));
    const ctl = new AbortController();
    const job = coach.text('s', [{ role: 'user', text: 'q' }], { effort: 'rapide', signal: ctl.signal });
    setTimeout(() => ctl.abort(), 20);
    await expect(job).rejects.toMatchObject({ kind: 'annule' });
  });
});

describe('sur claude.ai', () => {
  const fake = (json: unknown[], tools = true): { sample: Sample; calls: any[] } => {
    const calls: any[] = [];
    const fn = async (inp: unknown, o: any) => {
      calls.push([inp, o]);
      if (o.tools) await o.tools[0].execute({ n: 2 });
      o.onText?.({ text: 'Bonjour', delta: 'Bonjour' });
      return { text: 'Bonjour', truncated: false };
    };
    const sample = Object.assign(fn, {
      json: async (inp: unknown, o: unknown) => {
        calls.push([inp, o]);
        const v = json[Math.min(calls.length, json.length) - 1];
        if (v instanceof Error) throw v;
        return v;
      },
      limits: async () => (tools ? { tools: { maxCount: 8 } } : {}),
    }) as unknown as Sample;
    return { sample, calls };
  };
  const Shape = z.object({ a: z.number() });

  it('vérifie le schéma et demande une seule correction', async () => {
    const { sample, calls } = fake([{ a: 'non' }, { a: 5 }]);
    const r = await sampleProvider(sample).json('s', 'q', Shape, { effort: 'profond' });
    expect(r.value).toEqual({ a: 5 });
    expect(calls).toHaveLength(2);
    expect(calls[1][0]).toContain('ne respectait pas le schéma');
    const bad = fake([{ a: 'non' }]);
    await expect(sampleProvider(bad.sample).json('s', 'q', Shape, { effort: 'profond' })).rejects.toMatchObject({ kind: 'format' });
    expect(bad.calls).toHaveLength(2);
  });

  it('ne réessaie pas tout seul une demande refusée', async () => {
    for (const [code, kind] of [['not_granted', 'indisponible'], ['rate_limited', 'limite'], ['invalid_json', 'format'], ['cancelled', 'annule']]) {
      const { sample, calls } = fake([Object.assign(new Error(code), { code })]);
      await expect(sampleProvider(sample).json('s', 'q', Shape, { effort: 'normal' })).rejects.toMatchObject({ kind });
      expect(calls).toHaveLength(1);
    }
  });

  it('n’envoie des outils que si la page peut les exécuter', async () => {
    const run = vi.fn(async () => 'ok');
    const tools = [{ name: 't', description: 'd', label: 'l', schema: z.object({ n: z.number() }), run }];
    const yes = fake([]);
    await sampleProvider(yes.sample).text('s', [{ role: 'user', text: 'q' }], { effort: 'normal', tools });
    expect(run).toHaveBeenCalledWith({ n: 2 });
    expect(yes.calls[0][1].cache).toBe(false);
    const no = fake([], false);
    await sampleProvider(no.sample).text('s', [{ role: 'user', text: 'q' }], { effort: 'normal', tools });
    expect(no.calls[0][1]).not.toHaveProperty('tools');
  });
});

describe('données envoyées', () => {
  const digest = buildDigest(input);

  it('ne contient aucun nom de joueur', () => {
    expect(digest).not.toContain(demo.user);
    for (const g of demo.games) expect(digest).not.toContain(g.oppName);
  });

  it('reste compact et cite des positions vérifiables', () => {
    expect(digest.length).toBeLessThan(24_000);
    const refs = [...digest.matchAll(/^\[(\w+):(\d+)\]/gm)];
    expect(refs.length).toBeGreaterThan(8);
    for (const [, id, ply] of refs) expect(demoAnalyses.get(id)!.errs.some((e) => e.ply === Number(ply))).toBe(true);
  });
});

describe('vérification de ce que Claude écrit', () => {
  it('repère les coups, sans confondre avec des mots ou des cases', () => {
    expect(movesIn('Après 14.Cxe5+ Dxe5 et O-O, la case f7 tombe. Tu as deux Tours et 3 Fous.')).toEqual(['Cxe5', 'Dxe5', 'O-O']);
  });

  it('accepte les arrondis et refuse les chiffres inventés', () => {
    const data = 'coût 30 | 25\nprécision 75,4 | 38 % | 0,38';
    expect(unknownNumbers('Tu perds 38 % de tes parties, précision 75,4, soit 0,4 par partie.', data)).toEqual([]);
    expect(unknownNumbers('Tu perds 41 % de tes parties et 87 pièces.', data)).toEqual(['41', '87']);
    expect(unknownNumbers('Fais 3 exercices pendant 20 minutes, au 14e coup.', data)).toEqual([]);
  });

  it('ne prend pas les chiffres d’un identifiant de partie pour des mesures', () => {
    const data = '[d51c1cc1-1234-4321-8765-0a1b2c3d4e5f:34] précision 75,4';
    expect(unknownNumbers('Tu perds 34 pièces, ou 4321.', data)).toEqual(['34', '4321']);
    expect(unknownNumbers('Ta précision est de 75,4.', data)).toEqual([]);
  });

  it('n’affiche jamais un identifiant de position', () => {
    const say = (t: string) => localText(t, 'fr');
    expect(say('Ta sicilienne du 14 décembre [d51c1cc1-1234-4321-8765-0a1b2c3d4e5f:34] le montre.')).toBe('Ta sicilienne du 14 décembre le montre.');
    expect(say('Là (l123456789:12), et ici [p1a2b3c4d].')).toBe('Là, et ici.');
    expect(say('Joue 14.Cf3 (le plus solide), puis Fg5.')).toBe('Joue 14.Cf3 (le plus solide), puis Fg5.');
    expect(localText('Joue 14.Cf3 puis e8=D.', 'en')).toBe('Joue 14.Nf3 puis e8=Q.');
  });

  it('retire la phrase fautive et garde les autres', () => {
    const text = 'Tu calcules bien 14.Cf3. Tu perds 41 % des parties. Travaille les tours.';
    expect(dropSentences(text, ['41'])).toBe('Tu calcules bien 14.Cf3. Travaille les tours.');
  });
});

describe('diagnostic', () => {
  const rules = rulePlan(profile, 20);
  const good = {
    titre: 'Tu laisses des pièces en prise',
    resume: 'Tes pièces tombent sur des menaces déjà là.',
    forces: ['Tu gères ton temps.'],
    axes: rules.axes.slice(0, 2).map(({ exemples, ...a }) => ({ ...a, exemples: exemples.slice(0, 2) })),
    seances: rules.seances,
    regle: 'Que peut-il prendre ?',
    suivi: null,
  };
  const scripted = (...answers: unknown[]): { coach: CoachProvider; prompts: string[] } => {
    const prompts: string[] = [];
    return {
      prompts,
      coach: {
        kind: 'cle',
        json: async (_s, prompt, schema) => {
          prompts.push(prompt);
          return { value: schema.parse(answers[Math.min(prompts.length, answers.length) - 1]), model: 'claude-opus-5-6', usage: { input: 10, output: 5, cost: 0.01 } };
        },
        text: async () => ({ value: '', model: null, usage: null }),
      },
    };
  };

  it('devient un programme complet', async () => {
    const { coach, prompts } = scripted(good);
    const { plan, usage } = await diagnose(coach, input, 20, {});
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain('environ 20 minutes');
    expect(plan).toMatchObject({ source: 'claude', model: 'claude-opus-5-6', titre: good.titre, games: demo.games.length });
    expect(plan.seances).toHaveLength(7);
    expect(Object.keys(plan.depart)).toEqual([...new Set(good.axes.map((a) => a.mesure))]);
    expect(usage!.cost).toBeCloseTo(0.01);
  });

  it('fait corriger un chiffre, un coup ou un exemple inventé', async () => {
    const wrong = {
      ...good,
      resume: 'Tu perds 43,7 % de tes parties sur 14.Cxh8.',
      axes: [{ ...good.axes[0], exemples: ['inconnue:3'] }, good.axes[1]],
    };
    const { coach, prompts } = scripted(wrong, good);
    const { plan, usage } = await diagnose(coach, input, 20, {});
    expect(prompts).toHaveLength(2);
    expect(prompts[1]).toMatch(/resume : .*43,7/);
    expect(prompts[1]).toContain('inconnue:3');
    expect(plan.resume).toBe(good.resume);
    expect(usage!.cost).toBeCloseTo(0.02);
  });

  it('retire ce qui reste faux après une correction', async () => {
    const wrong = { ...good, resume: 'Tes pièces tombent. Tu perds 43,7 % de tes parties.', axes: [{ ...good.axes[0], exemples: ['inconnue:3'], cible: 99 }] };
    const { coach, prompts } = scripted(wrong, wrong);
    const { plan } = await diagnose(coach, input, 20, {});
    expect(prompts).toHaveLength(2);
    expect(plan.resume).toBe('Tes pièces tombent.');
    expect(plan.axes[0].exemples.every((id) => demoAnalyses.has(id.split(':')[0]))).toBe(true);
    expect(plan.axes[0].exemples.length).toBeGreaterThan(0);
    expect(plan.axes[0].cible).toBeLessThan(profile.metrics[plan.axes[0].mesure].value!);
  });

  it('remplace un objectif déjà atteint par un indicateur qui peut encore bouger', async () => {
    const perfect = { ...profile, metrics: { ...profile.metrics, matsRates: { ...profile.metrics.matsRates, value: 0 } } };
    const wrong = { ...good, axes: [{ ...good.axes[0], mesure: 'matsRates' as const, cible: 0 }] };
    const { coach } = scripted(wrong, wrong);
    const { plan } = await diagnose(coach, { ...input, profile: perfect }, 20, {});
    expect(plan.axes[0].mesure).toBe('fautes');
    expect(plan.axes[0].cible).toBeLessThan(profile.metrics.fautes.value!);
  });
});

describe('explications et conversation', () => {
  const [gameId, ply] = rulePlan(profile, 20).axes[0].exemples[0].split(':');
  const g = games.get(gameId)!;
  const e = demoAnalyses.get(gameId)!.errs.find((x) => x.ply === Number(ply))!;
  const say = (text: string, seen: unknown[] = []): CoachProvider => ({
    kind: 'claude.ai',
    json: async () => {
      throw new Error('inutile');
    },
    text: async (_s, turns, o) => {
      seen.push({ turns, o });
      return { value: text, model: null, usage: null };
    },
  });

  it('signale un coup que rien ne confirme', async () => {
    const line = describeError(g, e);
    const ok = movesIn(line)[0];
    expect((await explainError(say(`Ici, ${ok} gagne.`), g, e, {})).doubtful).toEqual([]);
    const all = ['Ca1', 'Cb8', 'Da8', 'Th8', 'Fa1', 'Rh8'].filter((m) => !movesIn(line).includes(m));
    const r = await explainError(say(`Joue ${all.join(' ou ')}.`), g, e, {});
    expect(r.doubtful.length).toBeGreaterThan(0);
  });

  it('part des deux commentaires déjà lus par le joueur', async () => {
    const seen: any[] = [];
    await explainError(say('Bien.', seen), g, e, {});
    const why = whyError(g, e, 'fr');
    expect(seen[0].turns[0].text).toContain(why.bad.text);
    expect(seen[0].turns[0].text).toContain(why.good.text);
  });

  it('donne le profil au coach et fait marcher ses outils', async () => {
    const seen: any[] = [];
    const engine = {
      search: async () => [{ score: 40, depth: 20, moves: ['e2e4', 'e7e5'] }],
    } as unknown as Engine;
    const src = { input, list: demo.games, plan: rulePlan(profile, 20), engine: () => engine };
    const history = [
      { role: 'user' as const, text: 'Bonjour' },
      { role: 'assistant' as const, text: 'Salut.' },
    ];
    await chat(say('D’accord.', seen), src, history, 'Que travailler ?', {});
    const { turns, o } = seen[0];
    expect(turns.map((t: { role: string }) => t.role)).toEqual(['user', 'assistant', 'user']);
    expect(turns[0].text).toContain('## Chantiers');
    expect(turns[0].text).toContain('Règle de la semaine');
    expect(turns.at(-1).text).toBe('Que travailler ?');
    const tool = (name: string) => o.tools.find((t: { name: string }) => t.name === name);
    const list = await tool('parties').run({ ouverture: 'sicilienne', couleur: 'noirs', resultat: null, nombre: 5 });
    expect(list).toContain('Défense sicilienne');
    expect(list.split('\n').length).toBeLessThanOrEqual(6);
    expect(await tool('partie').run({ id: `[${gameId}]` })).toContain('Coups, avec');
    await expect(tool('partie').run({ id: 'zzz' })).rejects.toThrow('Aucune partie');
    expect(await tool('stockfish').run({ position: 'depart', coups: [] })).toContain('+0,4 : 1.e4 e5');
    await expect(tool('stockfish').run({ position: 'depart', coups: ['Dh5'] })).rejects.toThrow('impossible');
    for (const g2 of demo.games) expect(list).not.toContain(g2.oppName);
  });
});
