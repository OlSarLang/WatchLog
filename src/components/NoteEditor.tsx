import { useEffect, useRef, useState } from 'react';
import { useStore } from '../store';

/**
 * Private note on a show or movie ("Recommended by Anna", "Skip season 2"). Saves as you type.
 * `ensureTracked` adds the title to your library first, since notes belong to library titles.
 */
export function NoteEditor({ noteKey, ensureTracked }: { noteKey: string; ensureTracked: () => void }) {
  const saved = useStore((s) => s.notes[noteKey]?.text ?? '');
  const [text, setText] = useState(saved);
  const [open, setOpen] = useState(!!saved);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const editing = useRef(false);

  // Pick up changes from elsewhere (sync, import), unless you're typing.
  useEffect(() => {
    if (!editing.current) {
      setText(saved);
      if (saved) setOpen(true);
    }
  }, [saved]);

  const save = (t: string) => {
    clearTimeout(timer.current);
    if (t.trim()) ensureTracked();
    useStore.getState().setNote(noteKey, t);
  };

  if (!open) {
    return (
      <button className="text-btn left note-add" onClick={() => setOpen(true)}>
        + Add a note
      </button>
    );
  }

  return (
    <div className="note">
      <label className="note-label" htmlFor={`note-${noteKey}`}>
        My note
      </label>
      <textarea
        id={`note-${noteKey}`}
        value={text}
        rows={Math.min(8, Math.max(2, text.split('\n').length + 1))}
        placeholder="Only you can see this, e.g. who recommended it"
        autoFocus={!saved}
        onFocus={() => (editing.current = true)}
        onChange={(e) => {
          setText(e.target.value);
          clearTimeout(timer.current);
          const v = e.target.value;
          timer.current = setTimeout(() => save(v), 800);
        }}
        onBlur={() => {
          editing.current = false;
          save(text);
          if (!text.trim()) setOpen(false);
        }}
      />
    </div>
  );
}
