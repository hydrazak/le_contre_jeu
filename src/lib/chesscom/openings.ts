/** Noms d'ouvertures : chess.com donne un identifiant anglais, on affiche la famille en français. */

/** Du plus précis au plus général : le premier préfixe qui correspond gagne. */
const FAMILIES: [string, string][] = [
  ['Italian-Game-Two-Knights-Defense', 'Italienne, défense des deux cavaliers'],
  ['Kings-Pawn-Opening-Wayward-Queen-Attack', 'Attaque Parham (2.Dh5)'],
  ['Kings-Pawn-Opening-Napoleon-Attack', 'Attaque Napoléon (2.Df3)'],
  ['Kings-Pawn-Opening-Damiano-Defense', 'Défense Damiano'],
  ['Kings-Pawn-Opening-Latvian', 'Gambit letton'],
  ['Kings-Pawn-Opening-Kings-Knight-Latvian', 'Gambit letton'],
  ['Kings-Pawn-Opening-Kings-Knight-Elephant', 'Gambit éléphant'],
  ['Queens-Pawn-Opening-Accelerated-London-System', 'Système de Londres'],
  ['Queens-Pawn-Opening-London-System', 'Système de Londres'],
  ['Queens-Pawn-Opening-Colle-System', 'Système Colle'],
  ['Queens-Pawn-Opening-Stonewall-Attack', 'Attaque Stonewall'],
  ['Queens-Pawn-Opening-Rapport-Jobava', 'Système Jobava-Londres'],
  ['Queens-Pawn-Opening-Chigorin', 'Pion dame, variante Tchigorine'],
  ['Queens-Pawn-Opening-Blackmar-Diemer', 'Gambit Blackmar-Diemer'],
  ['Queens-Pawn-Opening-Blackmar', 'Gambit Blackmar-Diemer'],
  ['Reti-Opening-Kings-Indian-Attack', 'Attaque est-indienne'],
  ['Reti-Opening-Nimzo', 'Attaque Nimzo-Larsen'],
  ['Queens-Gambit-Accepted', 'Gambit dame accepté'],
  ['Queens-Gambit-Declined', 'Gambit dame refusé'],
  ['Indian-Game-Budapest', 'Gambit de Budapest'],
  ['Center-Game-Accepted', 'Partie du centre'],
  ['Alekhines-Defense', 'Défense Alekhine'],
  ['Alekhine-Defense', 'Défense Alekhine'],
  ['Amar-Opening', 'Ouverture Amar'],
  ['Anderssens-Opening', 'Ouverture Anderssen'],
  ['Barnes-Opening', 'Ouverture Barnes'],
  ['Benko-Gambit', 'Gambit Benko'],
  ['Benko-Opening', 'Ouverture hongroise'],
  ['Benoni-Defense', 'Défense Benoni'],
  ['Birds-Opening', 'Ouverture Bird'],
  ['Bird-Opening', 'Ouverture Bird'],
  ['Bishops-Opening', 'Début du fou'],
  ['Blackmar-Diemer-Gambit', 'Gambit Blackmar-Diemer'],
  ['Blackmar-Gambit', 'Gambit Blackmar-Diemer'],
  ['Bogo-Indian-Defense', 'Défense bogo-indienne'],
  ['Borg-Defense', 'Défense Borg'],
  ['Borg-Opening', 'Défense Borg'],
  ['Budapest-Gambit', 'Gambit de Budapest'],
  ['Caro-Kann-Defense', 'Défense Caro-Kann'],
  ['Catalan-Opening', 'Partie catalane'],
  ['Center-Game', 'Partie du centre'],
  ['Clemenz-Opening', 'Ouverture Clemenz'],
  ['Closed-Sicilian', 'Défense sicilienne'],
  ['Colle-System', 'Système Colle'],
  ['Danish-Gambit', 'Gambit danois'],
  ['Desprez-Opening', 'Ouverture Desprez'],
  ['Dutch-Defense', 'Défense hollandaise'],
  ['Elephant-Gambit', 'Gambit éléphant'],
  ['English-Opening', 'Partie anglaise'],
  ['English-Defense', 'Défense anglaise'],
  ['Englund-Gambit', 'Gambit Englund'],
  ['Evans-Gambit', 'Gambit Evans'],
  ['Four-Knights-Game', 'Partie des quatre cavaliers'],
  ['French-Defense', 'Défense française'],
  ['Giuoco-Piano', 'Partie italienne'],
  ['Goldsmith-Defense', 'Défense Goldsmith'],
  ['Grob-Opening', 'Ouverture Grob'],
  ['Grobs-Attack', 'Ouverture Grob'],
  ['Gruenfeld-Defense', 'Défense Grünfeld'],
  ['Grunfeld-Defense', 'Défense Grünfeld'],
  ['Hungarian-Opening', 'Ouverture hongroise'],
  ['Hungarian-Defense', 'Défense hongroise'],
  ['Indian-Game', 'Défense indienne'],
  ['Italian-Game', 'Partie italienne'],
  ['Kadas-Opening', 'Ouverture Kadas'],
  ['Kings-Fianchetto-Opening', 'Ouverture hongroise'],
  ['Kings-Gambit', 'Gambit du roi'],
  ['Kings-Indian-Attack', 'Attaque est-indienne'],
  ['Kings-Indian-Defense', 'Défense est-indienne'],
  ['Kings-Pawn-Opening', 'Ouverture du pion roi'],
  ['Latvian-Gambit', 'Gambit letton'],
  ['Lion-Defense', 'Défense du Lion'],
  ['London-System', 'Système de Londres'],
  ['Mieses-Opening', 'Ouverture Mieses'],
  ['Mexican-Defense', 'Défense mexicaine'],
  ['Modern-Defense', 'Défense moderne'],
  ['Neo-Grunfeld-Defense', 'Défense Grünfeld'],
  ['Neo-Gruenfeld-Defense', 'Défense Grünfeld'],
  ['Nimzo-Indian-Defense', 'Défense nimzo-indienne'],
  ['Nimzowitsch-Defense', 'Défense Nimzowitsch'],
  ['Nimzowitsch-Larsen-Attack', 'Attaque Nimzo-Larsen'],
  ['Nimzo-Larsen-Attack', 'Attaque Nimzo-Larsen'],
  ['Old-Benoni-Defense', 'Défense Benoni'],
  ['Old-Indian-Defense', 'Défense vieille-indienne'],
  ['Owens-Defense', 'Défense Owen'],
  ['Petrovs-Defense', 'Défense Petrov'],
  ['Petroffs-Defense', 'Défense Petrov'],
  ['Russian-Game', 'Défense Petrov'],
  ['Philidor-Defense', 'Défense Philidor'],
  ['Philidors-Defense', 'Défense Philidor'],
  ['Pirc-Defense', 'Défense Pirc'],
  ['Polish-Opening', 'Ouverture polonaise'],
  ['Polish-Defense', 'Défense polonaise'],
  ['Ponziani-Opening', 'Partie Ponziani'],
  ['Portuguese-Opening', 'Ouverture portugaise'],
  ['Queens-Gambit', 'Gambit dame'],
  ['Queens-Indian-Defense', 'Défense ouest-indienne'],
  ['Queens-Pawn-Opening', 'Ouverture du pion dame'],
  ['Queens-Pawn-Game', 'Ouverture du pion dame'],
  ['Rapport-Jobava-System', 'Système Jobava-Londres'],
  ['Rat-Defense', 'Défense du rat'],
  ['Reti-Opening', 'Début Réti'],
  ['Richter-Veresov-Attack', 'Attaque Veresov'],
  ['Ruy-Lopez', 'Partie espagnole'],
  ['Saragossa-Opening', 'Ouverture Saragosse'],
  ['Scandinavian-Defense', 'Défense scandinave'],
  ['Scotch-Gambit', 'Gambit écossais'],
  ['Scotch-Game', 'Partie écossaise'],
  ['Semi-Slav-Defense', 'Défense semi-slave'],
  ['Sicilian-Defense', 'Défense sicilienne'],
  ['Slav-Defense', 'Défense slave'],
  ['Sodium-Attack', 'Ouverture Sodium'],
  ['St-George-Defense', 'Défense Saint-Georges'],
  ['Tarrasch-Defense', 'Défense Tarrasch'],
  ['Three-Knights-Opening', 'Partie des trois cavaliers'],
  ['Three-Knights-Game', 'Partie des trois cavaliers'],
  ['Torre-Attack', 'Attaque Torre'],
  ['Trompowsky-Attack', 'Attaque Trompowsky'],
  ['Two-Knights-Defense', 'Italienne, défense des deux cavaliers'],
  ['Van-Geet-Opening', 'Ouverture Van Geet'],
  ['Vant-Kruijs-Opening', 'Ouverture Van ’t Kruijs'],
  ['Van-t-Kruijs-Opening', 'Ouverture Van ’t Kruijs'],
  ['Vienna-Gambit', 'Partie viennoise'],
  ['Vienna-Game', 'Partie viennoise'],
  ['Ware-Opening', 'Ouverture Ware'],
];

