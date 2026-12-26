/** Interface commune aux deux façons d'appeler Claude : clé API personnelle, ou compte claude.ai. */
import type { z } from 'zod';

export type Effort = 'rapide' | 'normal' | 'profond';

export interface Turn {
  role: 'user' | 'assistant';
  text: string;
}

export interface CoachTool<S extends z.ZodObject = z.ZodObject> {
  name: string;
  description: string;
  schema: S;
  /** Court texte affiché pendant l'appel : « Je regarde tes finales… ». */
  label: string;
  run: (args: z.infer<S>) => Promise<string>;
}

export interface Usage {
  input: number;
  output: number;
  /** Coût estimé en dollars, null quand il n'est pas facturé à la clé. */
  cost: number | null;
}

export interface AskOptions {
  effort: Effort;
  signal?: AbortSignal;
  /** Reçoit tout le texte déjà écrit à chaque ajout. */
  onText?: (text: string) => void;
  tools?: CoachTool[];
  onTool?: (label: string) => void;
}

export interface Answer<T> {
  value: T;
  /** Modèle qui a réellement répondu, si connu. */
  model: string | null;
  usage: Usage | null;
  /** Texte coupé avant la fin (limite de longueur). */
  cut?: boolean;
}

export interface CoachProvider {
  kind: 'cle' | 'claude.ai';
  json<T>(system: string, prompt: string, schema: z.ZodType<T>, options: AskOptions): Promise<Answer<T>>;
  text(system: string, turns: Turn[], options: AskOptions): Promise<Answer<string>>;
}

export type CoachErrorKind =
  | 'cle'
  | 'credit'
  | 'modele'
  | 'limite'
  | 'reseau'
  | 'refus'
  | 'format'
  | 'long'
  | 'indisponible'
  | 'annule'
  | 'autre';

const MESSAGES: Record<CoachErrorKind, string> = {
  cle: 'Clé API refusée. Vérifie-la dans les réglages.',
  credit: 'Ton compte API n’a plus de crédit. Recharge-le dans la console Claude.',
  modele: 'Ta clé n’a pas accès à ce modèle. Choisis-en un autre dans les réglages.',
  limite: 'Limite d’utilisation de Claude atteinte. Réessaie un peu plus tard.',
  reseau: 'Claude ne répond pas. Vérifie ta connexion, puis réessaie.',
  refus: 'Claude n’a pas voulu répondre à cette demande. Reformule-la.',
  format: 'La réponse de Claude était inutilisable. Réessaie.',
  long: 'La réponse a été coupée avant la fin. Réessaie.',
  indisponible: 'Claude n’est pas disponible ici.',
  annule: 'Demande annulée.',
  autre: 'Claude a rencontré une erreur. Réessaie.',
};

export class CoachError extends Error {
  constructor(
    readonly kind: CoachErrorKind,
    detail?: string,
  ) {
    super(MESSAGES[kind], detail ? { cause: detail } : undefined);
  }
}
