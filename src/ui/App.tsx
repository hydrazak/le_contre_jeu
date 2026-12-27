import { useLayoutEffect, type ReactNode } from 'react';
import { IconCoach, IconGames, IconProgress, IconReport, IconSession } from './Icons';
import { goTab, useNav, type Overlay, type Tab } from './nav';
import { CoachScreen } from './screens/Coach';
import { DrillsPage } from './screens/Drills';
import { GamesScreen } from './screens/Games';
import { GameView } from './screens/GameView';
import { ImportPage } from './screens/Import';
import { NoSave } from './screens/NoSave';
import { ProgressScreen } from './screens/Progress';
import { ReportScreen } from './screens/Report';
import { SessionScreen } from './screens/Session';
import { SettingsPage } from './screens/Settings';
import { SortPage } from './screens/Sort';
import { TapsPage } from './screens/Taps';
import { Welcome } from './screens/Welcome';
import { Trainer } from './train/Trainer';
import { useApp, useWakeLock } from './useApp';

const TABS: readonly (readonly [Tab, string, (props: { size?: number }) => ReactNode])[] = [
  ['seance', 'Séance', IconSession],
  ['bilan', 'Bilan', IconReport],
  ['parties', 'Parties', IconGames],
  ['progres', 'Progrès', IconProgress],
  ['coach', 'Coach', IconCoach],
];

const SCREENS: Record<Tab, () => ReactNode> = {
  seance: SessionScreen,
  bilan: ReportScreen,
  parties: GamesScreen,
  progres: ProgressScreen,
  coach: CoachScreen,
};

function Overlaid({ top }: { top: Overlay }) {
  switch (top.view) {
    case 'partie':
      return <GameView id={top.id} ply={top.ply} />;
    case 'entrainement':
      return <Trainer run={top.run} />;
    case 'finales':
      return <DrillsPage />;
    case 'tri':
      return <SortPage />;
    case 'bouton':
      return <TapsPage />;
    case 'import':
      return <ImportPage />;
    case 'reglages':
      return <SettingsPage />;
  }
}

export function App() {
  const phase = useApp((s) => s.phase);
  const analysing = useApp((s) => s.queue.running);
  const { tab, stack } = useNav();
  useWakeLock(analysing);
  useLayoutEffect(() => {
    window.scrollTo(0, 0);
  }, [phase]);
  const Screen = SCREENS[tab];
  return (
    <>
      <div className="shell" inert={stack.length > 0}>
        {phase === 'chargement' ? (
          <main className="screen splash" aria-busy="true">
            <p className="muted">J’ouvre tes parties…</p>
          </main>
        ) : phase === 'erreur' ? (
          <NoSave />
        ) : phase === 'accueil' ? (
          <Welcome />
        ) : (
          <>
            <Screen key={tab} />
            <nav className="tabs" aria-label="Écrans">
              {TABS.map(([id, label, Icon]) => (
                <button key={id} type="button" aria-current={id === tab ? 'page' : undefined} onClick={() => goTab(id)}>
                  <Icon />
                  <span>{label}</span>
                </button>
              ))}
            </nav>
          </>
        )}
      </div>
      {stack.map((o, i) => (
        <div key={i} inert={i < stack.length - 1}>
          <Overlaid top={o} />
        </div>
      ))}
    </>
  );
}
