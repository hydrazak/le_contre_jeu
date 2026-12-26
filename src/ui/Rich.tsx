/** Texte écrit par Claude : paragraphes, gras, listes, coups cliquables. Jamais interprété comme du HTML. */
import { Fragment, type ReactNode } from 'react';
import type { Notation } from '../lib/chess/position';

const PIECES: Record<Notation, string> = { fr: 'RDTFC', en: 'KQRBN', fig: '♔♕♖♗♘' };
/** Un coup avec une lettre de pièce française ou une promotion. */
const MOVE = /(?<![A-Za-zÀ-ÿ])([RDTFC])(?=[a-h]?[1-8]?x?[a-h][1-8](?![a-z0-9]))|(?<==)([DTFC])(?![A-Za-zÀ-ÿ])/g;

/** Espaces insécables du français : pas de « ? » ni de « % » seul en début de ligne. */
const typography = (text: string): string => text.replace(/(?<=«) | (?=[»:;?!%])/g, '\u00a0');

/** Identifiant de position resté dans le texte malgré la consigne : « [d51c1cc1-…:34] ». */
const REFERENCE = /\s*[[(](?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|[ld]\d{5,}|p[0-9a-z]{5,})(?::\d+)?[\])]/gi;

/** Claude écrit en notation française : on convertit vers celle du joueur. */
export function localText(text: string, notation: Notation): string {
  const clean = typography(text.replace(REFERENCE, ''));
  if (notation === 'fr') return clean;
  const to = [...PIECES[notation]];
  return clean.replace(MOVE, (_m, a?: string, b?: string) => to[PIECES.fr.indexOf(a ?? b ?? '')] ?? '');
}

export type MoveLink = (token: string) => (() => void) | null;
const NUMBERED = /(\d{1,3}(?:\.\.\.|…|\.)\s?(?:O-O-O|O-O|[A-Z♔♕♖♗♘]?[a-h]?[1-8]?x?[a-h][1-8](?:=[A-Z♕♖♗♘])?)[+#]?)/;

function inline(text: string, link: MoveLink | undefined): ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*|\*[^*\s][^*]*\*)/).map((part, i) => {
    if (part.startsWith('**') && part.length > 4) return <strong key={i}>{inline(part.slice(2, -2), link)}</strong>;
    if (part.startsWith('*') && part.length > 2 && part.endsWith('*')) return <em key={i}>{inline(part.slice(1, -1), link)}</em>;
    if (!link) return <Fragment key={i}>{part}</Fragment>;
    return (
      <Fragment key={i}>
        {part.split(NUMBERED).map((token, k) => {
          const go = k % 2 ? link(token) : null;
          return go ? (
            <button key={k} type="button" className="move-link" onClick={go}>
              {token}
            </button>
          ) : (
            <Fragment key={k}>{token}</Fragment>
          );
        })}
      </Fragment>
    );
  });
}

const BULLET = /^\s*(?:[-•*]|\d+[.)])\s+/;

export function Rich({ text, link }: { text: string; link?: MoveLink }) {
  const blocks = text.trim().split(/\n{2,}/);
  return (
    <div className="rich">
      {blocks.map((b, i) => {
        const lines = b.split('\n').filter((l) => l.trim());
        const items = lines.filter((l) => BULLET.test(l));
        if (items.length && items.length === lines.length) {
          return (
            <ul key={i}>
              {items.map((l, k) => (
                <li key={k}>{inline(l.replace(BULLET, ''), link)}</li>
              ))}
            </ul>
          );
        }
        if (/^#{1,4}\s/.test(b)) {
          const [head, ...rest] = lines;
          return (
            <Fragment key={i}>
              <h4>{inline(head.replace(/^#+\s*/, ''), link)}</h4>
              {rest.length > 0 && <p>{inline(rest.join(' '), link)}</p>}
            </Fragment>
          );
        }
        return (
          <p key={i}>
            {lines.map((l, k) => (
              <Fragment key={k}>
                {k > 0 && <br />}
                {inline(l, link)}
              </Fragment>
            ))}
          </p>
        );
      })}
    </div>
  );
}
