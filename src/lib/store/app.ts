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
import type { BlockType, Plan } from '../training/plan';
import { rulePlan } from '../training/rules';
import { answered, exercisesOf, type OpenRun, type SessionRef } from '../training/run';
import { followed, predecessor, scopeSince, type Scope } from '../training/scope';
import { followUp } from '../training/since';
import { reviewCard } from '../training/srs';
import { startSkill, updateSkill, type Puzzle } from '../training/puzzles';
import { ANALYSIS_VERSION, type Game, type GameAnalysis, type Theme } from '../types';
import { accountRepo, deviceRepo, memoryRepo, type Repo } from './repo';
import { DEFAULT_SETTINGS, EMPTY, LIMIT, NODES, trimFlags, trimNotes, type ChatMessage, type Kv, type PlanState, type Settings } from './schema';
import { merge, pack, PROGRESS, unpack } from './transfer';

export interface ImportState {
  busy: boolean;
  done: number;
  total: number;
  /** Nouvelles parties trouvées par le dernier import. */
  added: number;
  error: string | null;
}

export interface State extends Kv {
  /** `erreur` : la sauvegarde ne s'ouvre pas. */
  phase: 'chargement' | 'accueil' | 'pret' | 'erreur';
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
  /** Tout l'historique de la cadence étudiée. */
  profile: Profile | null;
  /** Les seules parties dont s'occupe le programme en cours, et celles jouées depuis. */
  basis: Profile | null;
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
  basis: null,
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

/** Compte les enregistrements : une relecture lancée avant l'un d'eux est dépassée. */
let saves = 0;

function save<K extends keyof Kv>(key: K, value: Kv[K]): void {
  saves++;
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

function profileOf(filter: ClassFilter, since = 0): Profile {
  const at = state.demo ? (state.games.at(-1)?.t ?? now()) + 3600 : now();
  return buildProfile(state.settings.user ?? '', state.games, state.work, filter, at, since);
}

/** Profil des parties dont s'occupe un programme. */
function basisOf(plan: Plan | undefined, filter = state.filter, all = state.profile): Profile | null {
  const from = plan?.filter === filter ? plan.scope?.from : undefined;
  return all && from ? profileOf(filter, from) : all;
}

function refreshProfile(): void {
  if (profileTimer) clearTimeout(profileTimer);
  profileTimer = null;
  stale = false;
  const start = Date.now();
  const filter = state.settings.filter ?? mainClass(state.games);
  const profile = state.games.length ? profileOf(filter) : null;
  set({ filter, profile, basis: basisOf(state.plan?.plan, filter, profile) });
  autoPlan();
  profileAt = Date.now();
  profileCost = profileAt - start;
}

/** Le joueur s'est mis au programme : une séance terminée, ou seulement commencée. */
const isStarted = ({ plan, done }: PlanState): boolean =>
  Object.keys(done).length > 0 || Object.values(state.runs).some((r) => r.plan === plan.id);

/**
 * Sans attendre Claude, un programme construit par règles est toujours prêt. Tant que le joueur n'a
 * pas commencé, il s'affine à mesure que les parties sont analysées et que les erreurs sont triées.
 */
function autoPlan(): void {
  const p = state.basis;
  if (!p || !enoughForDiagnosis(p)) return;
  const current = state.plan;
  if (current) {
    // Séance ouverte à l'instant ou programme commencé : on n'y touche plus.
    if (quiet || current.plan.source !== 'regles' || isStarted(current)) return;
    const same = current.plan.filter === p.filter && p.aside.n === (current.plan.aside ?? 0);
    if (same && p.analysed < current.plan.analysed * 1.4) return;
  }
  const next = newRulePlan();
  if (next) setPlan(next);
}

function setPlan(next: PlanState): void {
  set({ basis: basisOf(next.plan) });
  save('plan', next);
}

/** Parties que lirait un nouveau diagnostic. `null` : toutes. */
function nextScope(source: Plan['source']): Scope | null {
  const before = predecessor(followed(state.plan, state.history, state.filter), source);
  return before && scopeSince(filterGames(state.games, state.filter), before.lastGame);
}

export interface Upcoming {
  scope: Scope | null;
  /** Parties que Stockfish doit lire avant. */
  left: number;
}

/** Ce que lirait un nouveau diagnostic, pour l'annoncer avant de le lancer. */
export function upcoming(source: Plan['source']): Upcoming {
  const scope = nextScope(source);
  if (!scope) return { scope, left: 0 };
  const left = filterGames(state.games, state.filter).filter((g) => g.t >= scope.from && worthAnalysing(g) && !isAnalysed(g.id)).length;
  if (!left || queue.running || pausedByUser) return { scope, left };
  // Stockfish a renoncé à ces parties : on fait sans, tant qu'il en reste assez.
  return { scope: scope.n - left < 10 ? null : scope, left: 0 };
}

/** Matière d'un nouveau programme : les parties à lire, leur profil, et le dernier programme suivi. */
function study(source: Plan['source']): { profile: Profile; scope: Scope | null; before: PlanState | null } | null {
  if (stale) refreshProfile();
  if (!state.profile) return null;
  const before = followed(state.plan, state.history, state.filter)[0] ?? null;
  const scope = nextScope(source);
  const recent = scope && profileOf(state.filter, scope.from);
  return recent && enoughForDiagnosis(recent) ? { profile: recent, scope, before } : { profile: state.profile, scope: null, before };
}

function newRulePlan(): PlanState | null {
  const s = study('regles');
  if (!s) return null;
  const suivi = s.before && followUp(s.before.plan, state.games, state.work);
  return { plan: rulePlan(s.profile, state.settings.minutes, s.scope, suivi), done: {} };
}

export function setFilter(filter: ClassFilter | null): void {
  save('settings', { ...state.settings, filter });
  refreshProfile();
  if (!state.demo) feedQueue();
}

// ───────────── Démarrage ─────────────

const kept = (kv: Partial<Kv>): Kv => ({ ...EMPTY, ...kv, settings: { ...DEFAULT_SETTINGS, ...kv.settings } });

function hydrate(saved: { games: Game[]; analyses: GameAnalysis[]; kv: Partial<Kv> }): void {
  set({ ...kept(saved.kv), games: saved.games.sort(byTime), analyses: new Map(saved.analyses.map((a) => [a.id, a])) });
  refreshProfile();
}

/** Page restée ouverte pendant que le joueur s'entraînait ailleurs : reprend ce qu'il y a fait, au lieu de l'écraser. */
async function catchUp(): Promise<void> {
  if (quiet || state.demo || !repo.reload) return;
  const before = saves;
  const kv = await repo.reload().catch(() => null);
  if (!kv || quiet || state.demo || saves !== before) return;
  set(kept(kv));
  refreshProfile();
}

async function setCoach(): Promise<void> {
  const { apiKey, model } = state.settings;
  if (inClaude()) return;
  if (!apiKey) return set({ coach: null });
  const { apiProvider } = await import('../coach/api');
  if (state.settings.apiKey === apiKey && state.settings.model === model) set({ coach: apiProvider(apiKey, model) });
}

async function openRepo(): Promise<Repo> {
  if (!inClaude()) return deviceRepo();
  const claude = window.claude!;
  void claude.use('sample').then((s) => s && set({ coach: sampleProvider(s) }));
  const [db, user] = await Promise.all([claude.use('db'), claude.use('user')]);
  const uid = user && (await user.id());
  if (!db || !uid) throw new Error('sauvegarde indisponible');
  return accountRepo(db, uid);
}

async function ready(): Promise<void> {
  home = repo;
  await setCoach();
  set({ phase: state.games.length ? 'pret' : 'accueil' });
  if (!state.games.length) return;
  feedQueue();
  if (canSync() && now() - state.sync.at > 600) void sync(true);
}

/** Au-delà, l'app prévient que la sauvegarde tarde. Elle l'ouvrira quand même dès qu'elle répondra. */
const SLOW = 20_000;
let opening = 0;

/** Ouvre la sauvegarde. En cas d'échec, l'app le dit : un écran vide ferait croire que tout est perdu. */
export async function openSaved(): Promise<void> {
  const mine = ++opening;
  const fail = (): void => {
    if (mine === opening) set({ phase: 'erreur' });
  };
  set({ phase: 'chargement' });
  const late = setTimeout(fail, SLOW);
  try {
    const found = await openRepo();
    const data = await found.load();
    if (mine !== opening) return;
    repo = found;
    set({ mode: repo.kind });
    hydrate(data);
  } catch {
    return fail();
  } finally {
    clearTimeout(late);
  }
  await ready();
}

/** L'app marche sans sauvegarde, mais ne garde rien. */
export async function openWithoutSaving(): Promise<void> {
  opening++;
  repo = memoryRepo({ games: [], analyses: [], kv: {} });
  set({ mode: 'memoire' });
  await ready();
}

export async function boot(): Promise<void> {
  let left = now();
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      left = now();
      return saved(repo.flush());
    }
    if (state.phase !== 'pret') return;
    if (now() - left > 60) void catchUp();
    if (canSync() && now() - state.sync.at > 1800) void sync(true);
  });
  await openSaved();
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
    if (quiet) scheduleProfile();
    else refreshProfile();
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
  set({ demo: false, phase: 'chargement', ...EMPTY, games: [], analyses: new Map(), profile: null, basis: null });
  try {
    hydrate(await repo.load());
  } catch {
    return set({ phase: 'erreur' });
  }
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
  // Un programme par règles pas encore commencé s'adapte tout de suite à la nouvelle durée.
  if (patch.minutes && patch.minutes !== before.minutes && state.plan?.plan.source === 'regles' && !isStarted(state.plan)) {
    const next = newRulePlan();
    if (next) setPlan(next);
  }
}

