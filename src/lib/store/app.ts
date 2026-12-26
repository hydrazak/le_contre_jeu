/** État de l'app et toutes les actions. L'interface lit l'état et appelle ces fonctions. */
import { AnalysisQueue, type QueueState } from '../analysis/queue';
import { worthAnalysing } from '../analysis/analyse';
import { ChesscomError, fetchPlayer, syncGames } from '../chesscom/api';
import { fromPgn, newGames } from '../chesscom/parse';
import { chat, type ChatSource } from '../coach/chat';
import { diagnose, enoughForDiagnosis, explainError, reviewGame, type Checked } from '../coach/coach';
import type { DigestInput, TrainingRecap } from '../coach/digest';
import { sampleProvider } from '../coach/sample';
import type { CoachProvider, Turn, Usage } from '../coach/types';
import { browserEngine, uiEngine } from '../engine/browser';
import { plural } from '../format';
import { inClaude } from '../platform';
import { byTime } from '../stats/base';
import { levelOf } from '../stats/level';
import { buildProfile, filterGames, mainClass, type ClassFilter, type Profile } from '../stats/profile';
import { withoutSlips, type Flag } from '../training/flags';
import { matchTaps, readTaps, type TapReport } from '../training/taps';
import { AXIS_LABEL } from '../training/labels';
import type { BlockType } from '../training/plan';
import { rulePlan } from '../training/rules';
import { reviewCard } from '../training/srs';
import { startSkill, updateSkill, type Puzzle } from '../training/puzzles';
import { ANALYSIS_VERSION, type Game, type GameAnalysis, type Theme } from '../types';
import { accountRepo, deviceRepo, memoryRepo, type Repo } from './repo';
import { DEFAULT_SETTINGS, EMPTY, LIMIT, NODES, trimFlags, trimNotes, type ChatMessage, type Kv, type Settings } from './schema';

export interface ImportState {
  busy: boolean;
  done: number;
  total: number;
  /** Nouvelles parties trouvées par le dernier import. */
  added: number;
  error: string | null;
}

export interface State extends Kv {
  phase: 'chargement' | 'accueil' | 'pret';
  mode: Repo['kind'];
  /** Parties d'exemple : rien n'est enregistré. */
  demo: boolean;
  /** Triées de la plus ancienne à la plus récente. */
  games: Game[];
  /** Tout ce que Stockfish a trouvé : pour montrer les parties. */
  analyses: ReadonlyMap<string, GameAnalysis>;
  /** Les mêmes sans les erreurs d'inattention : pour le bilan, les exercices et Claude. */
  work: ReadonlyMap<string, GameAnalysis>;
  filter: ClassFilter;
  profile: Profile | null;
  queue: QueueState;
  importing: ImportState;
  saveError: string | null;
  coach: CoachProvider | null;
}

const IDLE_IMPORT: ImportState = { busy: false, done: 0, total: 0, added: 0, error: null };

let state: State = {
  ...EMPTY,
  phase: 'chargement',
  mode: 'memoire',
  demo: false,
  games: [],
  analyses: new Map(),
  work: new Map(),
  filter: 'toutes',
  profile: null,
  queue: { running: false, done: 0, left: 0, eta: null, error: null },
  importing: IDLE_IMPORT,
  saveError: null,
  coach: null,
};

const listeners = new Set<() => void>();
export const getState = (): State => state;
export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function set(patch: Partial<State>): void {
  const before = state;
  state = { ...state, ...patch };
  if (state.analyses !== before.analyses || state.flags !== before.flags) state.work = withoutSlips(state.analyses, state.flags);
  for (const l of listeners) l();
}

// ───────────── Enregistrement ─────────────

let repo: Repo = memoryRepo({ games: [], analyses: [], kv: {} });
/** Dépôt réel, gardé de côté pendant la démo. */
let home: Repo | null = null;

