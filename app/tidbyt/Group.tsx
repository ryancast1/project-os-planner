import { Fragment, useEffect, useRef, useState } from "react";
import {
  categories,
  adjustDuration,
  minSeconds,
  maxSeconds,
  type Assignment,
  type Category,
  type Placement,
} from "@/lib/tidbyt/rotation";

type Props = {
  rows: Placement[];
  layout: string[];
  pins: string[];
  muted: Set<string>;
  mutedCategories: Category[];
  pending: Record<string, number>;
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
        disabled={Number(draft ?? value) <= minSeconds}
        onClick={() => change(adjustDuration(value, -1))}
      >
        −
      </button>
      <label>
        <input
          aria-label={"Duration for " + row.name}
          type="number"
          inputMode="numeric"
          min={minSeconds}
          max={maxSeconds}
          step={1}
          value={draft ?? value}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={() => {
            if (draft !== undefined) {
              change(Number(draft));
              setDraft(undefined);
            }
          }}
          onKeyDown={(e) => {
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
              e.preventDefault();
              const current = e.currentTarget.valueAsNumber;
              const next = adjustDuration(
                Number.isSafeInteger(current) ? current : value,
                e.key === "ArrowUp" ? 1 : -1,
              );
              setDraft(undefined);
              change(next);
            }
            if (e.key === "Enter") e.currentTarget.blur();
          }}
        />
        <span aria-hidden>s</span>
      </label>
      <button
        aria-label={"Increase " + row.name + " by 5 seconds"}
        disabled={Number(draft ?? value) >= maxSeconds}
        onClick={() => change(adjustDuration(value, 1))}
      >
        +
      </button>
    </div>
  );
}

type Section = {
  slot: number;
  title: string;
  category?: Category;
  rows: Placement[];
};

