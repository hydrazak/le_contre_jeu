/** Petits composants partagés. */
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { back } from './nav';
import { IconBack, IconClose } from './Icons';

export function Button({
  children,
  kind = 'primary',
  type = 'button',
  ...rest
}: {
  children: ReactNode;
  kind?: 'primary' | 'secondary' | 'plain' | 'danger';
  type?: 'button' | 'submit';
  onClick?: () => void;
  disabled?: boolean;
  className?: string;
  'aria-label'?: string;
}) {
  const { className = '', ...props } = rest;
  return (
    <button type={type} className={`btn btn-${kind} ${className}`} {...props}>
      {children}
    </button>
  );
}

/** Écran posé par-dessus les onglets. Échap ou la flèche le ferment, le focus revient où il était. */
export function Page({
  title,
  children,
  aside,
  close = false,
  onClose = back,
  className = '',
}: {
  title: ReactNode;
  children: ReactNode;
  aside?: ReactNode;
  close?: boolean;
  onClose?: () => void;
  className?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  const leave = useRef(onClose);
  useEffect(() => {
    leave.current = onClose;
  });
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent): void => {
      if (e.key === 'Escape' && !e.defaultPrevented) leave.current();
    };
    const el = box.current!;
    el.addEventListener('keydown', key);
    return () => {
      el.removeEventListener('keydown', key);
      before?.focus?.({ preventScroll: true });
    };
  }, []);
  return (
    <div className={`page ${className}`} role="dialog" aria-modal="true" aria-labelledby={id} tabIndex={-1} ref={box}>
      <header className="page-head">
        <button type="button" className="icon-btn" aria-label={close ? 'Fermer' : 'Retour'} onClick={onClose}>
          {close ? <IconClose /> : <IconBack />}
        </button>
        <h1 id={id}>{title}</h1>
        <div className="page-aside">{aside}</div>
      </header>
      {children}
    </div>
  );
}

export function Segmented<T extends string | number>({
  label,
  options,
  value,
  onChange,
}: {
  label: string;
  options: readonly (readonly [T, string])[];
  value: T;
  onChange: (v: T) => void;
}) {
  const name = useId();
  return (
    <fieldset className="segmented">
      <legend className="sr-only">{label}</legend>
      {options.map(([v, text]) => (
        <label key={v} className={v === value ? 'on' : undefined}>
          <input type="radio" name={name} checked={v === value} onChange={() => onChange(v)} />
          <span>{text}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function Meter({ value, max, label }: { value: number; max: number; label: string }) {
  const part = max > 0 ? Math.min(1, value / max) : 0;
  return (
    <div className="meter" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value}>
      <span style={{ transform: `scaleX(${part})` }} />
    </div>
  );
}

export const Note = ({ tone = 'info', children }: { tone?: 'info' | 'error'; children: ReactNode }) => (
  <p className={`note note-${tone}`} role={tone === 'error' ? 'alert' : undefined}>
    {children}
  </p>
);

export function Section({ title, children, intro }: { title: string; children: ReactNode; intro?: ReactNode }) {
  return (
    <section className="section">
      <h2>{title}</h2>
      {intro && <p className="muted">{intro}</p>}
      {children}
    </section>
  );
}