function saved(job: Promise<void>): void {
  job.then(
    () => state.saveError && set({ saveError: null }),
    (e: unknown) => {
      const code = (e as { code?: string } | null)?.code;
      const full = code === 'quota_exceeded' || (e instanceof DOMException && e.name === 'QuotaExceededError');
      set({
        saveError: full
          ? 'Plus de place pour enregistrer. Libère de l’espace, puis relance l’app.'
          : 'Le dernier enregistrement a échoué. L’app réessaiera au prochain changement.',
      });
    },
  );
}

function save<K extends keyof Kv>(key: K, value: Kv[K]): void {
  set({ [key]: value } as Partial<State>);
  saved(repo.putKv(key, value));
}

// ───────────── Analyse en arrière-plan ─────────────

const now = (): number => Math.floor(Date.now() / 1000);
let pausedByUser = false;

const queue = new AnalysisQueue({
  makeEngine: () => browserEngine(16),
  onResult: (a) => {
    const analyses = new Map(state.analyses);
    analyses.set(a.id, a);
    set({ analyses });
    saved(repo.putAnalyses([a]));
    scheduleProfile();
  },
  onState: (q) => set({ queue: q }),
});

const isAnalysed = (id: string): boolean => (state.analyses.get(id)?.v ?? 0) >= ANALYSIS_VERSION;

/** Reste à analyser : la cadence étudiée d'abord, puis du plus récent au plus ancien. */
function pendingGames(): Game[] {
  const first = (g: Game): number => (state.filter === 'toutes' || g.cls === state.filter ? 0 : 1);
  return state.games.filter((g) => !isAnalysed(g.id) && worthAnalysing(g)).sort((a, b) => first(a) - first(b) || b.t - a.t);
}

function feedQueue(): void {
  queue.nodes = NODES[state.settings.engine];
  queue.setGames(state.demo ? [] : pendingGames());
  if (!pausedByUser) queue.start();
}

export function setAnalysing(on: boolean): void {
  pausedByUser = !on;
  if (on) feedQueue();
  else queue.pause();
}

/** Analyse une partie tout de suite (ouverte depuis la liste). */
export function analyseNow(id: string): void {
  const g = state.games.find((x) => x.id === id);
  if (!g || isAnalysed(id)) return;
  pausedByUser = false;
  queue.nodes = NODES[state.settings.engine];
  queue.setGames([g, ...pendingGames().filter((x) => x.id !== id)]);
  queue.start();
}

// ───────────── Profil et programme automatique ─────────────

let profileTimer: ReturnType<typeof setTimeout> | null = null;
let profileAt = 0;
let profileCost = 0;
let quiet = false;
let stale = false;

/** Pendant l'analyse, le profil est recalculé au plus toutes les trois secondes, moins souvent s'il est long à faire. */
function scheduleProfile(): void {
  stale = true;
  if (quiet || profileTimer) return;
  const wait = Math.max(3000, profileCost * 25) - (Date.now() - profileAt);
  profileTimer = setTimeout(refreshProfile, Math.max(0, wait));
}

/** Pendant un exercice, les recalculs lourds attendent : le plateau reste fluide. */
export function setQuiet(on: boolean): void {
  quiet = on;
  if (on && profileTimer) {
    clearTimeout(profileTimer);
    profileTimer = null;
  }
  if (!on && stale) scheduleProfile();
}

function refreshProfile(): void {
  if (profileTimer) clearTimeout(profileTimer);
  profileTimer = null;
  stale = false;
  const start = Date.now();
  const filter = state.settings.filter ?? mainClass(state.games);
  const at = state.demo ? (state.games.at(-1)?.t ?? now()) + 3600 : now();
  const profile = state.games.length ? buildProfile(state.settings.user ?? '', state.games, state.work, filter, at) : null;
  set({ filter, profile });
  autoPlan();
  profileAt = Date.now();
  profileCost = profileAt - start;
}

/**
 * Sans attendre Claude, un programme construit par règles est toujours prêt. Tant que le joueur n'a
 * pas commencé, il s'affine à mesure que les parties sont analysées et que les erreurs sont triées.
 */