export default function AppGroups({
  rows: all,
  layout,
  pins,
  muted,
  mutedCategories,
  pending,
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
  const [collapsed, setCollapsed] = useState<string[]>([]);
  useEffect(() => () => cancelAnimationFrame(scroll.current), []);
  const pinnedRows: Placement[] = [];
  const sections: Section[] = layout
    .map((title, slot) => {
      const category = categories.find((c) => c === title);
      const rows = all.filter((r) =>
        category ? r.category === category : r.id === title,
      );
      // Collect pins in playback order without changing their saved positions.
      pinnedRows.push(...rows.filter((r) => pins.includes(r.id)));
      return {
        slot,
        title,
        category,
        rows: rows.filter((r) => !pins.includes(r.id)),
      };
    })
    .filter((s) => s.category || s.rows.length);
  if (pinnedRows.length)
    sections.unshift({ slot: -1, title: "Pinned", rows: pinnedRows });

  // The scheduler indexes the full category, including temporarily lifted pins.
  function position(category: Category, id: string, anchor: string) {
    return all
      .filter((r) => r.category === category && r.id !== id)
      .findIndex((r) => r.id === anchor);
  }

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

  function indicate(x: number, y: number) {
    if (!root.current || !drag.current) return;
    const { origin, row } = drag.current;
    root.current
      .querySelectorAll(".drop-category,.drop-before,.drop-after")
      .forEach((el) =>
        el.classList.remove("drop-category", "drop-before", "drop-after"),
      );
    const section = document
      .elementFromPoint(x, y)
      ?.closest<HTMLElement>("[data-category],[data-slot],[data-standalone]");
    if (
      !section ||
      !root.current.contains(section) ||
      section.dataset.category === "Pinned"
    )
      return;
    const category = section.dataset.category as Category | undefined;
    if (!category) {
      let slot = Number(section.dataset.slot);
      if (section.dataset.standalone !== undefined) {
        const box = section.getBoundingClientRect();
        slot = Number(section.dataset.standalone);
        if (y >= box.top + box.height / 2)
          slot = sections.find((s) => s.slot > slot)?.slot ?? layout.length;
      }
      const old = layout.indexOf(row.id);
      if (old >= 0 && (slot === old || slot === old + 1)) return;
      root.current
        .querySelector('[data-slot="' + slot + '"]')
        ?.classList.add("drop-category");
      return {
        category: "None" as const,
        to: old >= 0 && old < slot ? slot - 1 : slot,
      };
    }
    const cards = Array.from(section.querySelectorAll("article"));
    const others = cards.filter((el) => el.dataset.id !== row.id);
    if (!others.length) {
      if (section === origin) return;
      section.classList.add("drop-category");
      return {
        category,
        to: all.filter((r) => r.category === category).length,
      };
    }
    const i = others.findIndex((el) => {
      const box = el.getBoundingClientRect();
      return y < box.top + box.height / 2;
    });
    const to = i < 0 ? others.length : i;
    if (section === origin && cards[to]?.dataset.id === row.id) return;
    (others[i] ?? others.at(-1))?.classList.add(
      i < 0 ? "drop-after" : "drop-before",
    );
    const anchor = (others[i] ?? others.at(-1)!).dataset.id!;
    return { category, to: position(category, row.id, anchor) + Number(i < 0) };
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
    assign(current.row, target.category, target.to);
  }
  return (
    <section
      aria-label="App rotation"
      ref={root}
      onDragOver={(e) => {
        if (!drag.current) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";
        indicate(e.clientX, e.clientY);
      }}
      onDrop={(e) => {
        e.preventDefault();

        drop(e.clientX, e.clientY);
      }}
    >
      {sections.map(({ title, category, rows, slot }, index) => {
        const heading = slot === -1 ? "Pinned" : category;
        const closed = heading && collapsed.includes(heading);
        const silenced = category && mutedCategories.includes(category);
        return (
          <Fragment key={title}>
            <div
              className="group-gap"
              data-slot={slot >= 0 ? slot : undefined}
              aria-hidden="true"
            />
            <section
              className="app-group"
              data-category={heading}
              data-standalone={!heading ? slot : undefined}
              aria-label={!heading ? rows[0].name + " · no category" : title}
            >
              {heading && (
                <div className="category-heading">
                  <h2>
                    <button
                      aria-expanded={!closed}
                      onClick={() =>
                        setCollapsed((old) =>
                          closed
                            ? old.filter((c) => c !== heading)
                            : [...old, heading],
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
                      {heading} <span>{rows.length}</span>
                    </button>
                  </h2>
                  {category && (
                    <button
                      className="group-mute"
                      aria-pressed={silenced}
                      aria-label={
                        (silenced ? "Unmute " : "Mute ") +
                        category +
                        " category"
                      }
                      onClick={() => muteCategory(category, !silenced)}
                    >
                      {silenced ? "Unmute group" : "Mute group"}
                    </button>
                  )}
                </div>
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
                      draggable={!pinned}
                      onPointerDownCapture={(e) => {
                        control.current =
                          !!(e.target as Element).closest(
                            ".row-controls, .pin",
                          ) || e.pointerType !== "mouse";
                      }}
                      onDragStart={(e) => {
                        if (pinned || control.current) {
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
                        disabled={pinned}
                        aria-label={"Move " + name + " with up and down arrows"}
                        title="Drag or use ↑ and ↓"
                        onKeyDown={(e) => {
                          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                            e.preventDefault();
                            const step = e.key === "ArrowUp" ? -1 : 1;
                            if (category) {
                              if (rows[i + step])
                                assign(
                                  row,
                                  category,
                                  position(
                                    category,
                                    row.id,
                                    rows[i + step].id,
                                  ) + Number(step > 0),
                                );
                            } else {
                              const neighbor = sections[index + step];
                              if (neighbor && neighbor.slot >= 0)
                                assign(row, "None", neighbor.slot);
                            }
                          }
                        }}
                        onPointerDown={(e) => {
                          if (
                            pinned ||
                            e.pointerType === "mouse" ||
                            drag.current
                          )
                            return;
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
      <div className="group-gap" data-slot={layout.length} aria-hidden="true" />
    </section>
  );
}
