import { useEffect, useMemo, useRef, useState } from 'react';
import { analyseNow } from '../../lib/store/app';
import { openingFamily, openingLine } from '../../lib/chesscom/openings';
import { fenOf, lineToSan, localSan, movesOf, numberedMove, posAt } from '../../lib/chess/position';
import { formatScore, winPct } from '../../lib/chess/score';
import { clockText, dateLong, num, pct, timeControlText } from '../../lib/format';
import { timeLeft } from '../../lib/chesscom/parse';
import { END_LABEL, PHASE_LABEL } from '../../lib/training/labels';
import { refId } from '../../lib/training/plan';
import { teaches } from '../../lib/training/session';
import { levelOf } from '../../lib/stats/level';
import { whyError } from '../../lib/training/why';
import { severity, type ErrorRec, type Game, type GameAnalysis, type Phase } from '../../lib/types';
import { Diagram } from '../board/Diagram';
import type { Mark } from '../board/marks';
import { EvalGraph } from '../charts';
import { ExplainError, ReviewGame } from '../Claude';
import { IconBack, IconFirst, IconFlip, IconLast, IconLink, IconNext } from '../Icons';
import { Button, Page } from '../kit';
import { open } from '../nav';
import type { MoveLink } from '../Rich';
import { Reasons } from '../Reasons';
import { SlipButton, timeText } from '../slips';
import { useApp } from '../useApp';
import { resultWord } from './Games';

const SIGN = { gaffe: '??', erreur: '?', imprecision: '?!' } as const;

export function GameView({ id, ply }: { id: string; ply?: number }) {
  const g = useApp((s) => s.games.find((x) => x.id === id));
  const a = useApp((s) => s.analyses.get(id));
  if (!g) return <Page title="Partie introuvable"> </Page>;
  return <View g={g} a={a} start={ply} />;
}

