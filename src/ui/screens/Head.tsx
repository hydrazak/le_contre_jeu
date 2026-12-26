import type { ReactNode } from 'react';
import { setFilter } from '../../lib/store/app';
import { CLASS_LABEL } from '../../lib/training/labels';
import type { ClassFilter } from '../../lib/stats/profile';
import type { TimeClass } from '../../lib/types';
import { IconSettings } from '../Icons';
import { Segmented } from '../kit';
import { open } from '../nav';
import { useApp } from '../useApp';

export function ScreenHead({ title, children }: { title: ReactNode; children?: ReactNode }) {
  return (
    <header className="screen-head">
      <h1>{title}</h1>
      {children}
      <button type="button" className="icon-btn" aria-label="Réglages" onClick={() => open({ view: 'reglages' })}>
        <IconSettings />
      </button>
    </header>
  );
}

const ORDER: readonly TimeClass[] = ['rapid', 'blitz', 'bullet', 'daily'];

/** Cadence étudiée. N'apparaît que s'il y en a plusieurs. */
export function FilterPicker() {
  const games = useApp((s) => s.games);
  const filter = useApp((s) => s.filter);
  const played = ORDER.filter((c) => games.some((g) => g.cls === c));
  if (played.length < 2) return null;
  const options = [...played, 'toutes' as const].map((c): [ClassFilter, string] => [c, CLASS_LABEL[c]]);
  return <Segmented label="Cadence étudiée" options={options} value={filter} onChange={setFilter} />;
}
