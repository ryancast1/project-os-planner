import { useEffect, useRef, useState } from "react";
import { editedTimestamp, localMinute, type Entry } from "./entries";
import styles from "./log.module.css";

type Props = {
  entry: Entry | null;
  names: string[];
  busy: boolean;
  error: string;
  onClose: () => void;
  onSave: (fields: Omit<Entry, "id">) => void;
  onDelete: (id: string) => void;
};

export default function EntryForm({ entry, names, busy, error, onClose, onSave, onDelete }: Props) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [original] = useState(() => entry?.occurred_at ?? new Date().toISOString());
  const [when, setWhen] = useState(() => localMinute(original));
  const [type, setType] = useState<Entry["type"]>(entry?.type ?? "partnered");
  const [name, setName] = useState(entry?.partner_name ?? "");
  const [rating, setRating] = useState(entry?.rating ?? null);
  const [notes, setNotes] = useState(entry?.notes ?? "");
  const [confirming, setConfirming] = useState(false);
  const [timeError, setTimeError] = useState(false);

  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);

  function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy || confirming) return;
    const occurred_at = editedTimestamp(when, original);
    if (!occurred_at) {
      setTimeError(true);
      return;
    }
    onSave({
      occurred_at, type,
      partner_name: type === "partnered" ? name.trim() || null : null,
      rating: type === "partnered" ? rating : null,
      notes: notes.trim() || null,
    });
  }

  return (
    <dialog ref={dialog} className={styles.dialog} aria-labelledby="entry-title"
      onCancel={event => {
        event.preventDefault();
        if (busy) return;
        if (confirming) setConfirming(false);
        else onClose();
      }}>
      <form onSubmit={save} autoComplete="off">
        <h2 id="entry-title">{confirming ? "Delete entry?" : entry ? "Edit entry" : "Partnered"}</h2>
        {confirming && entry ? (
          <div className={styles.actions}>
            <button type="button" disabled={busy} onClick={() => setConfirming(false)}>Cancel</button>
            <button type="button" className={styles.danger} disabled={busy} onClick={() => onDelete(entry.id)}>Delete entry</button>
          </div>
        ) : (
          <>
            {entry && (
              <div role="group" aria-label="Type" className={styles.types}>
                <button type="button" aria-pressed={type === "solo"} onClick={() => setType("solo")}>Solo</button>
                <button type="button" aria-pressed={type === "partnered"} onClick={() => setType("partnered")}>Partnered</button>
              </div>
            )}
            {type === "partnered" && (
              <>
                <label>Partner name
                  <input value={name} list="partners" autoComplete="off" spellCheck={false}
                    onChange={event => setName(event.target.value)} />
                </label>
                <datalist id="partners">
                  {names.map(value => <option key={value} value={value} />)}
                </datalist>
                <fieldset>
                  <legend>Rating</legend>
                  <div className={styles.stars}>
                    {[1, 2, 3, 4, 5].map(value => (
                      <button type="button" key={value} aria-label={value === 1 ? "1 star" : value + " stars"}
                        aria-pressed={rating === value} data-filled={value <= (rating ?? 0)}
                        onClick={() => setRating(rating === value ? null : value)}>★</button>
                    ))}
                  </div>
                </fieldset>
              </>
            )}
            <div>
              <label htmlFor="entry-notes">Notes</label>
              <textarea id="entry-notes" rows={3} value={notes} spellCheck={false} onChange={event => setNotes(event.target.value)} />
            </div>
            <label>Date and time
              <input type="datetime-local" required value={when}
                onChange={event => { setWhen(event.target.value); setTimeError(false); }} />
            </label>
            {timeError && <p role="alert">Choose a valid local time.</p>}
            <div className={styles.actions}>
              {entry && <button type="button" disabled={busy} className={styles.remove}
                onClick={() => setConfirming(true)}>Delete</button>}
              <button type="button" disabled={busy} onClick={onClose}>Cancel</button>
              <button type="submit" className={styles.save} disabled={busy}>Save</button>
            </div>
          </>
        )}
        {error && <p role="alert">{error}</p>}
      </form>
    </dialog>
  );
}
