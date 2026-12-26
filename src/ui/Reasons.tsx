/** Les deux commentaires d'une erreur : en rouge pourquoi le coup joué est mauvais, en bleu pourquoi l'autre est mieux. */
import type { Reason, Why } from '../lib/training/why';

/** `line` : écrit aussi la suite de coups, quand aucune barre ne la montre sous l'échiquier. */
export function ReasonText({ reason, tone, line = false }: { reason: Reason; tone: 'red' | 'blue'; line?: boolean }) {
  return (
    <section className="reason">
      <h3 className={`${tone}-text`}>{reason.head}</h3>
      <p>{reason.text}</p>
      {line && <p className="line">{reason.line}</p>}
    </section>
  );
}

export function Reasons({ why, line = false }: { why: Pick<Why, 'bad' | 'good' | 'odds'> & { plain?: string | null }; line?: boolean }) {
  return (
    <div className="reasons">
      <ReasonText reason={why.bad} tone="red" line={line} />
      <ReasonText reason={why.good} tone="blue" line={line} />
      <p className="muted small">{why.odds}</p>
      {why.plain && <p className="muted small">{why.plain}</p>}
    </div>
  );
}
