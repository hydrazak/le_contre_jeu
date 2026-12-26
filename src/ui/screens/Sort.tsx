import { useEffect, useState } from 'react';
import { getState, setQuiet, sortErrors } from '../../lib/store/app';
import { dateLong, num, spentText } from '../../lib/format';
import { filterGames } from '../../lib/stats/profile';
import { toSort } from '../../lib/training/flags';
import { refId } from '../../lib/training/plan';
import { whyError } from '../../lib/training/why';
import type { ErrorRec, Game } from '../../lib/types';
import { Diagram } from '../board/Diagram';
import { Button, Meter, Page } from '../kit';
import { back, open } from '../nav';
import { BATCH, timeText } from '../slips';
import { spotAt } from '../train/spot';
import { Stage } from '../train/Stage';
import { useApp } from '../useApp';

type Item = { g: Game; e: ErrorRec };

function nextBatch(): Item[] {
  const s = getState();
  return toSort(filterGames(s.games, s.filter), s.analyses, s.flags, s.profile?.level ?? 'avance', BATCH);
}

/** Tri rapide après les parties : inattention, ou vraie erreur à travailler ? */
export function SortPage() {
  // Liste figée à l'ouverture : elle ne bouge pas pendant qu'on trie.
  const [items, setItems] = useState(nextBatch);
  const [picks, setPicks] = useState<readonly (0 | 1)[]>([]);
  const at = picks.length;

  useEffect(() => {
    setQuiet(true);
    return () => setQuiet(false);
  }, []);

  if (at >= items.length) {
    return (
      <Outcome
        items={items}
        picks={picks}
        more={() => {
          setItems(nextBatch());
          setPicks([]);
        }}
      />
    );
  }
  const { g, e } = items[at];
  const pick = (i: 0 | 1): void => {
    sortErrors({ [refId({ gameId: g.id, ply: e.ply })]: i });
    setPicks([...picks, i]);
  };
  const undo = (): void => {
    const last = items[at - 1];
    sortErrors({ [refId({ gameId: last.g.id, ply: last.e.ply })]: null });
    setPicks(picks.slice(0, -1));
  };
  return (
    <Page
      className="trainer"
      close
      title="Trier mes erreurs"
      aside={
        <span className="count">
          {at + 1}/{items.length}
        </span>
      }
    >
      <Meter value={at} max={items.length} label={`Erreur ${at + 1} sur ${items.length}`} />
      <Question key={at} g={g} e={e} pick={pick} undo={at ? undo : null} />
    </Page>
  );
}

const outcomeWord = (g: Game): string => (g.score === 1 ? 'victoire' : g.score === 0 ? 'défaite' : 'nulle');

function Question({ g, e, pick, undo }: Item & { pick: (i: 0 | 1) => void; undo: (() => void) | null }) {
  const notation = useApp((s) => s.settings.notation);
  const why = whyError(g, e, notation);
  const time = timeText(e);
  return (
    <Stage
      board={
        <Diagram
          {...spotAt(g, e.ply)}
          side={g.side}
          coords
          marks={[
            { kind: 'arrow', uci: e.best, tone: 'blue' },
            { kind: 'arrow', uci: e.played, tone: 'red' },
          ]}
          label={why.bad.text}
        />
      }
      actions={
        <>
          <Button kind="secondary" className="btn-two" onClick={() => pick(1)}>
            Inattention <small>je sais le voir</small>
          </Button>
          <Button className="btn-two" onClick={() => pick(0)}>
            À travailler <small>je ne l’aurais pas vu</small>
          </Button>
        </>
      }
    >
      <h2>{why.title}</h2>
      <p>{why.bad.text}</p>
      <p>{why.good.text}</p>
      <p className="muted">
        {time && `${time} `}
        {Math.floor(e.ply / 2) + 1}e coup de ta {outcomeWord(g)} du {dateLong(g.t)}
        {g.opp > 0 && ` contre ${num(g.opp)}`}.
      </p>
      <p className="muted">Tu ne sais plus ? Choisis « À travailler ».</p>
      {undo && (
        <Button kind="plain" onClick={undo}>
          Revenir à la précédente
        </Button>
      )}
    </Stage>
  );
}

/** Précipitation ou regard ailleurs : le temps passé sur ces coups le dit. */
function paceFact(slips: readonly Item[], usual: number | undefined): string | null {
  const spent = slips.flatMap(({ e }) => (e.spent === null ? [] : [e.spent]));
  if (spent.length < 3 || !usual) return null;
  const mean = spent.reduce((a, b) => a + b, 0) / spent.length;
  const [here, all] = [spentText(Math.round(mean)), spentText(Math.round(usual))];
  if (mean < usual * 0.5) return `Tu as joué ces coups en ${here} en moyenne, contre ${all} d’habitude. Relis la position avant de lâcher la pièce.`;
  if (mean < usual * 0.9) return null;
  return `Tu as passé ${here} en moyenne sur ces coups, et ${all} sur l’ensemble de tes coups. Tu n’as donc pas joué trop vite : tu regardais ailleurs. Avant chaque coup, demande-toi ce qu’il attaque.`;
}

function Outcome({ items, picks, more }: { items: readonly Item[]; picks: readonly (0 | 1)[]; more: () => void }) {
  const usual = useApp((s) => s.profile?.pace?.avgSpent);
  const [left] = useState(() => nextBatch().length);
  const slips = items.filter((_, i) => picks[i] === 1);
  const fact = paceFact(slips, usual);
  return (
    <Page title="Trier mes erreurs" close>
      <div className="summary">
        {items.length ? (
          <>
            <p className="hero-number">
              {num(slips.length)}
              <small> sur {num(items.length)}</small>
            </p>
            <p className="lead">{slips.length < 2 ? 'erreur mise de côté.' : 'erreurs mises de côté.'}</p>
            {slips.length > 0 && <p>Le bilan et les exercices n’en tiennent plus compte. Tu les retrouves toujours dans tes parties.</p>}
            {fact && <p>{fact}</p>}
          </>
        ) : (
          <p className="lead">Rien à trier : toutes les erreurs de tes parties analysées sont classées.</p>
        )}
        {left > 0 && <Button onClick={more}>Continuer avec des parties plus anciennes</Button>}
        <Button kind={left ? 'secondary' : 'primary'} onClick={back}>
          Terminer
        </Button>
        <Button kind="plain" onClick={() => open({ view: 'bouton' })}>
          Marquer une inattention pendant la partie
        </Button>
      </div>
    </Page>
  );
}