function View({ g, a, start }: { g: Game; a: GameAnalysis | undefined; start: number | undefined }) {
  const notation = useApp((s) => s.settings.notation);
  const running = useApp((s) => s.queue.running);
  const story = useApp((s) => s.coach !== null || s.notes[g.id] !== undefined);
  const flags = useApp((s) => s.flags);
  const isAside = (ply: number): boolean => flags[refId({ gameId: g.id, ply })]?.i === 1;
  const moves = useMemo(() => movesOf(g.moves), [g]);
  const sans = useMemo(() => lineToSan(posAt('', 0), moves), [moves]);
  const mine = useMemo(() => (a?.errs ?? []).filter((e) => e.side === g.side), [a, g.side]);
  /** Nombre de demi-coups joués sur le plateau. */
  const [n, setN] = useState(start ?? mine.find((e) => severity(e.drop) !== 'imprecision')?.ply ?? 0);
  const [flip, setFlip] = useState(false);
  const pos = useMemo(() => posAt(g.moves, n), [g, n]);
  const fen = fenOf(pos);
  const error = a?.errs.find((e) => e.ply === n);
  const next = mine.find((e) => e.ply > n);
  const list = useRef<HTMLOListElement>(null);
  const go = (to: number): void => setN(Math.max(0, Math.min(moves.length, to)));

  useEffect(() => {
    const key = (e: KeyboardEvent): void => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowLeft') setN((x) => Math.max(0, x - 1));
      if (e.key === 'ArrowRight') setN((x) => Math.min(moves.length, x + 1));
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  }, [moves.length]);

  useEffect(() => {
    const box = list.current;
    const el = box?.querySelector<HTMLElement>('.now');
    if (box && el) box.scrollTop = el.offsetTop - box.clientHeight / 2;
  }, [n]);

  const marks: Mark[] = error
    ? [
        { kind: 'arrow', uci: error.best, tone: 'blue' },
        { kind: 'arrow', uci: error.played, tone: 'red' },
      ]
    : [];
  const score = a?.ev[n];
  const seat = (flip ? (g.side === 'w' ? 'b' : 'w') : g.side) as Game['side'];

  /** « 23…Cxe4 » dans un texte de Claude → la position juste avant ce coup. */
  const link: MoveLink = (token) => {
    const m = /^(\d+)(\.\.\.|…|\.)\s?(.+)$/.exec(token);
    if (!m) return null;
    const at = 2 * (Number(m[1]) - 1) + (m[2] === '.' ? 0 : 1);
    const same = sans[at] !== undefined && localSan(sans[at], notation).replace(/[+#]/g, '') === m[3].replace(/[+#]/g, '');
    return same ? () => go(a?.errs.some((e) => e.ply === at) ? at : at + 1) : null;
  };

  const clocks = [timeLeft(g, n - 1), timeLeft(g, n - 2)];
  return (
    <Page
      className="game"
      title={`${resultWord(g)} contre ${g.opp ? num(g.opp) : g.oppName}`}
      aside={
        <button type="button" className="icon-btn" aria-label="Retourner l’échiquier" onClick={() => setFlip(!flip)}>
          <IconFlip />
        </button>
      }
    >
      <div className="game-grid">
        <div className="game-board">
          <Diagram fen={fen} side={seat} last={n ? moves[n - 1] : null} marks={marks} coords label={`Position après ${n} demi-coups`} />
          {a && (
            <EvalGraph
              wins={a.ev.map(winPct)}
              ply={n}
              errors={mine
                .filter((e) => severity(e.drop) !== 'imprecision')
                .map((e) => ({ ply: e.ply, big: severity(e.drop) === 'gaffe', aside: isAside(e.ply) }))}
              onSeek={go}
              label="Chances de gain des blancs au fil de la partie. En rouge, tes erreurs ; en gris, celles mises de côté."
            />
          )}
          <div className="stepper">
            <button type="button" className="icon-btn" aria-label="Début" disabled={!n} onClick={() => go(0)}>
              <IconFirst />
            </button>
            <button type="button" className="icon-btn" aria-label="Coup précédent" disabled={!n} onClick={() => go(n - 1)}>
              <IconBack />
            </button>
            <span className="stepper-eval">{score !== undefined ? formatScore(score) : ''}</span>
            <button type="button" className="icon-btn" aria-label="Coup suivant" disabled={n >= moves.length} onClick={() => go(n + 1)}>
              <IconNext />
            </button>
            <button type="button" className="icon-btn" aria-label="Fin" disabled={n >= moves.length} onClick={() => go(moves.length)}>
              <IconLast />
            </button>
          </div>
        </div>
        <div className="game-text">
          {!a ? (
            <>
              <p>Cette partie n’est pas encore analysée.</p>
              <Button onClick={() => analyseNow(g.id)}>{running ? 'La passer en premier' : 'L’analyser maintenant'}</Button>
            </>
          ) : error ? (
            <ErrorPanel g={g} e={error} />
          ) : (
            <p className="muted">
              {n === 0 ? 'Position de départ.' : `${numberedMove(posAt(g.moves, n - 1), moves[n - 1], notation)}.`}
              {clocks[0] !== null && clocks[1] !== null && ` Pendules : ${clockText(clocks[0])} et ${clockText(clocks[1])}.`}
            </p>
          )}
          {a && next && (
            <Button kind={error ? 'secondary' : 'primary'} onClick={() => go(next.ply)}>
              {error ? 'Erreur suivante' : 'Aller à ma prochaine erreur'}
            </Button>
          )}
          {a && !mine.length && <p>Aucune erreur de ta part dans cette partie.</p>}

          {a && story && (
            <section className="section">
              <h2>Le récit</h2>
              <ReviewGame gameId={g.id} link={link} />
            </section>
          )}

          <section className="section">
            <h2>Les coups</h2>
            <ol className="moves" ref={list}>
              {Array.from({ length: Math.ceil(moves.length / 2) }, (_, k) => (
                <li key={k}>
                  <span className="muted">{k + 1}</span>
                  {[2 * k, 2 * k + 1].map((i) => {
                    if (i >= moves.length) return <span key={i} />;
                    const e = a?.errs.find((y) => y.ply === i);
                    const sev = e && severity(e.drop);
                    return (
                      <button
                        key={i}
                        type="button"
                        className={`${(e ? i : i + 1) === n ? 'now' : ''} ${sev && e.side === g.side ? (isAside(i) ? 'aside' : 'mine') : ''}`}
                        onClick={() => go(e ? i : i + 1)}
                      >
                        {localSan(sans[i], notation)}
                        {sev && <b>{SIGN[sev]}</b>}
                      </button>
                    );
                  })}
                </li>
              ))}
            </ol>
          </section>
          <Facts g={g} a={a} />
        </div>
      </div>
    </Page>
  );
}

function ErrorPanel({ g, e }: { g: Game; e: ErrorRec }) {
  const notation = useApp((s) => s.settings.notation);
  const why = whyError(g, e, notation);
  const pos = posAt(g.moves, e.ply);
  if (e.side !== g.side) {
    return (
      <p>
        <strong>Ton adversaire se trompe.</strong> Il joue {numberedMove(pos, e.played, notation)} au lieu de {numberedMove(pos, e.best, notation)}.
      </p>
    );
  }
  const time = timeText(e);
  return (
    <>
      <h2 className="title">{why.title}</h2>
      <Reasons why={why} line />
      {time && <p className="muted">{time}</p>}
      <SlipButton gameId={g.id} ply={e.ply} />
      <div className="row">
        {teaches(e, levelOf(g.me)) && (
          <Button
            kind="secondary"
            onClick={() =>
              open({
                view: 'entrainement',
                run: {
                  titre: 'Position rejouée',
                  index: null,
                  blocks: [{ type: 'revision', theme: e.theme, consigne: '', exercises: [{ kind: 'revision', gameId: g.id, ply: e.ply, theme: e.theme }] }],
                },
              })
            }
          >
            Rejouer la position
          </Button>
        )}
      </div>
      <ExplainError gameId={g.id} ply={e.ply} />
    </>
  );
}

const PHASES: readonly Phase[] = ['ouverture', 'milieu', 'finale'];

function Facts({ g, a }: { g: Game; a: GameAnalysis | undefined }) {
  const variant = openingLine(g.opening);
  const cell = (x: number | null): string => (x === null ? '—' : num(x, 1));
  return (
    <section className="section">
      <h2>La partie</h2>
      <p>
        {openingFamily(g.opening)}
        {variant && `, ${variant}`}. {timeControlText(g.tc)}, le {dateLong(g.t)}. Fin : {END_LABEL[g.end]}.
        {g.me > 0 && ` Tu étais classé ${num(g.me)}.`}
      </p>
      {a && (
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Précision</th>
              <th scope="col">Toi</th>
              <th scope="col">Adversaire</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Partie entière</th>
              <td>{cell(a.acc[0])}</td>
              <td>{cell(a.acc[1])}</td>
            </tr>
            {PHASES.filter((p) => a.phases[p][0] !== null).map((p) => (
              <tr key={p}>
                <th scope="row">{PHASE_LABEL[p]}</th>
                <td>{cell(a.phases[p][0])}</td>
                <td>{cell(a.phases[p][1])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {g.acc && (
        <p className="muted small">
          Précision selon chess.com : {num(g.acc[0], 1)} et {num(g.acc[1], 1)}. Les formules diffèrent.
        </p>
      )}
      {g.url && (
        <a className="link" href={g.url} target="_blank" rel="noreferrer">
          Voir sur chess.com <IconLink size={18} />
        </a>
      )}
      {a && <p className="muted small">Chances de gain à la fin : {pct(g.side === 'w' ? winPct(a.ev.at(-1) ?? 0) : 100 - winPct(a.ev.at(-1) ?? 0))}.</p>}
    </section>
  );
}
