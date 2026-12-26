/** Textes demandés à Claude : bouton, écriture en direct, erreurs, coups non confirmés. */
import { explain, review } from '../lib/store/app';
import { inClaude } from '../lib/platform';
import type { Notation } from '../lib/chess/position';
import type { Usage } from '../lib/coach/types';
import type { Note as SavedNote } from '../lib/store/schema';
import { num } from '../lib/format';
import { runJob, stopJob, useJob, type JobOptions } from './jobs';
import { Button, Note } from './kit';
import { open } from './nav';
import { Rich, localText, type MoveLink } from './Rich';
import { useApp } from './useApp';

export const costText = (usage: Usage | null): string | null =>
  usage?.cost == null ? null : usage.cost < 0.005 ? 'moins d’un centime de dollar' : `environ ${num(usage.cost, 2)} $`;

/** Réserves à afficher sous un texte de Claude. */
export function Caveats({ doubtful, cut, notation }: { doubtful?: readonly string[]; cut?: boolean; notation: Notation }) {
  return (
    <>
      {doubtful && doubtful.length > 0 && (
        <p className="caveat">Coups non vérifiés par Stockfish : {doubtful.map((m) => localText(m, notation)).join(', ')}.</p>
      )}
      {cut && <p className="caveat">Réponse coupée avant la fin.</p>}
    </>
  );
}

function Ask({
  job: key,
  note,
  label,
  ask,
  link,
}: {
  job: string;
  note: SavedNote | undefined;
  label: string;
  ask: (o: JobOptions) => Promise<Usage | null>;
  link?: MoveLink;
}) {
  const job = useJob(key);
  const coach = useApp((s) => s.coach);
  const notation = useApp((s) => s.settings.notation);
  if (job.busy) {
    return (
      <div className="claude" aria-busy="true">
        {job.text ? <Rich text={localText(job.text, notation)} link={link} /> : <p className="muted writing">Claude réfléchit…</p>}
        <Button kind="plain" onClick={() => stopJob(key)}>
          Arrêter
        </Button>
      </div>
    );
  }
  if (note) {
    return (
      <div className="claude">
        <Rich text={localText(note.text, notation)} link={link} />
        <Caveats doubtful={note.doubtful} cut={note.cut} notation={notation} />
        <p className="caveat">Écrit par Claude{costText(job.usage) && `, ${costText(job.usage)}`}.</p>
      </div>
    );
  }
  if (!coach) {
    return inClaude() ? null : (
      <Button kind="plain" onClick={() => open({ view: 'reglages' })}>
        Brancher Claude pour une explication
      </Button>
    );
  }
  return (
    <>
      {job.error && <Note tone="error">{job.error}</Note>}
      <Button kind="secondary" onClick={() => void runJob(key, ask)}>
        {label}
      </Button>
    </>
  );
}

/** Sous les deux commentaires : Claude va plus loin, et dit comment voir l'erreur la prochaine fois. */
export function ExplainError({ gameId, ply }: { gameId: string; ply: number }) {
  const id = `${gameId}:${ply}`;
  const note = useApp((s) => s.notes[id]);
  return <Ask job={`explain:${id}`} note={note} label="Approfondir avec Claude" ask={(o) => explain(gameId, ply, o)} />;
}

export function ReviewGame({ gameId, link }: { gameId: string; link: MoveLink }) {
  const note = useApp((s) => s.notes[gameId]);
  return <Ask job={`review:${gameId}`} note={note} label="Fais-moi le récit de la partie" ask={(o) => review(gameId, o)} link={link} />;
}
