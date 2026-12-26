import type { ReactNode } from 'react';
import { IconCheck, IconCross } from '../Icons';

/** Mise en page d'un exercice : plateau, texte, puis boutons toujours à portée de pouce. */
export function Stage({ board, children, actions }: { board: ReactNode; children: ReactNode; actions: ReactNode }) {
  return (
    <div className="stage">
      <div className="stage-board">{board}</div>
      <div className="stage-side">
        <div className="stage-text" aria-live="polite">
          {children}
        </div>
        <div className="stage-actions">{actions}</div>
      </div>
    </div>
  );
}

export function Verdict({ ok, children }: { ok: boolean; children: ReactNode }) {
  return (
    <p className={`verdict ${ok ? 'verdict-ok' : 'verdict-ko'}`}>
      {ok ? <IconCheck /> : <IconCross />}
      <span>{children}</span>
    </p>
  );
}
