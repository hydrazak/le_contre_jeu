import { useEffect, useRef, useState } from 'react';
import { askCoach, clearChat, dropUnanswered } from '../../lib/store/app';
import { inClaude } from '../../lib/platform';
import { Caveats, costText } from '../Claude';
import { IconSend, IconStop } from '../Icons';
import { runJob, stopJob, useJob } from '../jobs';
import { Button, Note } from '../kit';
import { open } from '../nav';
import { Rich, localText } from '../Rich';
import { useApp } from '../useApp';
import { ScreenHead } from './Head';

const JOB = 'chat';
const IDEAS = [
  'Qu’est-ce qui me coûte le plus de points ?',
  'Quelle ouverture garder avec les noirs ?',
  'Raconte-moi ma dernière défaite.',
  'Est-ce que je progresse ?',
];

export function CoachScreen() {
  const chat = useApp((s) => s.chat);
  const coach = useApp((s) => s.coach);
  const ready = useApp((s) => s.profile !== null);
  const notation = useApp((s) => s.settings.notation);
  const job = useJob(JOB);
  const [draft, setDraft] = useState('');
  const end = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  const send = (text: string): void => {
    const question = text.trim();
    if (!question || job.busy) return;
    setDraft('');
    void runJob(JOB, (o) => askCoach(question, { signal: o.signal, onText: o.onText, onTool: o.onLabel })).then((ok) => {
      if (ok) return;
      // Question restée sans réponse : elle revient dans le champ, prête à être renvoyée.
      const back = dropUnanswered();
      if (back) setDraft((d) => d || back);
    });
  };

  useEffect(() => {
    if (chat.length) end.current?.scrollIntoView({ block: 'end' });
  }, [chat.length, job.busy]);

  // Le champ grandit avec le texte.
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(160, el.scrollHeight)}px`;
  }, [draft]);

  return (
    <main className="screen coach">
      <ScreenHead title="Coach">
        {chat.length > 0 && !job.busy && (
          <button type="button" className="text-btn" onClick={clearChat}>
            Effacer
          </button>
        )}
      </ScreenHead>
      <div className="messages">
        {!chat.length && (
          <>
            <h2 className="title">Pose une question sur ton jeu</h2>
            <p>Claude connaît ton bilan, peut ouvrir chacune de tes parties et vérifier une position avec Stockfish.</p>
          </>
        )}
        {!coach && (
          <div className="callout">
            <p>{inClaude() ? 'Claude n’est pas disponible dans cette page. Recharge-la et accepte la demande d’accès.' : 'Pour discuter, il faut brancher Claude avec une clé API.'}</p>
            {!inClaude() && <Button onClick={() => open({ view: 'reglages' })}>Brancher Claude</Button>}
          </div>
        )}
        {chat.map((m, i) =>
          m.role === 'user' ? (
            <p key={i} className="mine">
              {m.text}
            </p>
          ) : (
            <div key={i} className="theirs">
              <Rich text={localText(m.text, notation)} />
              <Caveats doubtful={m.doubtful} cut={m.cut} notation={notation} />
            </div>
          ),
        )}
        {job.busy && (
          <div className="theirs" aria-live="polite">
            {job.text && <Rich text={localText(job.text, notation)} />}
            {(!job.text || job.label) && <p className="muted writing">{job.label ?? 'Claude réfléchit…'}</p>}
          </div>
        )}
        {job.error && <Note tone="error">{job.error}</Note>}
        {costText(job.usage) && !job.busy && <p className="caveat">Coût : {costText(job.usage)}.</p>}
        {!chat.length && coach && ready && (
          <div className="ideas">
            {IDEAS.map((q) => (
              <button key={q} type="button" onClick={() => send(q)}>
                {q}
              </button>
            ))}
          </div>
        )}
        <div ref={end} className="chat-end" />
      </div>
      {coach && ready && (
        <form
          className="composer"
          onSubmit={(e) => {
            e.preventDefault();
            send(draft);
          }}
        >
          <textarea
            ref={input}
            rows={1}
            value={draft}
            placeholder="Ta question"
            aria-label="Ta question"
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey && matchMedia('(hover: hover)').matches) {
                e.preventDefault();
                send(draft);
              }
            }}
          />
          {job.busy ? (
            <button type="button" className="send" aria-label="Arrêter" onClick={() => stopJob(JOB)}>
              <IconStop />
            </button>
          ) : (
            <button type="submit" className="send" aria-label="Envoyer" disabled={!draft.trim()}>
              <IconSend />
            </button>
          )}
        </form>
      )}
    </main>
  );
}