/** Progression sous forme de texte, pour l'autre version de l'app ou un autre appareil. */
export const exportProgress = (): Promise<string> => pack(state.settings.user, state);

/** Ajoute à celle d'ici une progression copiée ailleurs. */
export async function importProgress(text: string): Promise<'ok' | 'illisible' | 'autre'> {
  const other = await unpack(text);
  if (!other) return 'illisible';
  const user = state.settings.user;
  if (user && other.user && user.toLowerCase() !== other.user.toLowerCase()) return 'autre';
  const all = merge(state, other);
  for (const k of PROGRESS) save(k, all[k]);
  refreshProfile();
  return 'ok';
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
  set({ ...EMPTY, settings: keep, games: [], analyses: new Map(), profile: null, basis: null, importing: IDLE_IMPORT });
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

/** Enregistre où en est une séance. La dernière réponse la termine. */
export function saveSession({ plan, index }: SessionRef, run: Pick<OpenRun, 'blocks' | 'results' | 'game'>): void {
  // Un autre programme a pris la suite pendant la séance : elle n'y a plus sa place.
  if (state.plan?.plan.id !== plan) return;
  const others = Object.fromEntries(Object.entries(state.runs).filter(([i, r]) => Number(i) !== index && r.plan === plan));
  const n = exercisesOf(run.blocks).length;
  if (answered(run.results) < n) return save('runs', { ...others, [index]: { ...run, plan, t: now() } });
  const ok = Object.values(run.results).filter(Boolean).length;
  save('plan', { ...state.plan, done: { ...state.plan.done, [index]: { at: now(), ok, n } } });
  save('runs', others);
}

/** Parties jouées depuis le diagnostic en cours, dans la cadence étudiée. */
export function newGamesSince(t: number): Game[] {
  return filterGames(state.games, state.filter).filter((g) => g.t > t);
}

// ───────────── Claude ─────────────

function recap({ plan, done }: PlanState): TrainingRecap {
  const since = state.log.filter((e) => e.t >= plan.at);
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
  return { sessions: Object.keys(done).length, puzzles, reviews };
}

function digestInput(): DigestInput {
  return {
    profile: state.profile!,
    games: new Map(state.games.map((g) => [g.id, g])),
    analyses: state.work,
  };
}

function replacePlan(next: PlanState): void {
  const old = state.plan;
  // Un programme jamais commencé ne mérite pas de rester dans l'historique.
  if (old && Object.keys(old.done).length) save('history', [...state.history, old].slice(-LIMIT.history));
  setPlan(next);
  if (Object.keys(state.runs).length) save('runs', {});
}

export function planByRules(): void {
  const next = newRulePlan();
  if (next) replacePlan(next);
}

export async function planByClaude(options: {
  signal: AbortSignal;
  onStage: (stage: 'lecture' | 'verification') => void;
}): Promise<Usage | null> {
  const s = study('claude');
  if (!state.coach || !s) return null;
  const { profile, scope, before } = s;
  const input = { ...digestInput(), profile, scope, previous: before?.plan, training: before && recap(before) };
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