function autoPlan(): void {
  const p = state.profile;
  if (!p || !enoughForDiagnosis(p)) return;
  const current = state.plan;
  if (current) {
    const untouched = current.plan.source === 'regles' && !Object.keys(current.done).length;
    if (!untouched || (p.analysed < current.plan.analysed * 1.4 && p.aside.n === (current.plan.aside ?? 0))) return;
  }
  save('plan', { plan: rulePlan(p, state.settings.minutes), done: {} });
}

export function setFilter(filter: ClassFilter | null): void {
  save('settings', { ...state.settings, filter });
  refreshProfile();
  if (!state.demo) feedQueue();
}

// ───────────── Démarrage ─────────────

function hydrate(saved: { games: Game[]; analyses: GameAnalysis[]; kv: Partial<Kv> }): void {
  const kv = { ...EMPTY, ...saved.kv };
  set({
    ...kv,
    settings: { ...DEFAULT_SETTINGS, ...kv.settings },
    games: saved.games.sort(byTime),
    analyses: new Map(saved.analyses.map((a) => [a.id, a])),
  });
  refreshProfile();
}

async function setCoach(): Promise<void> {
  const { apiKey, model } = state.settings;
  if (inClaude()) return;
  if (!apiKey) return set({ coach: null });
  const { apiProvider } = await import('../coach/api');
  if (state.settings.apiKey === apiKey && state.settings.model === model) set({ coach: apiProvider(apiKey, model) });
}

/** Attend une capacité claude.ai sans bloquer l'app plus de dix secondes. */
const within = <T>(job: Promise<T>, ms = 10_000): Promise<T | null> =>
  Promise.race([job.catch(() => null), new Promise<null>((r) => setTimeout(() => r(null), ms))]);

async function openRepo(): Promise<Repo> {
  if (!inClaude()) return deviceRepo();
  const claude = window.claude!;
  void claude.use('sample').then((s) => s && set({ coach: sampleProvider(s) }));
  const [db, user] = await Promise.all([within(claude.use('db')), within(claude.use('user'))]);
  const uid = user ? await within(user.id()) : null;
  if (!db || !uid) throw new Error('sauvegarde indisponible');
  return accountRepo(db, uid);
}

export async function boot(): Promise<void> {
  try {
    repo = await openRepo();
    const data = await repo.load();
    set({ mode: repo.kind });
    hydrate(data);
  } catch {
    // Navigation privée, ou sauvegarde claude.ai injoignable : l'app marche, sans rien garder.
    repo = memoryRepo({ games: [], analyses: [], kv: {} });
    set({ mode: 'memoire' });
  }
  home = repo;
  await setCoach();
  set({ phase: state.games.length ? 'pret' : 'accueil' });
  if (state.games.length) {
    feedQueue();
    if (canSync() && now() - state.sync.at > 600) void sync(true);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) saved(repo.flush());
    else if (state.phase === 'pret' && canSync() && now() - state.sync.at > 1800) void sync(true);
  });
}

/** Import direct depuis chess.com : impossible depuis la page claude.ai, qui bloque les sites extérieurs. */
export const canSync = (): boolean => !inClaude() && !state.demo && !!state.settings.user;

// ───────────── Import des parties ─────────────

/** Ajoute des parties et renvoie le nombre de nouvelles. */
function addGames(list: readonly Game[]): number {
  const fresh = newGames(state.games, list);
  if (!fresh.length) return 0;
  set({ games: [...state.games, ...fresh].sort(byTime) });
  saved(repo.putGames(fresh));
  return fresh.length;
}

let syncing: AbortController | null = null;

