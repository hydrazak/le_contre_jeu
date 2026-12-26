import { FINALE_LABEL } from '../../lib/training/labels';
import { DRILLS, type Drill } from '../../lib/training/drills';
import { drillCard, drillSide } from '../../lib/training/session';
import { isDue } from '../../lib/training/srs';
import { posFromFen } from '../../lib/chess/position';
import { Diagram } from '../board/Diagram';
import { Page } from '../kit';
import { open } from '../nav';
import { useApp } from '../useApp';

/** Les finales de base, à jouer dans n'importe quel ordre. */
export function DrillsPage() {
  const cards = useApp((s) => s.cards);
  const status = (d: Drill): string => {
    const c = cards[drillCard(d)];
    if (!c) return 'Jamais jouée';
    if (c.step < 0) return 'Ratée, à refaire';
    return isDue(c, Date.now() / 1000) ? 'À revoir' : 'Réussie';
  };
  return (
    <Page title="Finales à connaître">
      <ul className="drills">
        {[...DRILLS]
          .sort((a, b) => a.level - b.level)
          .map((d) => {
            const side = drillSide(d, posFromFen(d.fen));
            return (
              <li key={d.id}>
                <button
                  type="button"
                  onClick={() =>
                    open({
                      view: 'entrainement',
                      run: {
                        titre: d.titre,
                        index: null,
                        blocks: [{ type: 'finale', theme: null, consigne: d.idee, exercises: [{ kind: 'finale', drill: d }] }],
                      },
                    })
                  }
                >
                  <Diagram fen={d.fen} side={side} label="" />
                  <span>
                    <strong>{d.titre}</strong>
                    <small>
                      {d.goal === 'gagner' ? 'Gagner' : 'Tenir la nulle'} avec les {side === 'w' ? 'blancs' : 'noirs'}
                    </small>
                    <small className="muted">{FINALE_LABEL[d.kind]}. {status(d)}.</small>
                  </span>
                </button>
              </li>
            );
          })}
      </ul>
    </Page>
  );
}
