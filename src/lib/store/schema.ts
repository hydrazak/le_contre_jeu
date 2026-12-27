/** Ce que l'app enregistre, en plus des parties et de leurs analyses. */
import type { Theme } from '../types';
import type { Notation } from '../chess/position';
import type { SyncState } from '../chesscom/api';
import { DEFAULT_MODEL } from '../coach/models';
import type { ClassFilter } from '../stats/profile';
import type { Flags } from '../training/flags';
import type { BlockType, Plan } from '../training/plan';
import type { Skill } from '../training/puzzles';
import type { OpenRun } from '../training/run';
import type { Card } from '../training/srs';

export type EngineLevel = 'rapide' | 'approfondie';

/** Positions calculées par coup : 25 000 retrouve toutes les gaffes, 60 000 presque toutes les erreurs. */
export const NODES: Record<EngineLevel, number> = { rapide: 25_000, approfondie: 60_000 };

export interface Settings {
  user: string | null;
  minutes: number;
  notation: Notation;
  engine: EngineLevel;
  model: string;
  /** Clé API Claude. Reste sur l'appareil ; absente de la version claude.ai. */
  apiKey: string | null;
  /** Cadence étudiée ; null = la plus jouée. */
  filter: ClassFilter | null;
}

export const DEFAULT_SETTINGS: Settings = {
  user: null,
  minutes: 20,
  notation: 'fr',
  engine: 'rapide',
  model: DEFAULT_MODEL,
  apiKey: null,
  filter: null,
};

export interface SessionResult {
  at: number;
  ok: number;
  n: number;
}

export interface PlanState {
  plan: Plan;
  /** Séances terminées, par rang (0 à 6). */
  done: Record<number, SessionResult>;
}

export interface LogEntry {
  t: number;
  kind: BlockType;
  theme: Theme | null;
  ok: boolean;
}

/** Texte de Claude gardé pour ne pas le redemander. */
export interface Note {
  at: number;
  text: string;
  doubtful: string[];
  cut: boolean;
}

export interface ChatMessage {
  role: 'user' | 'assistant';
  text: string;
  doubtful?: string[];
  cut?: boolean;
}

export interface Kv {
  settings: Settings;
  sync: SyncState & { at: number };
  plan: PlanState | null;
  /** Séances commencées, par rang dans le programme. */
  runs: Record<number, OpenRun>;
  history: PlanState[];
  cards: Record<string, Card>;
  /** Erreurs triées : inattention, ou à travailler. */
  flags: Flags;
  skills: Partial<Record<Theme, Skill>>;
  seen: string[];
  log: LogEntry[];
  notes: Record<string, Note>;
  chat: ChatMessage[];
}

export const EMPTY: Kv = {
  settings: DEFAULT_SETTINGS,
  sync: { months: {}, at: 0 },
  plan: null,
  runs: {},
  history: [],
  cards: {},
  flags: {},
  skills: {},
  seen: [],
  log: [],
  notes: {},
  chat: [],
};

/** Plafonds : chaque liste tient dans un document de 256 Ko côté claude.ai. */
export const LIMIT = { history: 8, seen: 2000, log: 1500, notes: 150, chat: 60, flags: 2500 } as const;

export function trimFlags(flags: Flags): Flags {
  const list = Object.entries(flags);
  if (list.length <= LIMIT.flags) return flags;
  return Object.fromEntries(list.sort((a, b) => b[1].t - a[1].t).slice(0, LIMIT.flags));
}

export function trimNotes(notes: Record<string, Note>): Record<string, Note> {
  const list = Object.entries(notes);
  if (list.length <= LIMIT.notes) return notes;
  return Object.fromEntries(list.sort((a, b) => b[1].at - a[1].at).slice(0, LIMIT.notes));
}