/** `auto` : mise à jour lancée par l'app. Elle ne rappelle pas à chaque ouverture les mois que chess.com ne donne pas. */
export async function sync(auto = false): Promise<void> {
  const user = state.settings.user;
  if (!user || syncing) return;
  const ctl = (syncing = new AbortController());
  let added = 0;
  set({ importing: { ...IDLE_IMPORT, busy: true } });
  try {
    const { missed } = await syncGames(
      user,
      state.sync,
      (games, months, progress) => {
        if (ctl.signal.aborted) return;
        added += addGames(games);
        save('sync', { ...months, at: now() });
        set({ importing: { busy: true, done: progress.done, total: progress.total, added, error: null } });
        if (added && state.phase === 'accueil') set({ phase: 'pret' });
        scheduleProfile();
        if (!queue.running) feedQueue();
      },
      ctl.signal,
    );
    save('sync', { ...state.sync, at: now() });
    const error =
      missed.length && !auto
        ? `Il manque ${plural(missed.length, 'mois', 'mois')} de parties que chess.com n’a pas pu envoyer. Tu peux réessayer plus tard.`
        : null;
    set({ importing: { ...state.importing, busy: false, error } });
  } catch (e) {
    if (ctl.signal.aborted) return;
    const error = e instanceof ChesscomError ? e.message : 'L’import s’est interrompu. Réessaie.';
    set({ importing: { ...state.importing, busy: false, error } });
  } finally {
    if (syncing === ctl) syncing = null;
  }
  if (added) {
    refreshProfile();
    feedQueue();
  }
}

/** Premier lancement : vérifie le pseudo, puis importe tout l'historique. */
export async function connect(username: string): Promise<void> {
  set({ importing: { ...IDLE_IMPORT, busy: true } });
  try {
    const player = await fetchPlayer(username);
    if (state.settings.user && state.settings.user.toLowerCase() !== player.username.toLowerCase()) await wipe(false);
    save('settings', { ...state.settings, user: player.username });
  } catch (e) {
    const error = e instanceof ChesscomError ? e.message : 'chess.com ne répond pas. Vérifie ta connexion.';
    set({ importing: { ...IDLE_IMPORT, error } });
    return;
  }
  void navigator.storage?.persist?.().catch(() => false);
  await sync();
  if (!state.importing.error && !state.games.length) {
    set({ importing: { ...IDLE_IMPORT, error: 'Ce compte n’a encore aucune partie d’échecs classique.' } });
  }
}

/** Import manuel : un ou plusieurs fichiers PGN. */
export function importPgn(texts: readonly string[], username?: string): { added: number; found: number } {
  let found = 0;
  let added = 0;
  let user = username?.trim() || state.settings.user;
  for (const text of texts) {
    const res = fromPgn(text, user);
    found += res.games.length;
    user ??= res.username;
    added += addGames(res.games);
  }
  if (user && user !== state.settings.user) save('settings', { ...state.settings, user });
  if (added) {
    set({ phase: 'pret' });
    refreshProfile();
    feedQueue();
  }
  return { added, found };
}

// ───────────── Démo ─────────────

export async function startDemo(): Promise<void> {
  const res = await fetch('data/demo.json');
  if (!res.ok) throw new Error('exemple introuvable');
  const d = (await res.json()) as { user: string; games: Game[]; analyses: GameAnalysis[] };
  queue.pause();
  repo = memoryRepo({ games: [], analyses: [], kv: {} });
  const { settings, coach } = state;
  set({ demo: true });
  hydrate({ games: d.games, analyses: d.analyses, kv: { settings: { ...settings, user: d.user, filter: null } } });
  set({ coach, phase: 'pret', queue: { running: false, done: 0, left: 0, eta: null, error: null } });
}

export async function leaveDemo(): Promise<void> {
  repo = home ?? repo;
  set({ demo: false, phase: 'chargement', ...EMPTY, games: [], analyses: new Map(), profile: null });
  hydrate(await repo.load());
  await setCoach();
  set({ phase: state.games.length ? 'pret' : 'accueil' });
  if (state.games.length) feedQueue();
}

// ───────────── Réglages ─────────────

export function updateSettings(patch: Partial<Settings>): void {
  const before = state.settings;
  save('settings', { ...before, ...patch });
  if (patch.apiKey !== undefined || patch.model !== undefined) void setCoach();
  if (patch.engine && patch.engine !== before.engine) feedQueue();
  if (patch.minutes && patch.minutes !== before.minutes && state.profile && state.plan) {
    // Un programme par règles pas encore commencé s'adapte tout de suite à la nouvelle durée.
    const { plan, done } = state.plan;
    if (plan.source === 'regles' && !Object.keys(done).length) {
      save('plan', { plan: rulePlan(state.profile, patch.minutes), done: {} });
    }
  }
}

