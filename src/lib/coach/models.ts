/** Modèles proposés avec une clé API. Prix en dollars par million de jetons (décembre 2026). */
export interface ModelInfo {
  id: string;
  label: string;
  hint: string;
  input: number;
  output: number;
  cacheRead: number;
  /** Relais automatique vers un autre modèle si celui-ci refuse une demande. */
  fallback: boolean;
}

export const MODELS: readonly ModelInfo[] = [
  { id: 'claude-opus-5-6', label: 'Opus 5.6', hint: 'Les meilleurs diagnostics', input: 4, output: 20, cacheRead: 0.2, fallback: true },
  { id: 'claude-sonnet-5-6', label: 'Sonnet 5.6', hint: 'Moitié moins cher', input: 2, output: 10, cacheRead: 0.1, fallback: true },
  { id: 'claude-haiku-5-5', label: 'Haiku 5.5', hint: 'Presque gratuit, moins fin', input: 0.1, output: 0.5, cacheRead: 0.01, fallback: false },
];

export const DEFAULT_MODEL = MODELS[0].id;
export const modelInfo = (id: string): ModelInfo => MODELS.find((m) => m.id === id) ?? MODELS[0];

/** Nom lisible d'un modèle renvoyé par l'API, même hors de la liste. */
export const modelName = (id: string): string =>
  MODELS.find((m) => m.id === id)?.label ??
  id.replace(/^claude-/, '').replace(/-(\d+)-(\d+)$/, ' $1.$2').replace(/^./, (c) => c.toUpperCase());
