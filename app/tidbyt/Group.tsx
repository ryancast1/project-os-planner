import { Fragment, useEffect, useRef, useState } from "react";
import {
  categories,
  type Assignment,
  type Category,
  type Placement,
} from "@/lib/tidbyt/rotation";

type Props = {
  rows: Placement[];
  grouped: boolean;
  layout: string[];
  pins: string[];
  muted: Set<string>;
  mutedCategories: Category[];
  pending: Record<string, number>;
  move: (id: string, to: number, pinned: boolean) => void;
  assign: (row: Placement, category: Assignment, to?: number) => void;
  muteCategory: (category: Category, muted: boolean) => void;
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

type Section = { title: string; category?: Category; rows: Placement[] };

export default function AppGroups({
  rows: all,
  grouped,
  layout,
  pins,
  muted,
  mutedCategories,
  pending,
  move,
  assign,
  muteCategory,
  toggle,
  duration,
  edit,
}: Props) {
  const root = useRef<HTMLElement>(null);
  const drag = useRef<{ row: Placement; origin: HTMLElement } | null>(null);
  const control = useRef(false);
  const scroll = useRef(0);
  const [collapsed, setCollapsed] = useState<Category[]>([]);
  useEffect(() => () => cancelAnimationFrame(scroll.current), []);
  const sections: Section[] = grouped
    ? layout.map((title) => {
        const category = categories.find((c) => c === title);
        return {
          title,
          category,
          rows: all.filter((r) =>
            category ? r.category === category : r.id === title,
          ),
        };
      })
    : [
        {
          title: "Pinned",
          rows: pins.map((id) => all.find((r) => r.id === id)!),
        },
        { title: "Apps", rows: all.filter((r) => !pins.includes(r.id)) },
      ];

  function clear() {
    cancelAnimationFrame(scroll.current);
    drag.current = null;
    root.current?.classList.remove("reordering");
    root.current
      ?.querySelectorAll(".dragging, .drop-before, .drop-after, .drop-category")
      .forEach((el) =>
        el.classList.remove(
          "dragging",
          "drop-before",
          "drop-after",
          "drop-category",
        ),
      );
  }
  function start(row: Placement, card: HTMLElement) {
    drag.current = { row, origin: card.closest<HTMLElement>(".app-group")! };
    card.classList.add("dragging");
    root.current?.classList.add("reordering");
  }

  // Category drops only change membership. Rotation drops stay in their original list.
  function indicate(x: number, y: number) {
    if (!root.current || !drag.current) return;
    const { origin, row } = drag.current;
    if (grouped) {
      root.current
        .querySelector(".drop-category")
        ?.classList.remove("drop-category");
      const section = document
        .elementFromPoint(x, y)
        ?.closest<HTMLElement>(
          "[data-category], [data-slot], [data-standalone]",
        );
      if (!section || section === origin || !root.current.contains(section))
        return;
      if (section.dataset.category === undefined) {
        let slot = Number(section.dataset.slot);
        if (section.dataset.standalone !== undefined) {
          const box = section.getBoundingClientRect();
          slot =
            Number(section.dataset.standalone) +
            Number(y >= box.top + box.height / 2);
        }
        const old = layout.indexOf(row.id);
        if (old >= 0 && (slot === old || slot === old + 1)) return;
        root.current
          .querySelector('[data-slot="' + slot + '"]')
          ?.classList.add("drop-category");
        return { to: old >= 0 && old < slot ? slot - 1 : slot };
      }
      section.classList.add("drop-category");
      return section.dataset.category as Category;
    }
    const others = Array.from(origin.querySelectorAll("article")).filter(
      (el) => el.dataset.id !== row.id,
    );
    others.forEach((el) => el.classList.remove("drop-before", "drop-after"));
    const i = others.findIndex((el) => {
      const box = el.getBoundingClientRect();
      return y < box.top + box.height / 2;
    });
    (others[i] ?? others.at(-1))?.classList.add(
      i < 0 ? "drop-after" : "drop-before",
    );
    return i < 0 ? others.length : i;
  }
  function trackTouch(x: number, y: number) {
    cancelAnimationFrame(scroll.current);
    const speed = y < 60 ? -10 : y > window.innerHeight - 60 ? 10 : 0;
    function tick() {
      if (!drag.current || !root.current) return;
      indicate(x, y);
      if (speed) {
        window.scrollBy(0, speed);
        scroll.current = requestAnimationFrame(tick);
      }
    }
    tick();
  }
  function drop(x: number, y: number) {
    const current = drag.current;
    const target = indicate(x, y);
    clear();
    if (!current || target === undefined) return;
    const { row, origin } = current;
    if (typeof target === "object") assign(row, "None", target.to);
    else if (typeof target === "string") assign(row, target);
    else if (origin.querySelectorAll("article")[target]?.dataset.id !== row.id)
      move(row.id, target, pins.includes(row.id));
  }
  return (
    <section
      aria-label="App rotation"
      ref={root}
      onDragOver={(e) => {
        if (
          !drag.current ||
          (!grouped && !drag.current.origin.contains(e.target as Node))
        )
          return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        indicate(e.clientX, e.clientY);
      }}
      onDrop={(e) => {
        e.preventDefault();
        if (!grouped && !drag.current?.origin.contains(e.target as Node))
          return clear();
        drop(e.clientX, e.clientY);
      }}
    >
      {sections.map(({ title, category, rows }, index) => {
        if (!category && !rows.length) return null;
        const closed = category && collapsed.includes(category);
        const silenced = category && mutedCategories.includes(category);
        return (
          <Fragment key={title}>
            {grouped && (
              <div className="group-gap" data-slot={index} aria-hidden="true" />
            )}
            <section
              className="app-group"
              data-category={category}
              data-standalone={grouped && !category ? index : undefined}
              aria-label={
                grouped && !category ? rows[0].name + " · no category" : title
              }
            >
              {category ? (
                <div className="category-heading">
                  <h2>
                    <button
                      aria-expanded={!closed}
                      onClick={() =>
                        setCollapsed((old) =>
                          closed
                            ? old.filter((c) => c !== category)
                            : [...old, category],
                        )
                      }
                    >
                      <svg
                        width="14"
                        height="14"
                        viewBox="0 0 16 16"
                        aria-hidden="true"
                      >
                        <path
                          d="m4 6 4 4 4-4"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      </svg>
                      {category} <span>{rows.length}</span>
                    </button>
                  </h2>
                  <button
                    className="group-mute"
                    aria-pressed={silenced}
                    aria-label={
                      (silenced ? "Unmute " : "Mute ") + category + " category"
                    }
                    onClick={() => muteCategory(category, !silenced)}
                  >
                    {silenced ? "Unmute group" : "Mute group"}
                  </button>
                </div>
              ) : (
                !grouped && <h2>{title}</h2>
              )}
              {!closed && !rows.length && (
                <div className="empty-group">Drop an app here</div>
              )}
              {!closed &&
                rows.map((row, i) => {
                  const { id, name } = row,
                    off = muted.has(id),
                    pinned = pins.includes(id);
                  const paused =
                    row.category &&
                    row.category !== "None" &&
                    mutedCategories.includes(row.category);
                  return (
                    <article
                      key={id}
                      data-id={id}
                      className={
                        "app-card" +
                        (off || paused || !row.enabled ? " off" : "")
                      }
                      draggable
                      onPointerDownCapture={(e) => {
                        control.current =
                          !!(e.target as Element).closest(
                            ".row-controls, .pin",
                          ) || e.pointerType !== "mouse";
                      }}
                      onDragStart={(e) => {
                        if (control.current) {
                          e.preventDefault();
                          return;
                        }
                        e.dataTransfer.setData("text/plain", id);
                        e.dataTransfer.effectAllowed = "move";
                        start(row, e.currentTarget);
                      }}
                      onDragEnd={clear}
                    >
                      <button
                        className="drag-handle"
                        aria-label={
                          "Move " +
                          name +
                          (grouped ? " between categories" : "") +
                          " with up and down arrows"
                        }
                        title="Drag or use ↑ and ↓"
                        onKeyDown={(e) => {
                          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                            e.preventDefault();
                            const step = e.key === "ArrowUp" ? -1 : 1;
                            if (grouped) {
                              if (category)
                                assign(row, "None", index + Number(step > 0));
                              else {
                                const next = sections[index + step];
                                if (next?.category) assign(row, next.category);
                                else if (next)
                                  assign(row, "None", index + step);
                              }
                            } else if (rows[i + step])
                              move(id, i + step, pinned);
                          }
                        }}
                        onPointerDown={(e) => {
                          if (e.pointerType === "mouse" || drag.current) return;
                          e.preventDefault();
                          e.currentTarget.setPointerCapture(e.pointerId);
                          start(row, e.currentTarget.closest("article")!);
                        }}
                        onPointerMove={(e) => {
                          if (
                            !e.currentTarget.hasPointerCapture(e.pointerId) ||
                            !drag.current
                          )
                            return;
                          trackTouch(e.clientX, e.clientY);
                        }}
                        onPointerUp={(e) => {
                          if (
                            e.currentTarget.hasPointerCapture(e.pointerId) &&
                            drag.current
                          ) {
                            drop(e.clientX, e.clientY);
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
                      <div className="app-title">
                        <strong>{name}</strong>
                        {paused && !category && (
                          <small>{row.category} muted</small>
                        )}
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
          </Fragment>
        );
      })}
      {grouped && (
        <div
          className="group-gap"
          data-slot={sections.length}
          aria-hidden="true"
        />
      )}
    </section>
  );
}