/** Efface tout. `restart` renvoie à l'accueil. */
export async function wipe(restart = true): Promise<void> {
  if (state.demo) return leaveDemo();
  syncing?.abort();
  syncing = null;
  queue.pause();
  queue.setGames([]);
  await repo.clear();
  const keep = { ...DEFAULT_SETTINGS, apiKey: state.settings.apiKey, model: state.settings.model, notation: state.settings.notation };
  set({ ...EMPTY, settings: keep, games: [], analyses: new Map(), profile: null, importing: IDLE_IMPORT });
  saved(repo.putKv('settings', keep));
  if (restart) set({ phase: 'accueil' });
}

// ───────────── Entraînement ─────────────

export function recordAnswer(a: { kind: BlockType; theme: Theme | null; ok: boolean; card?: string; puzzle?: Puzzle }): void {
  const t = now();
  save('log', [...state.log, { t, kind: a.kind, theme: a.theme, ok: a.ok }].slice(-LIMIT.log));
  if (a.card) save('cards', { ...state.cards, [a.card]: reviewCard(state.cards[a.card], a.card, a.ok, t) });
  if (a.puzzle) {
    const key: Theme = a.theme ?? 'calcul';
    const skill = state.skills[key] ?? startSkill(playerRating());
    save('skills', { ...state.skills, [key]: updateSkill(skill, a.puzzle.rating, a.ok) });
    save('seen', [...state.seen, a.puzzle.id].slice(-LIMIT.seen));
  }
}

/**
 * Range des erreurs, par « partie:demi-coup » : 1 = inattention, mise de côté ; 0 = à travailler ; null = plus rien.
 * Le bilan et le programme suivent.
 */
export function sortErrors(marks: Readonly<Record<string, Flag['i'] | null>>): void {
  const flags = { ...state.flags };
  const t = now();
  for (const [id, i] of Object.entries(marks)) {
    if (i === null) delete flags[id];
    else flags[id] = { i, t };
  }
  save('flags', trimFlags(flags));
  scheduleProfile();
}

/**
 * Marques prises pendant les parties : met de côté les erreurs qu'elles désignent. Une erreur déjà triée à la main ne
 * change pas, donc le même fichier peut être relu. `fresh` : celles que cette lecture vient de mettre de côté.
 */
export function readMarks(text: string): (TapReport & { fresh: string[] }) | null {
  const taps = readTaps(text);
  if (!taps.length) return null;
  const report = matchTaps(taps, state.games, state.analyses);
  const fresh = report.found.filter((id) => !state.flags[id]);
  if (fresh.length) sortErrors(Object.fromEntries(fresh.map((id) => [id, 1])));
  return { ...report, fresh };
}

/** Classement dans la cadence étudiée, à défaut dans la plus jouée. */
export const playerRating = (): number => state.profile?.rating ?? 0;

export function finishSession(index: number, ok: number, n: number): void {
  if (!state.plan) return;
  save('plan', { ...state.plan, done: { ...state.plan.done, [index]: { at: now(), ok, n } } });
}

/** Parties jouées depuis le diagnostic en cours, dans la cadence étudiée. */
export function newGamesSince(t: number): Game[] {
  return filterGames(state.games, state.filter).filter((g) => g.t > t);
}

// ───────────── Claude ─────────────

function recap(): TrainingRecap | null {
  const current = state.plan;
  if (!current) return null;
  const since = state.log.filter((e) => e.t >= current.plan.at);
  const puzzles: TrainingRecap['puzzles'] = {};
  const reviews: [number, number] = [0, 0];
  for (const e of since) {
    if (e.kind === 'revision') {
      reviews[1]++;
      if (e.ok) reviews[0]++;
    } else if (e.kind === 'puzzles' && e.theme) {
      const p = (puzzles[e.theme] ??= [0, 0]);
      p[1]++;
      if (e.ok) p[0]++;
    }
  }
  return { sessions: Object.keys(current.done).length, puzzles, reviews };
}

