/** Emporter sa progression d'une version de l'app à l'autre : un texte à copier ici, à coller là-bas. */
import { LIMIT, trimNotes, type Kv, type PlanState } from './schema';

/** Ni les réglages, ni la clé API, ni la discussion avec Claude. */
export const PROGRESS = ['plan', 'runs', 'history', 'cards', 'skills', 'seen', 'log', 'notes'] as const;
export type Progress = Pick<Kv, (typeof PROGRESS)[number]>;

const PREFIX = 'CONTREJEU1.';

async function through(bytes: Uint8Array<ArrayBuffer>, way: CompressionStream | DecompressionStream): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(way)).arrayBuffer());
}

/** `user` : pour refuser la progression d'un autre joueur. */
export async function pack(user: string | null, from: Progress): Promise<string> {
  // `flags` ne sert plus, mais une app pas encore mise à jour refuse un texte sans cette table.
  const data = { ...Object.fromEntries(PROGRESS.map((k) => [k, from[k]])), flags: {} };
  const bytes = await through(new TextEncoder().encode(JSON.stringify({ user, ...data })), new CompressionStream('deflate-raw'));
  let text = '';
  for (const b of bytes) text += String.fromCharCode(b);
  return PREFIX + btoa(text);
}

/** Lit un texte collé, même coupé en lignes ou entouré d'autre chose. `null` : ce n'est pas une progression complète. */
export async function unpack(text: string): Promise<(Progress & { user: string | null }) | null> {
  const code = text.replace(/\s+/g, '').match(/CONTREJEU1\.([A-Za-z0-9+/]+=*)/)?.[1];
  if (!code) return null;
  try {
    const bytes = Uint8Array.from(atob(code), (c) => c.charCodeAt(0));
    const data = JSON.parse(new TextDecoder().decode(await through(bytes, new DecompressionStream('deflate-raw'))));
    const lists = ['history', 'seen', 'log'].every((k) => Array.isArray(data[k]));
    const maps = ['runs', 'cards', 'skills', 'notes'].every((k) => data[k] && typeof data[k] === 'object');
    const plan = data.plan === null || (data.plan?.plan?.seances && data.plan.done);
    return lists && maps && plan ? data : null;
  } catch {
    return null;
  }
}

/** Réunit deux tables ; quand les deux ont la même entrée, garde celle dont `rank` est le plus grand. */
function best<T>(a: Readonly<Record<string, T>>, b: Readonly<Record<string, T>>, rank: (x: T) => number): Record<string, T> {
  const out = { ...a };
  for (const [k, x] of Object.entries(b)) if (!(k in out) || rank(x) > rank(out[k])) out[k] = x;
  return out;
}

const made = (p: PlanState): number => Object.keys(p.done).length;

/** Réunit deux progressions sans rien perdre. */
export function merge(mine: Progress, other: Progress): Progress {
  const all = new Map<string, PlanState>();
  for (const p of [...mine.history, mine.plan, ...other.history, other.plan]) {
    if (!p) continue;
    const same = all.get(p.plan.id);
    all.set(p.plan.id, same ? { plan: same.plan, done: best(same.done, p.done, (r) => r.at) } : p);
  }
  const old = new Set([...mine.history, ...other.history].map((p) => p.plan.id));
  const runsOf = (id: string): Kv['runs'] => {
    const of = (from: Progress) => Object.fromEntries(Object.entries(from.runs).filter(([, r]) => r.plan === id));
    return best(of(mine), of(other), (r) => r.t);
  };
  // Le programme à poursuivre : pas encore fini, puis le plus avancé, puis le plus récent. Un programme déjà remplacé ne revient pas.
  const weight = (p: PlanState): number =>
    (made(p) < p.plan.seances.length ? 100 : 0) + 2 * made(p) + (Object.keys(runsOf(p.plan.id)).length ? 1 : 0);
  const plan =
    [mine.plan, other.plan]
      .flatMap((p) => (p && !old.has(p.plan.id) ? [all.get(p.plan.id)!] : []))
      .sort((a, b) => weight(b) - weight(a) || b.plan.at - a.plan.at)[0] ?? mine.plan;
  const runs = plan ? Object.fromEntries(Object.entries(runsOf(plan.plan.id)).filter(([i, r]) => !(plan.done[Number(i)]?.at >= r.t))) : {};
  const log = new Map([...mine.log, ...other.log].map((e) => [`${e.t}|${e.kind}|${e.theme}|${e.ok}`, e]));
  return {
    plan,
    runs,
    history: [...all.values()]
      .filter((p) => p.plan.id !== plan?.plan.id && made(p) > 0)
      .sort((a, b) => a.plan.at - b.plan.at)
      .slice(-LIMIT.history),
    cards: best(mine.cards, other.cards, (c) => c.last),
    skills: best(mine.skills as Record<string, NonNullable<Kv['skills'][keyof Kv['skills']]>>, other.skills as never, (s) => s.n),
    seen: [...new Set([...other.seen, ...mine.seen])].slice(-LIMIT.seen),
    log: [...log.values()].sort((a, b) => a.t - b.t).slice(-LIMIT.log),
    notes: trimNotes(best(mine.notes, other.notes, (n) => n.at)),
  };
}
