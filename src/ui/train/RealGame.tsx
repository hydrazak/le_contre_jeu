import { useState } from 'react';
import { plural } from '../../lib/format';
import { IconLink } from '../Icons';
import { Button } from '../kit';

/** Une vraie partie sur chess.com, avec une seule consigne à tenir. */
export function RealGame({
  minutes,
  rule,
  noQuit,
  sync,
  onResult,
  onNext,
}: {
  minutes: number;
  rule: string;
  /** Ses parties montrent qu'il abandonne trop tôt. */
  noQuit: boolean;
  /** Les nouvelles parties arrivent toutes seules dans l'app. */
  sync: boolean;
  onResult: (ok: boolean) => void;
  onNext: () => void;
}) {
  const [played, setPlayed] = useState(false);
  const end = (ok: boolean): void => {
    onResult(ok);
    onNext();
  };
  return (
    <div className="real-game">
      <h2>{played ? 'As-tu tenu la règle ?' : 'Joue une partie avec cette règle'}</h2>
      <p className="headline">{rule}</p>
      <p>
        {played
          ? sync
            ? 'Ta partie sera importée et analysée toute seule.'
            : 'Pense à importer ta partie pour qu’elle soit analysée.'
          : `Prévois ${plural(minutes, 'minute')}, dans ta cadence habituelle. Relis la règle avant chaque coup.`}
      </p>
      {noQuit && !played && <p>N’abandonne pas, même avec une pièce de moins : tes adversaires aussi laissent des pièces en prise.</p>}
      <div className="stage-actions">
        {played ? (
          <>
            <Button className="on-field" onClick={() => end(true)}>
              Oui
            </Button>
            <Button className="on-field" onClick={() => end(false)}>
              Pas toujours
            </Button>
          </>
        ) : (
          <>
            <a className="btn on-field" href="https://www.chess.com/play/online" target="_blank" rel="noreferrer">
              Ouvrir chess.com <IconLink size={20} />
            </a>
            <Button kind="plain" className="on-field-plain" onClick={() => setPlayed(true)}>
              J’ai joué
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
