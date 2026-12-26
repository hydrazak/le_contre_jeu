/** Pictogrammes au trait, 24 × 24. */
import type { ReactNode } from 'react';

const icon = (body: ReactNode) =>
  function Icon({ size = 24 }: { size?: number }) {
    return (
      <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
        {body}
      </svg>
    );
  };

/** Pion. */
export const IconSession = icon(
  <path d="M12 3.2a3.1 3.1 0 0 1 2 5.5h1.4M8.6 8.7H10a3.1 3.1 0 0 1 2-5.5M10.4 8.7c0 3.4-1.2 5.4-3 7.4h9.2c-1.8-2-3-4-3-7.4M6 20.5h12v-1.6c0-1.6-1-2.8-1.4-2.8H7.4c-.4 0-1.4 1.2-1.4 2.8z" />,
);
/** Case entourée. */
export const IconReport = icon(
  <>
    <path d="M3.5 3.5h17v17h-17zM3.5 12h17M12 3.5v17" />
    <path d="M17.6 12.7c-2.6-.6-4.6.9-4.6 3.4s2 4 4.2 3.8 3.9-1.9 3.6-4.2-2.1-3.3-4-2.6" strokeWidth={2.2} />
  </>,
);
/** Feuille de résultats. */
export const IconGames = icon(<path d="M3.5 4.5h4v4h-4zM3.5 15.5h4v4h-4zM11 6.5h9.5M11 17.5h9.5M3.5 12h17" />);
export const IconProgress = icon(<path d="M3.5 4v16.5h17M7 15.5l4-4.5 3.2 2.8L20 6.5M15.8 6.5H20v4.2" />);
export const IconCoach = icon(<path d="M20.5 11.6c0 4.2-3.8 7.4-8.5 7.4-1 0-2-.1-2.9-.4L4 20.5l1.3-4.1c-1.1-1.3-1.8-3-1.8-4.8C3.5 7.4 7.3 4 12 4s8.5 3.4 8.5 7.6zM8.5 11.6h7" />);
export const IconSettings = icon(<path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 4.8v4.4M9 14.8v4.4" />);
export const IconClose = icon(<path d="M5.5 5.5l13 13M18.5 5.5l-13 13" />);
export const IconBack = icon(<path d="M14.5 5l-7 7 7 7" />);
export const IconNext = icon(<path d="M9.5 5l7 7-7 7" />);
export const IconFirst = icon(<path d="M18 5l-7 7 7 7M6.5 5v14" />);
export const IconLast = icon(<path d="M6 5l7 7-7 7M17.5 5v14" />);
export const IconFlip = icon(<path d="M7 20V5M3.5 8.5L7 5l3.5 3.5M17 4v15M13.5 15.5L17 19l3.5-3.5" />);
export const IconCheck = icon(<path d="M4.5 12.8l4.8 5L19.5 6.5" strokeWidth={2.4} />);
export const IconCross = icon(<path d="M6 6l12 12M18 6L6 18" strokeWidth={2.4} />);
export const IconSend = icon(<path d="M12 19.5v-15M5.5 11L12 4.5l6.5 6.5" strokeWidth={2.2} />);
export const IconStop = icon(<path d="M7 7h10v10H7z" fill="currentColor" />);
export const IconPause = icon(<path d="M8.5 5.5v13M15.5 5.5v13" strokeWidth={2.4} />);
export const IconPlay = icon(<path d="M7.5 5l11 7-11 7z" />);
export const IconLink = icon(<path d="M9 5H5v14h14v-4M13 4.5h6.5V11M19 5l-8.5 8.5" />);
