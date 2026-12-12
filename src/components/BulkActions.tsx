import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useStore } from '../store';
import type { Selection } from '../lib/selection';
import { haptic, plural } from '../lib/util';
import { toast } from '../lib/toast';
import { Icon } from './ui';

/** Bottom toolbar while a selection is active: count, select all/none, and the bulk actions. */
export function SelectionBar({
  selection,
  visibleIds,
  onList,
  onStatus,
  onRemove,
}: {
  selection: Selection;
  visibleIds: number[];
  onList: () => void;
  onStatus: () => void;
  onRemove: () => void;
}) {
  if (!selection.active) return null;
  const allSelected = visibleIds.length > 0 && visibleIds.every((id) => selection.ids.has(id));
  return (
    <div className="selection-bar">
      <div className="selection-top">
        <button className="icon-btn" onClick={selection.exit} aria-label="Cancel selection">
          <Icon name="close" size={20} />
        </button>
        <span className="grow">{selection.ids.size} selected</span>
        <button className="text-btn" onClick={() => selection.selectAll(allSelected ? [] : visibleIds)}>
          {allSelected ? 'Select none' : 'Select all'}
        </button>
      </div>
      <div className="selection-actions">
        <button className="btn grow" disabled={!selection.ids.size} onClick={onList}>
          <Icon name="list" size={18} /> List
        </button>
        <button className="btn grow" disabled={!selection.ids.size} onClick={onStatus}>
          <Icon name="bookmark" size={18} /> Status
        </button>
        <button className="btn grow remove-btn" disabled={!selection.ids.size} onClick={onRemove}>
          <Icon name="trash" size={18} /> Remove
        </button>
      </div>
    </div>
  );
}

function Checkbox({ state, onChange }: { state: 'all' | 'some' | 'none'; onChange: () => void }) {
  return (
    <input
      type="checkbox"
      checked={state === 'all'}
      ref={(el) => {
        if (el) el.indeterminate = state === 'some';
      }}
      onChange={onChange}
    />
  );
}

/** Add/remove every selected item from one or more lists at once. */
export function BulkListSheet({ items, onClose }: { items: string[]; onClose: () => void }) {
  const lists = useStore((s) => s.lists);
  const [name, setName] = useState('');
  const sorted = useMemo(() => Object.values(lists).sort((a, b) => a.name.localeCompare(b.name)), [lists]);

  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);

  const stateFor = (listItems: string[]) => {
    const n = items.filter((i) => listItems.includes(i)).length;
    return n === 0 ? 'none' : n === items.length ? 'all' : 'some';
  };

  const toggle = (listId: string, on: boolean) => {
    for (const item of items) useStore.getState().setInList(listId, item, on);
    haptic();
  };

  const create = (e: FormEvent) => {
    e.preventDefault();
    const n = name.trim();
    if (!n) return;
    const existing = sorted.find((l) => l.name.toLowerCase() === n.toLowerCase());
    const id = existing?.id ?? useStore.getState().createList(n);
    toggle(id, true);
    setName('');
    toast(`Added ${plural(items.length, 'item')} to ${existing?.name ?? n}`);
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet bulk-sheet" role="dialog" aria-label="Add to a list" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn sheet-close" onClick={onClose} aria-label="Close">
          <Icon name="close" size={20} />
        </button>
        <h2>Add {plural(items.length, 'item')} to a list</h2>
        <div className="panel list-panel">
          {sorted.map((l) => {
            const state = stateFor(l.items);
            return (
              <label key={l.id} className="list-row">
                <Checkbox state={state} onChange={() => toggle(l.id, state !== 'all')} />
                <span className="grow">{l.name}</span>
                <span className="faint small">{l.items.length}</span>
              </label>
            );
          })}
          {!sorted.length && <p className="muted small">No lists yet — make one below.</p>}
          <form className="row" onSubmit={create}>
            <input
              type="text"
              placeholder={sorted.length ? 'New list…' : 'Name your first list, e.g. Halloween'}
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={40}
            />
            <button className="btn primary" disabled={!name.trim()}>
              <Icon name="plus" size={18} />
            </button>
          </form>
        </div>
        <button className="btn primary block" onClick={onClose}>
          Done
        </button>
      </div>
    </div>
  );
}

/** Set every selected item's status at once (kind-agnostic: caller supplies the options). */
export function BulkStatusSheet<S extends string>({
  options,
  onPick,
  onClose,
}: {
  options: { id: S; label: string }[];
  onPick: (status: S) => void;
  onClose: () => void;
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', esc);
    return () => document.removeEventListener('keydown', esc);
  }, [onClose]);

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet bulk-sheet" role="dialog" aria-label="Change status" onClick={(e) => e.stopPropagation()}>
        <button className="icon-btn sheet-close" onClick={onClose} aria-label="Close">
          <Icon name="close" size={20} />
        </button>
        <h2>Set status</h2>
        <div className="stack tight-stack">
          {options.map((o) => (
            <button
              key={o.id}
              className="btn block"
              onClick={() => {
                onPick(o.id);
                onClose();
              }}
            >
              {o.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
