import { useRef } from 'react';
import { todayStr } from '../lib/util';

const fmt = (t: number) => {
  const d = new Date(t);
  const sameYear = d.getFullYear() === new Date().getFullYear();
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', ...(sameYear ? {} : { year: 'numeric' }) });
};

/**
 * "Watched 3 Dec": tap it to pick another day in the phone's/browser's own date picker.
 * New watches always get today's date; this is only for fixing it afterwards.
 */
export function DateEdit({
  at,
  onChange,
  prefix = 'Watched',
  className = '',
}: {
  at?: number;
  onChange: (t: number) => void;
  prefix?: string;
  className?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  // Imports without a known date are stored as timestamp 1.
  const known = !!at && at > 1;
  return (
    <span className={`date-edit ${className}`}>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          const el = input.current!;
          try {
            el.showPicker();
          } catch {
            el.focus();
            el.click();
          }
        }}
        title="Change the date"
      >
        {known ? `${prefix} ${fmt(at!)}` : `${prefix} · set date`}
      </button>
      <input
        ref={input}
        type="date"
        tabIndex={-1}
        aria-label="Watched on"
        max={todayStr()}
        value={known ? todayStr(new Date(at!)) : ''}
        onClick={(e) => e.stopPropagation()}
        onChange={(e) => {
          const [y, m, d] = e.target.value.split('-').map(Number);
          // Noon, so the day doesn't shift with time zones.
          if (y && m && d) onChange(new Date(y, m - 1, d, 12).getTime());
        }}
      />
    </span>
  );
}
