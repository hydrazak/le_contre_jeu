/** Où tourne l'app : installée depuis un site (PWA), ou page hébergée sur claude.ai. */

interface SampleTool {
  name: string;
  description: string;
  inputSchema: { type: 'object' };
  execute: (input: unknown) => Promise<unknown>;
}

interface SampleOptions {
  onText?: (e: { text: string; delta: string }) => void;
  signal?: AbortSignal;
  tools?: SampleTool[];
  modelTier?: 'default' | 'complex' | 'quick';
  cache?: boolean;
}

export type SampleInput = string | { role: 'user' | 'assistant'; content: string }[];

export interface Sample {
  (input: SampleInput, options?: SampleOptions): Promise<{ text: string; truncated: boolean }>;
  json(input: SampleInput, options?: SampleOptions): Promise<unknown>;
  limits(): Promise<{ tools?: { maxCount: number } }>;
}

type Body = Record<string, unknown>;

export interface DocSnapshot {
  id: string;
  exists: boolean;
  data(): Body | undefined;
  metadata: { fromCache: boolean };
}

export interface DocRef {
  get(): Promise<DocSnapshot>;
  set(value: Body): Promise<void>;
  delete(): Promise<void>;
}

export interface DocQuery {
  where(field: string, op: string, value: unknown): DocQuery;
  orderBy(field: string, dir?: 'asc' | 'desc'): DocQuery;
  limit(n: number): DocQuery;
  get(): Promise<{ docs: DocSnapshot[]; metadata: { fromCache: boolean } }>;
}

export interface Db {
  doc(path: string): DocRef;
  collection(path: string): DocQuery;
}

interface HotState {
  snapshot(fn: () => unknown): void;
  ready(fn: (state: unknown) => void): void;
}

interface ClaudeRuntime {
  use(name: 'sample'): Promise<Sample | null>;
  use(name: 'db'): Promise<Db | null>;
  use(name: 'user'): Promise<{ id(): Promise<string | null> } | null>;
  use(name: string): Promise<unknown>;
  hot?: HotState;
}

declare global {
  interface Window {
    claude?: ClaudeRuntime;
  }
}

/** Page claude.ai : pas d'accès direct à chess.com, mais Claude et la sauvegarde sont fournis. */
export const inClaude = (): boolean => typeof window !== 'undefined' && typeof window.claude?.use === 'function';