function digestInput(): DigestInput {
  return {
    profile: state.profile!,
    games: new Map(state.games.map((g) => [g.id, g])),
    analyses: state.work,
  };
}

function replacePlan(plan: Kv['plan'] & object): void {
  const old = state.plan;
  // Un programme jamais commencé ne mérite pas de rester dans l'historique.
  if (old && Object.keys(old.done).length) save('history', [...state.history, old].slice(-LIMIT.history));
  save('plan', plan);
}

export function planByRules(): void {
  if (state.profile) replacePlan({ plan: rulePlan(state.profile, state.settings.minutes), done: {} });
}

export async function planByClaude(options: {
  signal: AbortSignal;
  onStage: (stage: 'lecture' | 'verification') => void;
}): Promise<Usage | null> {
  if (!state.coach || !state.profile) return null;
  // Seul un programme réellement suivi mérite un bilan.
  const followed = state.plan && Object.keys(state.plan.done).length ? state.plan.plan : null;
  const input = { ...digestInput(), previous: followed, training: followed ? recap() : null };
  const res = await diagnose(state.coach, input, state.settings.minutes, options);
  replacePlan({ plan: res.plan, done: {} });
  return res.usage;
}

function keepNote(id: string, c: Checked): void {
  save('notes', trimNotes({ ...state.notes, [id]: { at: now(), text: c.text, doubtful: c.doubtful, cut: c.cut } }));
}

export interface Streaming {
  signal: AbortSignal;
  onText: (text: string) => void;
}

/** Explication d'une erreur, gardée sous l'identifiant « partie:demi-coup ». */
export async function explain(gameId: string, ply: number, o: Streaming): Promise<Usage | null> {
  const g = state.games.find((x) => x.id === gameId);
  const e = state.analyses.get(gameId)?.errs.find((x) => x.ply === ply);
  if (!state.coach || !g || !e) return null;
  const c = await explainError(state.coach, g, e, o);
  keepNote(`${gameId}:${ply}`, c);
  return c.usage;
}

/** Récit d'une partie, gardé sous l'identifiant de la partie. */
export async function review(gameId: string, o: Streaming): Promise<Usage | null> {
  const g = state.games.find((x) => x.id === gameId);
  const a = state.work.get(gameId);
  if (!state.coach || !g || !a) return null;
  const weak =
    state.plan?.plan.axes.map((x) => `${x.titre} : ${x.constat}`).join('\n') ||
    state.profile?.axes.slice(0, 3).map((x) => AXIS_LABEL[x.id]).join(', ') ||
    'Pas encore établis.';
  const c = await reviewGame(state.coach, g, a, weak, levelOf(g.me), o);
  keepNote(gameId, c);
  return c.usage;
}

export async function askCoach(question: string, o: Streaming & { onTool: (label: string) => void }): Promise<Usage | null> {
  if (!state.coach || !state.profile) return null;
  const history: Turn[] = state.chat.map((m) => ({ role: m.role, text: m.text }));
  const mine: ChatMessage = { role: 'user', text: question };
  save('chat', [...state.chat, mine].slice(-LIMIT.chat));
  const source: ChatSource = {
    input: digestInput(),
    list: filterGames(state.games, state.filter),
    plan: state.plan?.plan ?? null,
    engine: uiEngine,
  };
  const c = await chat(state.coach, source, history, question, o);
  save('chat', [...state.chat, { role: 'assistant' as const, text: c.text, doubtful: c.doubtful, cut: c.cut }].slice(-LIMIT.chat));
  return c.usage;
}

/** Retire la dernière question restée sans réponse, pour pouvoir la renvoyer. */
export function dropUnanswered(): string | null {
  const last = state.chat.at(-1);
  if (last?.role !== 'user') return null;
  save('chat', state.chat.slice(0, -1));
  return last.text;
}

export const clearChat = (): void => save('chat', []);
