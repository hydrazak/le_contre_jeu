import { useState } from 'react';
import { connect, startDemo } from '../../lib/store/app';
import { inClaude } from '../../lib/platform';
import { Diagram } from '../board/Diagram';
import type { Mark } from '../board/marks';
import { Button, Note } from '../kit';
import { useApp } from '../useApp';
import { ImportForm } from './Import';

/** 4.Dxe5+ prend un pion ; 4.Dxf7 fait mat. */
const FEN = 'r1bqkb1r/pppp1ppp/2n2n2/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR w KQkq - 4 4';
const MARKS: readonly Mark[] = [
  { kind: 'arrow', uci: 'h5e5', tone: 'red' },
  { kind: 'arrow', uci: 'h5f7', tone: 'blue' },
];

export function Welcome() {
  const importing = useApp((s) => s.importing);
  const [user, setUser] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [opening, setOpening] = useState(false);
  const demo = async (): Promise<void> => {
    setOpening(true);
    try {
      await startDemo();
    } catch {
      setError('L’exemple n’a pas pu se charger. Vérifie ta connexion.');
      setOpening(false);
    }
  };
  return (
    <main className="screen welcome">
      <div className="welcome-board">
        <Diagram fen={FEN} side="w" marks={MARKS} coords label="En rouge, la dame prend un pion. En bleu, elle faisait mat." />
        <p className="caption">En rouge, le coup joué. En bleu, le mat.</p>
      </div>
      <div className="welcome-main">
        <h1 className="headline">Un entraînement tiré de tes parties chess.com</h1>
        <p className="lead">Stockfish repère tes erreurs dans toutes tes parties. Claude en tire un diagnostic et sept séances sur ce qui te coûte le plus.</p>
        {inClaude() ? (
          <>
            <p>
              Cette page ne peut pas joindre chess.com toute seule. Demande à Claude de charger tes parties, dans la conversation où il a créé la page, ou ajoute tes fichiers ci-dessous.
            </p>
            <ImportForm user={null} />
          </>
        ) : (
          <form
            className="connect"
            onSubmit={(e) => {
              e.preventDefault();
              if (user.trim()) void connect(user.trim());
            }}
          >
            <label className="input">
              <span>Ton pseudo chess.com</span>
              <input
                value={user}
                onChange={(e) => setUser(e.target.value)}
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                autoComplete="username"
                enterKeyHint="go"
                aria-invalid={importing.error ? true : undefined}
              />
            </label>
            {importing.error && <Note tone="error">{importing.error}</Note>}
            <Button type="submit" disabled={!user.trim() || importing.busy}>
              {importing.busy ? 'Je cherche tes parties…' : 'Importer mes parties'}
            </Button>
          </form>
        )}
        {error && <Note tone="error">{error}</Note>}
        <Button kind="plain" disabled={opening} onClick={() => void demo()}>
          Explorer avec des parties d’exemple
        </Button>
        {!inClaude() && (
          <details className="figures">
            <summary>Importer des fichiers PGN à la place</summary>
            <ImportForm user={user || null} />
          </details>
        )}
      </div>
    </main>
  );
}
