import { useRef, useState } from "react";
import type { Placement } from "@/lib/tidbyt/rotation";

type Props = {
  rows: Placement[];
  pinned: boolean;
  muted: Set<string>;
  pending: Record<string, number>;
  move: (id: string, to: number) => void;
  toggle: (id: string, kind: "pin" | "mute", active: boolean) => void;
  duration: (id: string, value: number) => void;
  edit: (row: Placement) => void;
};

function Seconds({
  row,
  value,
  change,
}: {
  row: Placement;
  value: number;
  change: (v: number) => void;
}) {
  const [draft, setDraft] = useState<string>();
  return (
    <div
      className="duration"
      role="group"
      aria-label={"Display seconds for " + row.name}
    >
      <button
        aria-label={"Decrease " + row.name + " by 5 seconds"}
        disabled={value <= 5}
        onClick={() => change(value - 5)}
      >
        −
      </button>
      <label>
        <input
          aria-label={"Duration for " + row.name}
          type="number"
          inputMode="numeric"
          min={5}
          step={5}
          value={draft ?? value}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (draft !== undefined) {
              change(Number(draft));
              setDraft(undefined);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
        <span aria-hidden>s</span>
      </label>
      <button
        aria-label={"Increase " + row.name + " by 5 seconds"}
        onClick={() => change(value + 5)}
      >
        +
      </button>
    </div>
  );
}

export default function Group({
  rows,
  pinned,
  muted,
  pending,
  move,
  toggle,
  duration,
  edit,
}: Props) {
  const root = useRef<HTMLElement>(null);
  const drag = useRef<{ id: string; to: number } | null>(null);
  const control = useRef(false);
  function clear() {
    drag.current = null;
    root.current?.classList.remove("reordering");
    root.current
      ?.querySelectorAll("article")
      .forEach((el) =>
        el.classList.remove("dragging", "drop-before", "drop-after"),
      );
  }
  function indicate(y: number) {
    if (!drag.current || !root.current) return;
    const others = Array.from(root.current.querySelectorAll("article")).filter(
      (el) => el.dataset.id !== drag.current?.id,
    );
    others.forEach((el) => el.classList.remove("drop-before", "drop-after"));
    const i = others.findIndex((el) => {
      const box = el.getBoundingClientRect();
      return y < box.top + box.height / 2;
    });
    drag.current.to = i < 0 ? others.length : i;
    (others[i] ?? others.at(-1))?.classList.add(
      i < 0 ? "drop-after" : "drop-before",
    );
  }
  function start(id: string, i: number, card: HTMLElement) {
    drag.current = { id, to: i };
    card.classList.add("dragging");
    root.current?.classList.add("reordering");
  }
  function drop() {
    const target = drag.current;
    clear();
    if (target && rows[target.to]?.id !== target.id) move(target.id, target.to);
  }
  if (!rows.length) return null;
  return (
    <section
      className="app-group"
      ref={root}
      aria-label={pinned ? "Pinned apps" : "Other apps"}
      onDragOver={(e) => {
        if (drag.current) {
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          indicate(e.clientY);
        }
      }}
      onDrop={(e) => {
        e.preventDefault();
        indicate(e.clientY);
        drop();
      }}
    >
      <h2>{pinned ? "Pinned" : "Apps"}</h2>
      {rows.map((row, i) => {
        const { id, name } = row,
          off = muted.has(id);
        return (
          <article
            key={id}
            data-id={id}
            className={"app-card" + (off || !row.enabled ? " off" : "")}
            draggable
            onPointerDownCapture={(e) => {
              control.current =
                !!(e.target as Element).closest(".row-controls, .pin") ||
                e.pointerType !== "mouse";
            }}
            onDragStart={(e) => {
              if (control.current) {
                e.preventDefault();
                return;
              }
              e.dataTransfer.setData("text/plain", id);
              e.dataTransfer.effectAllowed = "move";
              start(id, i, e.currentTarget);
            }}
            onDragEnd={clear}
          >
            <button
              className="drag-handle"
              aria-label={"Move " + name + " with up and down arrows"}
              title="Drag or use ↑ and ↓"
              onKeyDown={(e) => {
                if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                  e.preventDefault();
                  const to = i + (e.key === "ArrowUp" ? -1 : 1);
                  if (rows[to]) move(id, to);
                }
              }}
              onPointerDown={(e) => {
                if (e.pointerType === "mouse" || drag.current) return;
                e.preventDefault();
                e.currentTarget.setPointerCapture(e.pointerId);
                start(id, i, e.currentTarget.closest("article")!);
              }}
              onPointerMove={(e) => {
                if (
                  !e.currentTarget.hasPointerCapture(e.pointerId) ||
                  !drag.current
                )
                  return;
                indicate(e.clientY);
                if (e.clientY < 60) window.scrollBy(0, -12);
                if (e.clientY > window.innerHeight - 60) window.scrollBy(0, 12);
              }}
              onPointerUp={(e) => {
                if (
                  e.currentTarget.hasPointerCapture(e.pointerId) &&
                  drag.current
                ) {
                  drop();
                  e.currentTarget.releasePointerCapture(e.pointerId);
                }
              }}
              onLostPointerCapture={clear}
              onPointerCancel={(e) => {
                // Native mouse drags cancel pointer events at dragstart.
                // The card's dragend handles cleanup for those drags.
                if (e.pointerType !== "mouse") clear();
              }}
            >
              ⠿
            </button>
            <div className="app-title">
              <button
                className="pin"
                aria-pressed={pinned}
                aria-label={(pinned ? "Unpin " : "Pin ") + name}
                title={pinned ? "Unpin" : "Pin"}
                onClick={() => toggle(id, "pin", pinned)}
              >
                <svg
                  aria-hidden="true"
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path
                    transform="rotate(40 12 12)"
                    d="M7 3h10M8 3l1 7-3 3v2h12v-2l-3-3 1-7M12 15v7"
                  />
                </svg>
              </button>
              <strong>{name}</strong>
            </div>
            <div className="row-controls">
              <button
                className="mute"
                aria-pressed={off}
                aria-label={(off ? "Unmute " : "Mute ") + name}
                onClick={() => toggle(id, "mute", off)}
              >
                {off ? "Unmute" : "Mute"}
              </button>
              <Seconds
                row={row}
                value={pending[id] ?? row.seconds}
                change={(v) => duration(id, v)}
              />
              <div className="card-actions">
                <button onClick={() => edit(row)}>Edit</button>
              </div>
            </div>
          </article>
        );
      })}
    </section>
  );
}