export const NO_OPENING = 'Ouverture non classée';

/** Extrait l'identifiant depuis « https://www.chess.com/openings/Sicilian-Defense-… ». */
export function openingSlug(url: string | undefined | null): string | null {
  if (!url) return null;
  const m = /\/openings\/([^?#]+)/.exec(url);
  const slug = m ? m[1] : url;
  return !slug || /^undefined$/i.test(slug) ? null : slug;
}

/** Convertit « Sicilian Defense: Najdorf Variation » (export Lichess) dans le même format. */
export const slugFromName = (name: string): string =>
  name.replace(/['’.,]/g, '').replace(/[:#]/g, ' ').trim().replace(/\s+/g, '-');

/** Le nom seul, sans les coups qui le suivent : « …-Exchange-Variation...5.Nf3-c6 », « …-Main-Line-4.Be3 ». */
const nameOnly = (slug: string): string => slug.split(/\.{3}|-\d/)[0].replace(/-with$/, '');

/** Entrée de la table : le début du nom, sinon une famille citée plus loin (« Alapin-Sicilian-Defense »). */
const known = (name: string): [string, string] | undefined =>
  FAMILIES.find(([key]) => name.startsWith(key)) ?? FAMILIES.find(([key]) => name.includes(`-${key}`));

/** Famille d'ouverture en français. */
export function openingFamily(slug: string | null): string {
  if (!slug) return NO_OPENING;
  const name = nameOnly(slug);
  // Le Londres se joue contre presque tout : chess.com le range dans plusieurs familles.
  if (/-London(-|$)/.test(name)) return 'Système de Londres';
  const family = known(name);
  if (family) return family[1];
  // Famille inconnue : les mots avant « Opening », « Defense », « Game »…
  const words = name.split('-');
  const stop = words.findIndex((w) => /^(Opening|Defense|Game|Gambit|Attack|System)$/.test(w));
  return words.slice(0, stop >= 0 ? stop + 1 : 3).join(' ');
}

/** Variantes les plus jouées ; les autres gardent leur nom international. */
const LINES: Record<string, string> = {
  Accepted: 'accepté',
  Advance: 'variante d’avance',
  Classical: 'variante classique',
  Closed: 'variante fermée',
  Declined: 'refusé',
  Exchange: 'variante d’échange',
  'Four Pawns Attack': 'attaque des quatre pions',
  'Main Line': 'ligne principale',
  Modern: 'variante moderne',
  Normal: 'variante normale',
  Open: 'variante ouverte',
  'Open Accelerated Dragon': 'Dragon accéléré',
  'Open Dragon': 'Dragon',
  'Open Najdorf': 'Najdorf',
  'Two Knights': 'variante des deux cavaliers',
};

/** Variante précise, sans les coups : « Najdorf », « variante d'échange ». Vide si c'est la ligne générale. */
export function openingLine(slug: string | null): string {
  if (!slug) return '';
  const name = nameOnly(slug);
  const key = known(name)?.[0];
  if (!key || !name.startsWith(key)) return '';
  const line = name
    .slice(key.length)
    .split('-')
    .filter((w) => w && !/^(Opening|Defense|Game|Variation)$/.test(w))
    .join(' ');
  return LINES[line] ?? line;
}
