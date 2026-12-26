"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { localTrackingTime, trichLogFields } from "@/lib/localTrackingTime";
import { useTrackingDay } from "@/lib/useTrackingDay";
import { movePlanSchedule, planClockTime, planEndDate, planScheduleFields, resizePlanEnd } from "@/lib/planSchedule";
import DayScheduleView, { type DayScheduleItem } from "@/components/DayScheduleView";
import DayDetail from "../weather/DayDetail";
import Attribution from "../weather/Attribution";
import { useForecast } from "../weather/useForecast";
import { condition } from "@/lib/weather";
import { forecastDay, plannerDate, tripsOnDate } from "@/lib/weatherTrips";
import { NotesButton, NotesModal } from "@/components/DayNotes";
import TaskDivider from "@/components/TaskDivider";
import { hasTaskDivider, setTaskDivider, taskNoteText } from "@/lib/taskNotes";

type WindowKind = "workweek" | "weekend";

type Task = {
  id: string;
  title: string;
  notes: string | null;
  status: "open" | "done" | "canceled";
  scheduled_for: string | null; // YYYY-MM-DD
  window_kind: WindowKind | null;
  window_start: string | null; // YYYY-MM-DD
  project_goal_id: string | null;
  created_at: string;
  completed_at?: string | null;
  sort_order?: number;
};

type Plan = {
  id: string;
  title: string;
  notes: string | null;
  starts_at: string | null; // ISO (optional time)
  ends_at: string | null; // ISO (optional time)  <-- keep, but NOT used for multi-day
  end_date: string | null; // YYYY-MM-DD (multi-day end)
  day_off: boolean | null; // day off flag (calendar shading)
  status: "open" | "done" | "canceled";
  scheduled_for: string | null; // YYYY-MM-DD
  window_kind: WindowKind | null;
  window_start: string | null; // YYYY-MM-DD
  project_goal_id: string | null;
  created_at: string;
  completed_at?: string | null;
};


type Focus = {
  id: string;
  title: string;
  notes: string | null;
  status: "active" | "archived";
  scheduled_for: string | null; // YYYY-MM-DD
  window_kind: WindowKind | null;
  window_start: string | null; // YYYY-MM-DD
  content_category?: string | null; // cook/watch/listen/read (movies handled separately)
  project_goal_id: string | null;
  created_at: string;
  sort_order?: number;
};

type Habit = {
  id: string;
  name: string;
  short_label: string | null;
  notes?: string | null;
  is_active: boolean;
  created_at: string;
};

type HabitLog = {
  habit_id: string;
  done_on: string; // YYYY-MM-DD
};

type ItemType = "task" | "plan" | "focus";

type DrawerWindow = "thisWeek" | "thisWeekend" | "nextWeek" | "nextWeekend" | "open";

type ContentTab = "cook" | "watch" | "movies" | "city" | "listen" | "read";

// New content system types
type ContentItemRow = {
  id: string;
  user_id: string;
  title: string;
  notes: string | null;
  category: string; // cook, watch, listen, read, city
  is_ongoing: boolean;
  status: "active" | "done";
  scheduled_for: string | null; // YYYY-MM-DD (only for one-offs when scheduled to a specific day)
  window_kind: WindowKind | null; // for parking lot placement
  window_start: string | null; // YYYY-MM-DD for parking lot placement
  sort_order: number;
  day_sort_order: number | null; // for sorting within a specific day
  created_at: string;
  completed_at: string | null;
};

type ContentSessionRow = {
  id: string;
  user_id: string;
  content_item_id: string | null;
  movie_tracker_id: string | null;
  scheduled_for: string | null; // YYYY-MM-DD (null if in parking lot)
  window_kind: WindowKind | null; // for parking lot placement
  window_start: string | null; // YYYY-MM-DD for parking lot placement
  status: "open" | "done";
  day_sort_order: number | null; // for sorting within a specific day
  created_at: string;
  completed_at: string | null;
};


type MovieTrackerItem = {
  id: string;
  title: string;
  priority: number | null;
  note?: string | null;
};

type ProjectGoal = {
  id: string;
  goal: string;
  bucket: string;
  archived: boolean;
  created_at: string;
};

type MoveTarget = { label: string; value: string; group: "days" | "parking" };

type DayNote = {
  note_date: string; // YYYY-MM-DD
  notes: string;
};

type PlanningWindows = {
  thisWeekStart: string; // Monday
  nextWeekStart: string; // Monday
  thisWeekendStart: string; // Saturday
  nextWeekendStart: string; // Saturday
};

function clsx(...parts: Array<string | false | null | undefined>) {
  return parts.filter(Boolean).join(" ");
}

function toISODate(d: Date) {
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${yyyy}-${mm}-${dd}`;
}

function plannerTodayDate(now = new Date()) {
  const d = new Date(now);
  d.setHours(d.getHours() - 3);
  d.setHours(0, 0, 0, 0);
  return d;
}

function nextPlannerDayBoundary(now = new Date()) {
  const d = new Date(now);
  d.setHours(3, 0, 0, 0);
  if (now >= d) d.setDate(d.getDate() + 1);
  return d;
}

function fromISODate(iso: string) {
  const [y, m, d] = iso.split("-").map((x) => Number(x));
  const dt = new Date(y, m - 1, d);
  dt.setHours(0, 0, 0, 0);
  return dt;
}

function fmtDayLabel(d: Date, index: number) {
  if (index === 0) return "Today";
  if (index === 1) return "Tomorrow";
  return d.toLocaleDateString(undefined, { weekday: "long" });
}

function fmtMonthDay(d: Date) {
  return d.toLocaleDateString(undefined, { month: "long", day: "numeric" });
}

function plannerSaveMessage(error: unknown) {
  return error && typeof error === "object" && "message" in error
    ? String(error.message) : "The change could not be saved.";
}

function useSheetSave() {
  const pending = useRef(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState("");
  async function submit(action: () => Promise<void>) {
    if (pending.current) return;
    pending.current = true;
    setSaving(true);
    setSaveError("");
    try {
      await action();
    } catch (error) {
      setSaveError(plannerSaveMessage(error));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }
  return { saving, saveError, setSaveError, submit };
}

const nativeDateTimeSizing = "block w-full min-w-0 max-w-full appearance-none [&::-webkit-date-and-time-value]:text-left";
const sheetFieldClass = "block w-full min-w-0 rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-2 text-[16px] leading-5 text-neutral-100 outline-none focus:border-neutral-500 sm:text-sm";
const sheetDateTimeClass = `${sheetFieldClass} ${nativeDateTimeSizing} h-10 scheme-dark [&::-webkit-date-and-time-value]:m-0 [&::-webkit-datetime-edit]:p-0 [&::-webkit-datetime-edit-fields-wrapper]:p-0`;

function PlanTimingInputs({ startDate, startTime, endTime, endDate, onStartTime, onEndTime, onEndDate }: {
  startDate: string;
  startTime: string;
  endTime: string;
  endDate: string;
  onStartTime: (value: string) => void;
  onEndTime: (value: string) => void;
  onEndDate: (value: string) => void;
}) {
  return (
    <div className="space-y-2">
      <label className="block">
        <span className="mb-1 block text-xs text-neutral-400">End date (optional)</span>
        <input type="date" min={startDate} value={endDate} onChange={(e) => onEndDate(e.target.value)} className={sheetDateTimeClass} />
      </label>
      <div className="grid grid-cols-2 gap-2 max-[359px]:grid-cols-1">
        <label className="block min-w-0">
          <span className="mb-1 block text-xs text-neutral-400">Start time (optional)</span>
          <input type="time" step="1" value={startTime} onChange={(e) => onStartTime(e.target.value)} className={sheetDateTimeClass} />
        </label>
        <label className="block min-w-0">
          <span className="mb-1 block text-xs text-neutral-400">End time (optional)</span>
          <input type="time" step="1" value={endTime} onChange={(e) => onEndTime(e.target.value)} className={sheetDateTimeClass} />
        </label>
      </div>
    </div>
  );
}

function startOfWeekMonday(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  const day = x.getDay(); // 0=Sun
  const diff = (day + 6) % 7; // Mon=0
  x.setDate(x.getDate() - diff);
  return x;
}

function addDays(d: Date, n: number) {
  const x = new Date(d);
  x.setDate(x.getDate() + n);
  return x;
}

function upcomingSaturday(d: Date) {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  const day = x.getDay(); // 0=Sun
  const daysUntilSat = (6 - day + 7) % 7;
  x.setDate(x.getDate() + daysUntilSat);
  return x;
}

function computePlanningWindows(today: Date): PlanningWindows {
  const dow = today.getDay(); // 0 Sun ... 6 Sat

  // Workweek planning rolls over at weekend: Sat/Sun plan for next Mon-Fri
  const baseWeekMonday = startOfWeekMonday(today);
  const planningWeekMonday = dow === 6 || dow === 0 ? addDays(baseWeekMonday, 7) : baseWeekMonday;

  // Weekend planning: Mon-Fri refers to upcoming weekend; Sat/Sun refers to current weekend
  const thisWeekendSat = dow === 6 ? today : dow === 0 ? addDays(today, -1) : upcomingSaturday(today);

  const thisWeekStart = toISODate(planningWeekMonday);
  const nextWeekStart = toISODate(addDays(planningWeekMonday, 7));
  const thisWeekendStart = toISODate(thisWeekendSat);
  const nextWeekendStart = toISODate(addDays(thisWeekendSat, 7));

  return { thisWeekStart, nextWeekStart, thisWeekendStart, nextWeekendStart };
}

function locationValueFor(item: { scheduled_for: string | null; window_kind: WindowKind | null; window_start: string | null }) {
  if (item.scheduled_for) return `D|${item.scheduled_for}`;
  if (item.window_kind && item.window_start) return `P|${item.window_kind}|${item.window_start}`;
  return "none";
}

function TimePill({ startsAt, endsAt }: { startsAt: string | null; endsAt: string | null }) {
  if (!startsAt && !endsAt) return null;
  const fmt = (iso: string) =>
    new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

  const text = startsAt && endsAt ? `${fmt(startsAt)}–${fmt(endsAt)}` : startsAt ? fmt(startsAt) : "";
  return (
    <span className="ml-2 rounded-md border border-neutral-800 bg-neutral-950 px-1.5 py-0.5 text-[11px] text-neutral-300">
      {text}
    </span>
  );
}

function DragHandle({ className = "", onTouchDragStart }: { className?: string; onTouchDragStart?: () => void }) {
  return (
    <div
      className={`cursor-grab active:cursor-grabbing touch-none ${className}`}
      aria-label="Drag to reorder"
      onTouchStart={(e) => {
        if (onTouchDragStart) {
          e.stopPropagation();
          onTouchDragStart();
        }
      }}
    >
      <svg className="h-4 w-4 text-neutral-500" fill="none" viewBox="0 0 24 24">
        <path stroke="currentColor" strokeLinecap="round" strokeWidth={2}
              d="M9 5h.01M9 12h.01M9 19h.01M15 5h.01M15 12h.01M15 19h.01" />
      </svg>
    </div>
  );
}

function RowShell({
  tone,
  children,
  onEdit,
  onTap,
  compact,
  draggable = false,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  isDragging = false,
  isDropTarget = false,
  dropPosition,
  dragItemId,
}: {
  tone?: "normal" | "overdue";
  children: React.ReactNode;
  onEdit?: () => void;
  onTap?: () => void;
  compact?: boolean;
  draggable?: boolean;
  onDragStart?: React.DragEventHandler<HTMLDivElement>;
  onDragEnd?: React.DragEventHandler<HTMLDivElement>;
  onDragOver?: React.DragEventHandler<HTMLDivElement>;
  onDrop?: React.DragEventHandler<HTMLDivElement>;
  isDragging?: boolean;
  isDropTarget?: boolean;
  dropPosition?: "above" | "below" | null;
  dragItemId?: string;
}) {
  const timerRef = useRef<number | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);

  const clear = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startRef.current = null;
  };

  const isInteractiveTarget = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return false;
    return Boolean(target.closest("button,select,input,textarea,a,label"));
  };

  const start = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!onEdit) return;

    // Long-press edit ONLY on touch. Desktop uses right-click.
    if (e.pointerType !== "touch") return;

    // If they pressed on a control inside the row (checkbox/move select), do not arm edit.
    if (isInteractiveTarget(e.target)) return;

    clear();
    startRef.current = { x: e.clientX, y: e.clientY };

    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      startRef.current = null;
      onEdit();
    }, 650);
  };

  const maybeCancelOnMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch") return;
    if (!timerRef.current) return;
    if (!startRef.current) return;

    const dx = e.clientX - startRef.current.x;
    const dy = e.clientY - startRef.current.y;
    if (dx * dx + dy * dy > 10 * 10) {
      // user is scrolling/dragging
      clear();
    }
  };

  return (
    <div
      className={clsx(
        "relative flex items-center border-b border-neutral-800 last:border-b-0 transition-all duration-150",
        compact ? "gap-1 px-2 py-1" : "gap-2 px-3 py-2",
        tone === "overdue" ? "bg-red-950/20" : "bg-transparent",
        isDragging && "opacity-40"
      )}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onClick={(e) => {
        if (!onTap) return;
        if (isInteractiveTarget(e.target)) return;
        onTap();
      }}
      onPointerDown={start}
      onPointerMove={maybeCancelOnMove}
      onPointerUp={clear}
      onPointerCancel={clear}
      onPointerLeave={clear}
      onContextMenu={(e) => {
        if (!onEdit) return;
        e.preventDefault();
        onEdit();
      }}
      style={{ touchAction: "manipulation" }}
      data-drag-item-id={dragItemId}
    >
      {/* Drop indicator line */}
      {isDropTarget && dropPosition === "above" && (
        <div className="absolute left-0 right-0 top-0 h-0.5 bg-emerald-400 z-10" />
      )}
      {isDropTarget && dropPosition === "below" && (
        <div className="absolute left-0 right-0 bottom-0 h-0.5 bg-emerald-400 z-10" />
      )}
      {children}
    </div>
  );
}

function MoveSelect({
  value,
  onChange,
  moveTargets,
  compact,
}: {
  value: string;
  onChange: (v: string) => void;
  moveTargets: MoveTarget[];
  compact?: boolean;
}) {
  const [customDate, setCustomDate] = useState<string | null>(null);
  const dayTargets = moveTargets.filter((t) => t.group === "days");
  const parkingTargets = moveTargets.filter((t) => t.group === "parking");
  const selectedDate = value.startsWith("D|") ? value.slice(2) : null;
  const isCustomTarget = selectedDate !== null && !dayTargets.some((target) => target.value === value);
  const dateValue = customDate ?? (isCustomTarget ? selectedDate : null);
  const showDatePicker = dateValue !== null;

  return (
    <div
      className={clsx("min-w-0 max-w-full shrink-0", showDatePicker && "w-40 space-y-1")}
      onPointerDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.stopPropagation()}
    >
      <select
        value={showDatePicker ? "__custom_date__" : value}
        onChange={(e) => {
          const next = e.target.value;
          if (next === "__custom_date__") {
            setCustomDate(selectedDate ?? toISODate(plannerTodayDate()));
          } else {
            setCustomDate(null);
            onChange(next);
          }
        }}
        className={clsx(
          "max-w-full rounded-lg border border-neutral-800 bg-neutral-950 px-2 text-neutral-200 outline-none",
          compact ? "h-6 px-1.5 text-[11px]" : "h-8 text-[16px] sm:text-xs",
          showDatePicker && "w-full",
        )}
        aria-label="Move"
        title="Move"
      >
        {dayTargets.map((t) => (
          <option key={t.value} value={t.value}>
            {t.label}
          </option>
        ))}
        <option value="__sep" disabled>
          ──────────
        </option>
        {parkingTargets.map((t) => (
          <option key={t.value} value={t.value}>
            {t.label}
          </option>
        ))}
        <option value="__custom_date__">Pick a date…</option>
      </select>
      {showDatePicker && (
        <form
          className="space-y-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (!dateValue || dateValue === selectedDate) return;
            setCustomDate(null);
            onChange(`D|${dateValue}`);
          }}
        >
          <input
            type="date"
            aria-label="Move to date"
            value={dateValue}
            onChange={(e) => setCustomDate(e.target.value)}
            required
            className={sheetDateTimeClass}
          />
          {customDate !== null && (
            <div className="flex justify-end gap-1">
              <button type="button" onClick={() => setCustomDate(null)} className="rounded-md border border-neutral-800 bg-neutral-950 px-2 py-1 text-xs text-neutral-300">
                Cancel
              </button>
              <button type="submit" disabled={!dateValue || dateValue === selectedDate} className="rounded-md bg-neutral-100 px-2 py-1 text-xs font-semibold text-neutral-900 disabled:opacity-50">
                Move
              </button>
            </div>
          )}
        </form>
      )}
    </div>
  );
}

function TaskRow({
  task,
  moveTargets,
  onMove,
  onToggleDone,
  onEdit,
  tone,
  compact,
  divider,
  showDragHandle = false,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  isDragging = false,
  isDropTarget = false,
  dropPosition,
  onTouchDragStart,
}: {
  task: Task;
  moveTargets: MoveTarget[];
  onMove: (id: string, targetValue: string) => void;
  onToggleDone: (id: string, nextDone: boolean) => void;
  onEdit: (t: Task) => void;
  tone?: "normal" | "overdue";
  compact?: boolean;
  divider?: { active: boolean; dragInProgress: boolean; onToggle: () => void };
  showDragHandle?: boolean;
  onDragStart?: (id: string) => void;
  onDragEnd?: () => void;
  onDragOver?: React.DragEventHandler<HTMLDivElement>;
  onDrop?: () => void;
  isDragging?: boolean;
  isDropTarget?: boolean;
  dropPosition?: "above" | "below" | null;
  onTouchDragStart?: (id: string) => void;
}) {
  const isDone = task.status === "done";
  const [showMove, setShowMove] = useState(false);
  const todayTarget = moveTargets.find((t) => t.group === "days" && t.label === "Today") ?? moveTargets.find((t) => t.group === "days");

  const row = (
    <RowShell
      tone={tone}
      compact={compact}
      onEdit={() => onEdit(task)}
      draggable={showDragHandle}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", task.id);
        onDragStart?.(task.id);
      }}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDrop={onDrop}
      isDragging={isDragging}
      isDropTarget={isDropTarget}
      dropPosition={dropPosition}
      dragItemId={task.id}
    >
      <button
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => {
          e.stopPropagation();
          onToggleDone(task.id, !isDone);
        }}
        className={clsx(
          compact ? "shrink-0 h-4 w-4 rounded border grid place-items-center" : "shrink-0 h-6 w-6 rounded-md border grid place-items-center",
          isDone ? "border-emerald-400/70 bg-emerald-300 text-neutral-900" : "border-neutral-700 bg-neutral-950 text-neutral-200"
        )}
        aria-label={isDone ? "Mark not done" : "Mark done"}
        title={isDone ? "Mark not done" : "Mark done"}
      >
        {isDone ? "✓" : ""}
      </button>

      <div className="min-w-0 flex-1 cursor-pointer" onClick={() => setShowMove((s) => !s)}>
        <div
          className={clsx(
            "truncate",
            compact ? "text-[11px]" : "text-sm",
            isDone ? "text-emerald-300" : "text-neutral-200"
          )}
        >
          {task.title}
        </div>
      </div>

      {showDragHandle && (
        <DragHandle className={compact ? "ml-1" : "ml-2"} onTouchDragStart={() => onTouchDragStart?.(task.id)} />
      )}

      {showMove && tone === "overdue" && todayTarget && (
        <button
          type="button"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            setShowMove(false);
            onMove(task.id, todayTarget.value);
          }}
          className={clsx(
            "shrink-0 rounded-lg border border-red-500/60 bg-red-500/10 font-semibold text-red-100 outline-none hover:bg-red-500/20",
            compact ? "h-6 px-2 text-[11px]" : "h-8 px-3 text-[16px] sm:text-xs"
          )}
          aria-label="Move overdue task to today"
          title="Move overdue task to today"
        >
          Today
        </button>
      )}

      {showMove && tone !== "overdue" && (
        <MoveSelect compact={compact} value={locationValueFor(task)} onChange={(v) => onMove(task.id, v)} moveTargets={moveTargets} />
      )}
    </RowShell>
  );

  return (
    <>
      {divider && (
        <div className={clsx("relative h-0", divider.dragInProgress && "pointer-events-none")}>
          <TaskDivider active={divider.active} compact={compact} onToggle={divider.onToggle} />
        </div>
      )}
      {row}
    </>
  );
}

function PlanRow({
  plan,
  moveTargets,
  onMove,
  onEdit,
  compact,
}: {
  plan: Plan;
  moveTargets: MoveTarget[];
  onMove: (id: string, targetValue: string) => void;
  onEdit: (p: Plan) => void;
  compact?: boolean;
}) {
  const [showMove, setShowMove] = useState(false);
  return (
    <RowShell compact={compact} onEdit={() => onEdit(plan)}>
      <div className="min-w-0 flex-1 cursor-pointer" onClick={() => setShowMove((s) => !s)}>
        <div className={clsx("truncate", compact ? "text-[11px]" : "text-sm")}>
          {plan.title}
          <TimePill startsAt={plan.starts_at} endsAt={plan.ends_at} />
        </div>
      </div>

      {showMove && (
        <MoveSelect compact={compact} value={locationValueFor(plan)} onChange={(v) => onMove(plan.id, v)} moveTargets={moveTargets} />
      )}
    </RowShell>
  );
}

function FocusRow({
  focus,
  moveTargets,
  onMove,
  onEdit,
  compact,
  showDragHandle = false,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  isDragging = false,
  isDropTarget = false,
  dropPosition,
  onTouchDragStart,
}: {
  focus: Focus;
  moveTargets: MoveTarget[];
  onMove: (id: string, targetValue: string) => void;
  onEdit: (f: Focus) => void;
  compact?: boolean;
  showDragHandle?: boolean;
  onDragStart?: (id: string) => void;
  onDragEnd?: () => void;
  onDragOver?: React.DragEventHandler<HTMLDivElement>;
  onDrop?: () => void;
  isDragging?: boolean;
  isDropTarget?: boolean;
  dropPosition?: "above" | "below" | null;
  onTouchDragStart?: (id: string) => void;
}) {
  const [showMove, setShowMove] = useState(false);
  return (
    <RowShell
      compact={compact}
      onEdit={() => onEdit(focus)}
      draggable={showDragHandle}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", focus.id);
        onDragStart?.(focus.id);
      }}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDrop={onDrop}
      isDragging={isDragging}
      isDropTarget={isDropTarget}
      dropPosition={dropPosition}
      dragItemId={focus.id}
    >
      <div className="min-w-0 flex-1 cursor-pointer" onClick={() => setShowMove((s) => !s)}>
        <div className={clsx("truncate", compact ? "text-[11px]" : "text-sm")}>{focus.title}</div>
      </div>

      {showDragHandle && (
        <DragHandle className={compact ? "ml-1" : "ml-2"} onTouchDragStart={() => onTouchDragStart?.(focus.id)} />
      )}

      {showMove && (
        <MoveSelect compact={compact} value={locationValueFor(focus)} onChange={(v) => onMove(focus.id, v)} moveTargets={moveTargets} />
      )}
    </RowShell>
  );
}

// ContentRow: Displays a content item on day cards with checkbox
// Used for both scheduled one-offs and ongoing item sessions
function ContentRow({
  title,
  isDone,
  onToggleDone,
  onMove,
  moveTargets,
  compact,
  currentValue = "none",
  showDragHandle = false,
  isDragging = false,
  isDropTarget = false,
  dropPosition,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  onTouchDragStart,
  itemId,
  contentType,
  onEdit,
}: {
  title: string;
  isDone: boolean;
  onToggleDone: () => void;
  onMove?: (targetValue: string) => void;
  moveTargets?: MoveTarget[];
  compact?: boolean;
  currentValue?: string;
  showDragHandle?: boolean;
  isDragging?: boolean;
  isDropTarget?: boolean;
  dropPosition?: "above" | "below" | null;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  onDragOver?: React.DragEventHandler<HTMLDivElement>;
  onDrop?: () => void;
  onTouchDragStart?: () => void;
  itemId?: string;
  contentType?: "item" | "session";
  onEdit?: () => void;
  onDelete?: () => void;
}) {
  const [showMove, setShowMove] = useState(false);
  const longPressTimer = useRef<NodeJS.Timeout | null>(null);

  const handleContextMenu = (e: React.MouseEvent) => {
    if (!onEdit) return;
    e.preventDefault();
    onEdit();
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (!onEdit) return;
    longPressTimer.current = setTimeout(() => {
      longPressTimer.current = null;
      onEdit();
    }, 500);
  };

  const handleTouchEnd = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleTouchMove = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  return (
    <div
      data-drag-item-id={itemId}
      data-drag-content-type={contentType}
      draggable={showDragHandle}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        onDragStart?.();
      }}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDrop={(e) => {
        e.preventDefault();
        onDrop?.();
      }}
      onContextMenu={handleContextMenu}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchMove={handleTouchMove}
      className={clsx(
        isDragging && "opacity-50",
        isDropTarget && dropPosition === "above" && "border-t-2 border-t-blue-400",
        isDropTarget && dropPosition === "below" && "border-b-2 border-b-blue-400"
      )}
    >
      <RowShell compact={compact}>
        <button
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onToggleDone();
          }}
          className={clsx(
            compact ? "shrink-0 h-4 w-4 rounded border grid place-items-center" : "shrink-0 h-6 w-6 rounded-md border grid place-items-center",
            isDone ? "border-emerald-400/70 bg-emerald-300 text-neutral-900" : "border-neutral-700 bg-neutral-950 text-neutral-200"
          )}
          aria-label={isDone ? "Mark not done" : "Mark done"}
          title={isDone ? "Mark not done" : "Mark done"}
        >
          {isDone ? "✓" : ""}
        </button>

        <div className="min-w-0 flex-1 cursor-pointer" onClick={() => onMove && setShowMove((s) => !s)}>
          <div
            className={clsx(
              "truncate",
              compact ? "text-[11px]" : "text-sm",
              isDone ? "text-emerald-300" : "text-neutral-200"
            )}
          >
            {title}
          </div>
        </div>

        {showMove && onMove && moveTargets && (
          <MoveSelect compact={compact} value={currentValue} onChange={(v) => { setShowMove(false); onMove(v); }} moveTargets={moveTargets} />
        )}

        {showDragHandle && (
          <DragHandle className={compact ? "ml-1" : "ml-2"} onTouchDragStart={onTouchDragStart} />
        )}
      </RowShell>
    </div>
  );
}

// ContentTabItem: Displays a content item in the content tab with schedule dropdown
function ContentTabItem({
  item,
  moveTargets,
  onSchedule,
  onToggleDone,
  onEdit,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  onTouchDragStart,
  isDragging = false,
  isDropTarget = false,
  dropPosition,
}: {
  item: ContentItemRow;
  moveTargets: MoveTarget[];
  onSchedule: (targetDate: string) => void;
  onToggleDone: () => void;
  onEdit: () => void;
  onDelete: () => void;
  onDragStart?: () => void;
  onDragEnd?: () => void;
  onDragOver?: React.DragEventHandler<HTMLDivElement>;
  onDrop?: () => void;
  onTouchDragStart?: () => void;
  isDragging?: boolean;
  isDropTarget?: boolean;
  dropPosition?: "above" | "below" | null;
}) {
  const [showDropdown, setShowDropdown] = useState(false);
  const longPressTimer = useRef<NodeJS.Timeout | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);

  const isDone = item.status === "done";

  // Determine current value based on scheduled_for or window_kind/window_start
  const currentValue = useMemo(() => {
    // Check for parking lot placement first
    if (item.window_kind && item.window_start) {
      return `P|${item.window_kind}|${item.window_start}`;
    }
    // Check for specific day
    if (item.scheduled_for) {
      const dayMatch = moveTargets.find(
        (t) => t.group === "days" && t.value === `D|${item.scheduled_for}`
      );
      if (dayMatch) return dayMatch.value;
      return `D|${item.scheduled_for}`;
    }
    return "none";
  }, [item.scheduled_for, item.window_kind, item.window_start, moveTargets]);

  const handleContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    onEdit();
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    longPressTimer.current = setTimeout(() => {
      longPressTimer.current = null;
      onEdit();
    }, 500);
  };

  const handleTouchEnd = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  const handleTouchMove = () => {
    if (longPressTimer.current) {
      clearTimeout(longPressTimer.current);
      longPressTimer.current = null;
    }
  };

  return (
    <div
      ref={containerRef}
      data-drag-item-id={item.id}
      data-drag-item-type="content"
      draggable={!!onDragStart}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        onDragStart?.();
      }}
      onDragEnd={onDragEnd}
      onDragOver={(e) => {
        e.preventDefault();
        onDragOver?.(e);
      }}
      onDrop={(e) => {
        e.preventDefault();
        onDrop?.();
      }}
      onContextMenu={handleContextMenu}
      onTouchStart={handleTouchStart}
      onTouchEnd={handleTouchEnd}
      onTouchMove={handleTouchMove}
      className={clsx(
        "px-3 py-2 relative",
        isDragging && "opacity-50",
        isDropTarget && dropPosition === "above" && "border-t-2 border-emerald-500",
        isDropTarget && dropPosition === "below" && "border-b-2 border-emerald-500"
      )}
    >
      <div className="flex items-center gap-2">
        {/* Checkbox */}
        <button
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            onToggleDone();
          }}
          className={clsx(
            "shrink-0 h-5 w-5 rounded border grid place-items-center text-xs",
            isDone
              ? "border-emerald-400/70 bg-emerald-300 text-neutral-900"
              : "border-neutral-700 bg-neutral-950 text-neutral-200"
          )}
          aria-label={isDone ? "Mark not done" : "Mark done"}
          title={isDone ? "Mark not done" : "Mark done"}
        >
          {isDone ? "✓" : ""}
        </button>
        <div
          className="min-w-0 flex-1 cursor-pointer"
          onClick={() => setShowDropdown((s) => !s)}
        >
          <div className={clsx(
            "truncate text-sm",
            isDone ? "text-emerald-300 line-through" : "text-neutral-200"
          )}>
            {item.title}
            {item.is_ongoing && (
              <span className="ml-2 text-xs text-neutral-500">(ongoing)</span>
            )}
          </div>
        </div>
        {/* Drag handle on right */}
        {onDragStart && (
          <DragHandle className="ml-1" onTouchDragStart={onTouchDragStart} />
        )}
      </div>
      {showDropdown && (
        <div className="mt-2">
          <MoveSelect
            value={currentValue}
            onChange={(v) => {
              setShowDropdown(false);
              // Pass the full target value - let the handler parse it
              onSchedule(v);
            }}
            moveTargets={moveTargets}
          />
        </div>
      )}
    </div>
  );
}

function FocusFloat({
  focus,
  moveTargets,
  onMove,
  onEdit,
  showDragHandle = false,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  isDragging = false,
  isDropTarget = false,
  dropPosition,
  onTouchDragStart,
}: {
  focus: Focus;
  moveTargets: MoveTarget[];
  onMove: (id: string, targetValue: string) => void;
  onEdit: (f: Focus) => void;
  showDragHandle?: boolean;
  onDragStart?: (id: string) => void;
  onDragEnd?: () => void;
  onDragOver?: React.DragEventHandler<HTMLDivElement>;
  onDrop?: () => void;
  isDragging?: boolean;
  isDropTarget?: boolean;
  dropPosition?: "above" | "below" | null;
  onTouchDragStart?: (id: string) => void;
}) {
  const [showMove, setShowMove] = useState(false);

  return (
    <RowShell
      onEdit={() => onEdit(focus)}
      draggable={showDragHandle}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", focus.id);
        onDragStart?.(focus.id);
      }}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDrop={onDrop}
      isDragging={isDragging}
      isDropTarget={isDropTarget}
      dropPosition={dropPosition}
      dragItemId={focus.id}
    >
      <div className="min-w-0 flex-1 truncate text-sm text-neutral-200 cursor-pointer" onClick={() => setShowMove((s) => !s)}>{focus.title}</div>

      {showDragHandle && (
        <DragHandle className="ml-2" onTouchDragStart={() => onTouchDragStart?.(focus.id)} />
      )}

      {showMove && (
        <div className="opacity-80">
          <MoveSelect value={locationValueFor(focus)} onChange={(v) => onMove(focus.id, v)} moveTargets={moveTargets} />
        </div>
      )}
    </RowShell>
  );
}

// --- FocusLine and FocusBand for Focus band display in day cards ---
function FocusLine({
  focus,
  moveTargets,
  onMove,
  onEdit,
  compact,
}: {
  focus: Focus;
  moveTargets: MoveTarget[];
  onMove: (id: string, targetValue: string) => void;
  onEdit: (f: Focus) => void;
  compact?: boolean;
}) {
  const [showMove, setShowMove] = useState(false);
  const timerRef = useRef<number | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);

  const clear = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startRef.current = null;
  };

  const isInteractiveTarget = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return false;
    return Boolean(target.closest("button,select,input,textarea,a,label"));
  };

  const start = (e: React.PointerEvent<HTMLDivElement>) => {
    // Long-press edit ONLY on touch. Desktop uses right-click.
    if (e.pointerType !== "touch") return;
    if (isInteractiveTarget(e.target)) return;

    clear();
    startRef.current = { x: e.clientX, y: e.clientY };

    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      startRef.current = null;
      onEdit(focus);
    }, 650);
  };

  const maybeCancelOnMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch") return;
    if (!timerRef.current) return;
    if (!startRef.current) return;

    const dx = e.clientX - startRef.current.x;
    const dy = e.clientY - startRef.current.y;
    if (dx * dx + dy * dy > 10 * 10) {
      clear();
    }
  };

  return (
    <div
      className={clsx(
        "flex items-start rounded-lg hover:bg-neutral-950/30",
        compact ? "gap-1.5 px-2 py-1.5" : "gap-2 px-3 py-2"
      )}
      onPointerDown={start}
      onPointerMove={maybeCancelOnMove}
      onPointerUp={clear}
      onPointerCancel={clear}
      onPointerLeave={clear}
      onContextMenu={(e) => {
        e.preventDefault();
        onEdit(focus);
      }}
      style={{ touchAction: "manipulation" }}
    >
      <div
        className={clsx("min-w-0 flex-1 italic text-neutral-200/90 cursor-pointer", compact ? "text-xs" : "text-sm")}
        onClick={() => setShowMove((s) => !s)}
      >
        <div className="truncate">{focus.title}</div>
      </div>
      {showMove && (
        <div className="shrink-0 opacity-85">
          <MoveSelect compact={compact} value={locationValueFor(focus)} onChange={(v) => onMove(focus.id, v)} moveTargets={moveTargets} />
        </div>
      )}
    </div>
  );
}

function FocusBand({
  items,
  moveTargets,
  onMove,
  onEdit,
  compact,
}: {
  items: Focus[];
  moveTargets: MoveTarget[];
  onMove: (id: string, targetValue: string) => void;
  onEdit: (f: Focus) => void;
  compact?: boolean;
}) {
  if (!items || items.length === 0) return null;
  return (
    <div className={clsx(compact ? "mt-2" : "mt-3", "overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950/25")}>
      <div className="divide-y divide-neutral-800/60">
        {items.map((f) => (
          <FocusLine
            key={f.id}
            focus={f}
            moveTargets={moveTargets}
            onMove={onMove}
            onEdit={onEdit}
            compact={compact}
          />
        ))}
      </div>
    </div>
  );
}
// --- PlanLine and PlanBand for italic Plan band display in day cards ---
function PlanLine({
  plan,
  moveTargets,
  onMove,
  onEdit,
  compact,
}: {
  plan: Plan;
  moveTargets: MoveTarget[];
  onMove: (id: string, targetValue: string) => void;
  onEdit: (p: Plan) => void;
  compact?: boolean;
}) {
  const [showMove, setShowMove] = useState(false);
  const timerRef = useRef<number | null>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);

  const clear = () => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    startRef.current = null;
  };

  const isInteractiveTarget = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return false;
    return Boolean(target.closest("button,select,input,textarea,a,label"));
  };

  const start = (e: React.PointerEvent<HTMLDivElement>) => {
    // Long-press edit ONLY on touch. Desktop uses right-click.
    if (e.pointerType !== "touch") return;
    if (isInteractiveTarget(e.target)) return;

    clear();
    startRef.current = { x: e.clientX, y: e.clientY };

    timerRef.current = window.setTimeout(() => {
      timerRef.current = null;
      startRef.current = null;
      onEdit(plan);
    }, 650);
  };

  const maybeCancelOnMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== "touch") return;
    if (!timerRef.current) return;
    if (!startRef.current) return;

    const dx = e.clientX - startRef.current.x;
    const dy = e.clientY - startRef.current.y;
    if (dx * dx + dy * dy > 10 * 10) {
      clear();
    }
  };

  return (
    <div
      className={clsx(
        "flex items-start rounded-lg hover:bg-neutral-950/30",
        compact ? "gap-1.5 px-2 py-1.5" : "gap-2 px-3 py-2"
      )}
      onClick={(e) => {
        if (isInteractiveTarget(e.target)) return;
        setShowMove((s) => !s);
      }}
      onPointerDown={start}
      onPointerMove={maybeCancelOnMove}
      onPointerUp={clear}
      onPointerCancel={clear}
      onPointerLeave={clear}
      onContextMenu={(e) => {
        e.preventDefault();
        onEdit(plan);
      }}
      style={{ touchAction: "manipulation" }}
    >
      <div className={clsx("min-w-0 flex-1 italic text-neutral-200/90", compact ? "text-xs" : "text-sm")}>
        <div className="truncate">
          {plan.title}
          <TimePill startsAt={plan.starts_at} endsAt={plan.ends_at} />
        </div>
      </div>

      {showMove && (
        <div className="shrink-0 opacity-85">
          <MoveSelect
            compact={compact}
            value={locationValueFor(plan)}
            onChange={(v) => onMove(plan.id, v)}
            moveTargets={moveTargets}
          />
        </div>
      )}
    </div>
  );
}

function PlanBand({
  items,
  moveTargets,
  onMove,
  onEdit,
  compact,
}: {
  items: Plan[];
  moveTargets: MoveTarget[];
  onMove: (id: string, targetValue: string) => void;
  onEdit: (p: Plan) => void;
  compact?: boolean;
}) {
  if (!items || items.length === 0) return null;

  return (
    <div className={clsx(compact ? "mt-2" : "mt-3")}>
      <div className={clsx(compact ? "space-y-0.5" : "space-y-1")}>
        {items.map((p) => (
          <PlanLine
            key={p.id}
            plan={p}
            moveTargets={moveTargets}
            onMove={onMove}
            onEdit={onEdit}
            compact={compact}
          />
        ))}
      </div>
    </div>
  );
}
function EditSheet({
  open,
  item,
  itemType,
  onClose,
  moveTargets,
  projectGoals,
  onSave,
  onDelete,
  onArchiveFocus,
}: {
  open: boolean;
  item: Task | Plan | Focus | null;
  itemType: ItemType;
  onClose: () => void;
  moveTargets: MoveTarget[];
  projectGoals: ProjectGoal[];
  onSave: (patch: {
    itemType: ItemType;
    title: string;
    notes: string | null;
    targetValue: string;
    planStartTime?: string;
    planEndTime?: string;
    planEndDate?: string;
    projectGoalId?: string;
  }) => Promise<void>;
  onDelete: () => Promise<void>;
  onArchiveFocus: () => void;
}) {
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [targetValue, setTargetValue] = useState<string>("none");
  const [planStartTime, setPlanStartTime] = useState("");
  const [planEndTime, setPlanEndTime] = useState("");
  const { saving, saveError, setSaveError, submit } = useSheetSave();
  const close = () => { if (!saving) onClose(); };
  const [planEndDate, setPlanEndDate] = useState("");
  const [localType, setLocalType] = useState<ItemType>("task");
  const [projectGoalId, setProjectGoalId] = useState("");
  // Date picker state for custom date
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [customDate, setCustomDate] = useState("");

  useEffect(() => {
    if (!open || !item) return;
    setSaveError("");
    setTitle((item as any).title ?? "");
    setNotes((itemType === "task" ? taskNoteText(item.notes) : item.notes) ?? "");
    setTargetValue(locationValueFor(item as any));
    setLocalType(itemType);
    setProjectGoalId((item as any).project_goal_id ?? "");
    if (itemType === "plan") {
      const p = item as Plan;
      setPlanStartTime(planClockTime(p.starts_at));
      setPlanEndTime(planClockTime(p.ends_at));
      setPlanEndDate(p.end_date ?? "");
    } else {
      setPlanStartTime("");
      setPlanEndTime("");
      setPlanEndDate("");
    }
    // Custom date logic
    let initialDate = "";
    if (locationValueFor(item as any).startsWith("D|")) {
      initialDate = locationValueFor(item as any).split("|")[1];
    } else {
      // Default to today
      initialDate = toISODate(plannerTodayDate());
    }
    setCustomDate(initialDate);
    setShowDatePicker(false);
  }, [open, item, itemType, setSaveError]);

  const dayTargets = moveTargets.filter((t) => t.group === "days");
  const parkingTargets = moveTargets.filter((t) => t.group === "parking");
  const isDayTarget = targetValue.startsWith("D|");
  const isCustomTarget = isDayTarget && !dayTargets.some((target) => target.value === targetValue);
  const datePickerVisible = showDatePicker || isCustomTarget;

  if (!open || !item) return null;

  return (
    <div className="fixed inset-0 z-[70]">
      <button className="absolute inset-0 bg-black/60" onClick={close} aria-label="Close" />

      <div className="absolute bottom-[calc(72px+env(safe-area-inset-bottom))] left-0 right-0 mx-auto max-w-xl px-2">
        <div className="max-h-[calc(100dvh-140px)] overflow-y-auto rounded-2xl border border-neutral-800 bg-neutral-950 p-4 shadow-2xl">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold">Edit</div>
            <button
              disabled={saving}
              onClick={() =>
                void submit(() => onSave({
                  itemType: localType,
                  title: title.trim(),
                  notes: notes.trim() ? notes.trim() : null,
                  targetValue,
                  planStartTime,
                  planEndTime,
                  planEndDate,
                  projectGoalId: projectGoalId || "",
                }))
              }
              className="rounded-lg border border-neutral-800 bg-neutral-100 px-2 py-1 text-xs font-semibold text-neutral-900 active:scale-[0.99]"
            >
              {saving ? "Saving…" : "Save"}
            </button>
          </div>

          {saveError && <p role="alert" className="mt-2 text-sm text-red-300">{saveError}</p>}
          <fieldset disabled={saving} className="mt-3 min-w-0 space-y-3">
            <div>
              <div className="mb-1 text-xs text-neutral-400">Type</div>
              <div className="flex gap-2">
                {([
                  ["task", "Task"],
                  ["plan", "Plan"],
                  ["focus", "Intention"],
                ] as const).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    onClick={() => setLocalType(k as ItemType)}
                    className={clsx(
                      "flex-1 rounded-xl border px-3 py-2 text-sm font-semibold",
                      localType === k
                        ? "border-neutral-200 bg-neutral-100 text-neutral-900"
                        : "border-neutral-800 bg-neutral-900 text-neutral-200"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1 text-xs text-neutral-400">Title</div>
              <input
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-2 text-[16px] text-neutral-100 outline-none sm:text-sm"
                autoFocus
              />
            </div>

            <div>
              <div className="mb-1 text-xs text-neutral-400">When</div>
              <select
                value={datePickerVisible ? "__custom_date__" : targetValue}
                onChange={(e) => {
                  if (e.target.value === "__custom_date__") {
                    setShowDatePicker(true);
                    setTargetValue(`D|${customDate}`);
                  } else {
                    setShowDatePicker(false);
                    setTargetValue(e.target.value);
                  }
                }}
                className="h-10 w-full rounded-xl border border-neutral-800 bg-neutral-900 px-3 text-[16px] text-neutral-100 outline-none sm:text-sm"
              >
                {dayTargets.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
                <option value="__sep" disabled>
                  ──────────
                </option>
                {parkingTargets.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
                <option value="__custom_date__">Pick a date…</option>
              </select>
              {datePickerVisible && (
                <div className="mt-2">
                  <input
                    type="date"
                    value={showDatePicker ? customDate : targetValue.slice(2)}
                    onChange={(e) => {
                      const v = e.target.value;
                      setShowDatePicker(true);
                      setCustomDate(v);
                      setTargetValue(v ? `D|${v}` : "none");
                    }}
                    className={`${nativeDateTimeSizing} rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-2 text-[16px] text-neutral-100 outline-none sm:text-sm`}
                  />
                </div>
              )}
            </div>

            <div>
              <div className="mb-1 text-xs text-neutral-400">Project/Goal (optional)</div>
              <select
                value={projectGoalId}
                onChange={(e) => setProjectGoalId(e.target.value)}
                className="h-10 w-full rounded-xl border border-neutral-800 bg-neutral-900 px-3 text-[16px] text-neutral-100 outline-none sm:text-sm"
              >
                <option value="">None</option>
                {projectGoals.map((pg) => (
                  <option key={pg.id} value={pg.id}>
                    {pg.bucket ? `${pg.bucket}: ${pg.goal}` : pg.goal}
                  </option>
                ))}
              </select>
            </div>

            {localType === "plan" && isDayTarget && (
              <PlanTimingInputs
                startDate={targetValue.split("|")[1]}
                startTime={planStartTime}
                endTime={planEndTime}
                endDate={planEndDate}
                onStartTime={setPlanStartTime}
                onEndTime={setPlanEndTime}
                onEndDate={setPlanEndDate}
              />
            )}

            <div>
              <div className="mb-1 text-xs text-neutral-400">Notes</div>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                className="min-h-[92px] w-full resize-none rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-2 text-[16px] text-neutral-100 outline-none sm:text-sm"
              />
            </div>

            <div className="flex gap-2">
              <button
                onClick={close}
                className="flex-1 rounded-xl border border-neutral-800 bg-neutral-900 px-4 py-2 text-sm font-semibold text-neutral-100 active:scale-[0.99]"
              >
                Cancel
              </button>
              {itemType === "focus" ? (
                <button
                  onClick={onArchiveFocus}
                  className="flex-1 rounded-xl border border-neutral-800 bg-neutral-900 px-4 py-2 text-sm font-semibold text-neutral-100"
                >
                  Archive
                </button>
              ) : (
                <button
                  onClick={() => {
                    if (confirm("Delete this item?")) void submit(onDelete);
                  }}
                  className="flex-1 rounded-xl border border-red-900/60 bg-red-950/30 px-4 py-2 text-sm font-semibold text-red-200"
                >
                  Delete
                </button>
              )}
            </div>
          </fieldset>
        </div>
      </div>
    </div>
  );
}

function AddSheet({
  onClose,
  onCreate,
  defaultDate,
  projectGoals,
}: {
  onClose: () => void;
  onCreate: (args: {
  titleRaw: string;
  notes: string;
  targetValue: string;
  itemType: ItemType;
  planStartTime: string;
    planEndTime: string;
  planEndDate: string;
  planDayOff: boolean;
  projectGoalId: string;
}) => Promise<void>;
  defaultDate: string;
  projectGoals: ProjectGoal[];
}) {
  const [itemType, setItemType] = useState<ItemType>("task");
  const [titleRaw, setTitleRaw] = useState("");
  const [notes, setNotes] = useState("");
  const [date, setDate] = useState(defaultDate);
  const [planStartTime, setPlanStartTime] = useState("");
  const [planEndTime, setPlanEndTime] = useState("");
  const { saving, saveError, submit } = useSheetSave();
  const close = () => { if (!saving) onClose(); };
  const [planEndDate, setPlanEndDate] = useState("");
  const [planDayOff, setPlanDayOff] = useState(false);
  const [projectGoalId, setProjectGoalId] = useState("");

  async function submitNewItem() {
    if (!titleRaw.trim()) return;
    await submit(async () => {
      await onCreate({
        titleRaw,
        notes,
        targetValue: date ? `D|${date}` : "none",
        itemType,
        planStartTime: date ? planStartTime : "",
        planEndTime: date ? planEndTime : "",
        planEndDate: date ? planEndDate : "",
        planDayOff: Boolean(date) && planDayOff,
        projectGoalId,
      });
      onClose();
    });
  }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") close();
      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
        e.preventDefault();
        void submitNewItem();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div className="fixed inset-0 z-[60]">
      <button className="absolute inset-0 bg-black/60" onClick={close} aria-label="Close" />

      <div className="absolute bottom-[calc(72px+env(safe-area-inset-bottom))] left-0 right-0 mx-auto max-w-xl px-2">
  <div className="max-h-[calc(100dvh-140px)] overflow-y-auto rounded-2xl border border-neutral-800 bg-neutral-950 p-4 shadow-2xl">
          <div className="flex items-center justify-between">
            <div className="text-sm font-semibold">Add</div>
            <button
              disabled={saving}
              onClick={() => void submitNewItem()}
              className="rounded-lg border border-neutral-800 bg-neutral-100 px-3 py-1.5 text-xs font-semibold text-neutral-900 active:scale-[0.99]"
            >
              {saving ? "Adding…" : "Add"}
            </button>
          </div>

          {saveError && <p role="alert" className="mt-2 text-sm text-red-300">{saveError}</p>}
          <fieldset disabled={saving} className="mt-3 min-w-0 space-y-3">
            <div>
              <div className="mb-1 text-xs text-neutral-400">Type</div>
              <div className="flex gap-2">
                {([
                  ["task", "Task"],
                  ["plan", "Plan"],
                  ["focus", "Intention"],
                ] as const).map(([k, label]) => (
                  <button
                    key={k}
                    onClick={() => setItemType(k)}
                    className={clsx(
                      "flex-1 rounded-xl border px-3 py-2 text-sm font-semibold",
                      itemType === k
                        ? "border-neutral-200 bg-neutral-100 text-neutral-900"
                        : "border-neutral-800 bg-neutral-900 text-neutral-200"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="mb-1 text-xs text-neutral-400">Title</div>
              <input
                value={titleRaw}
                onChange={(e) => setTitleRaw(e.target.value)}
                placeholder="Add..."
                className={`${sheetFieldClass} h-10 placeholder:text-neutral-500`}
                autoFocus
              />
            </div>

            <label className="block">
              <span className="mb-1 block text-xs text-neutral-400">When</span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className={sheetDateTimeClass}
              />
            </label>

            <label className="block">
              <span className="mb-1 block text-xs text-neutral-400">Project/Goal (optional)</span>
              <span className="relative block">
                <select
                  value={projectGoalId}
                  onChange={(e) => setProjectGoalId(e.target.value)}
                  className={`${sheetFieldClass} h-10 appearance-none truncate pr-8 scheme-dark`}
                >
                  <option value="">None</option>
                  {projectGoals.map((pg) => (
                    <option key={pg.id} value={pg.id}>
                      {pg.bucket ? `${pg.bucket}: ${pg.goal}` : pg.goal}
                    </option>
                  ))}
                </select>
                <span aria-hidden="true" className="pointer-events-none absolute right-3.5 top-1/2 size-2 -translate-y-3/4 rotate-45 border-r border-b border-neutral-400" />
              </span>
            </label>

            {itemType === "plan" && date && (
              <div className="space-y-2">
                <PlanTimingInputs
                  startDate={date}
                  startTime={planStartTime}
                  endTime={planEndTime}
                  endDate={planEndDate}
                  onStartTime={setPlanStartTime}
                  onEndTime={setPlanEndTime}
                  onEndDate={setPlanEndDate}
                />
                <label className="flex items-center justify-between rounded-xl border border-neutral-800 bg-neutral-900 px-3 py-2 text-sm text-neutral-100">
                  <span>Day off?</span>
                  <input type="checkbox" checked={planDayOff} onChange={(e) => setPlanDayOff(e.target.checked)} className="h-5 w-5 accent-neutral-100" />
                </label>
              </div>
            )}

            <div>
              <div className="mb-1 text-xs text-neutral-400">Notes</div>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional"
                className={`${sheetFieldClass} min-h-[92px] resize-none placeholder:text-neutral-500`}
              />
            </div>

            <div className="flex gap-2">
              <button
                disabled={saving}
                onClick={() => void submitNewItem()}
                className="flex-1 rounded-xl bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-900 active:scale-[0.99]"
              >
                {saving ? "Adding…" : "Add"}
              </button>
              <button
                onClick={close}
                className="rounded-xl border border-neutral-800 bg-neutral-900 px-4 py-2 text-sm font-semibold text-neutral-100 active:scale-[0.99]"
              >
                Cancel
              </button>
            </div>

            <div className="text-[11px] text-neutral-500">Tip: Cmd/Ctrl+Enter to add. Escape to close.</div>
            <div className="h-[env(safe-area-inset-bottom)]" />
          </fieldset>
        </div>
      </div>
    </div>
  );
}

export default function PlannerPage() {
  const { forecast, failed: weatherFailed, retry: retryWeather } = useForecast();
  const [weatherDay, setWeatherDay] = useState<string | null>(null);
  const weatherDates = useMemo(() => forecast?.daily.time.map((_, i) => plannerDate(forecastDay(forecast, i))) ?? [], [forecast]);
  const weatherIndex = weatherDay ? weatherDates.indexOf(weatherDay) : -1;

  function weatherButton(iso: string) {
    const i = weatherDates.indexOf(iso);
    const [icon, conditions] = forecast && i >= 0 ? condition(forecast.daily.weather_code[i]) : ["🌡️", "Weather"];
    const low = forecast?.daily.temperature_2m_min[i];
    const high = forecast?.daily.temperature_2m_max[i];
    const range = low != null && high != null ? `${Math.round(high)}/${Math.round(low)}` : "";
    const locations = [...new Set(tripsOnDate(forecast?.trips ?? [], iso).map(trip => trip.name))];
    const label = weatherFailed && !forecast ? "Retry weather forecast" :
      [locations.join(" / "), conditions, range && `High/low ${range} °F`, "View weather for " + iso].filter(Boolean).join(" · ");
    return <button type="button" className="inline-flex shrink-0 items-center gap-1 rounded px-0.5 text-base leading-6 grayscale opacity-60 transition-opacity hover:opacity-90 focus-visible:opacity-100"
      title={label} aria-label={label} aria-haspopup="dialog" disabled={!!forecast && i < 0}
      onClick={event => {
        event.stopPropagation();
        setWeatherDay(iso);
        if (weatherFailed && !forecast) retryWeather();
      }}>{icon}{range && <span className="text-xs tabular-nums">{range}</span>}</button>;
  }

  const [tasks, setTasks] = useState<Task[]>([]);
  const dividerWrites = useRef(new Set<string>());
  const dayTaskReorders = useRef(new Set<string>());
  const dividerWriteVersion = useRef(0);
  const [pendingDividers, setPendingDividers] = useState<Record<string, boolean | undefined>>({});
  const [dividerError, setDividerError] = useState("");
  const [plans, setPlans] = useState<Plan[]>([]);
  const planLoadVersion = useRef(0);
  const planWriteVersion = useRef(0);
  const [focuses, setFocuses] = useState<Focus[]>([]);
  // New content system state
  const [contentItems, setContentItems] = useState<ContentItemRow[]>([]);
  const [contentSessions, setContentSessions] = useState<ContentSessionRow[]>([]);
  const [habits, setHabits] = useState<Habit[]>([]);
  const [habitDoneIds, setHabitDoneIds] = useState<Set<string>>(new Set());
  const [gymDoneToday, setGymDoneToday] = useState(false);
  const [trichTodayCounts, setTrichTodayCounts] = useState<{ t1: number; t2: number }>({ t1: 0, t2: 0 });
  const [trichFeedback, setTrichFeedback] = useState<{ label: string; count: number; token: number } | null>(null);
  const trichCountsRef = useRef(trichTodayCounts);
  const { trackingDate: trackingToday } = useTrackingDay();
  const trichCountsDay = useRef(trackingToday);
  const trichFeedbackTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const previousDayRangeStartRef = useRef<string | null>(null);
  const [projectGoals, setProjectGoals] = useState<ProjectGoal[]>([]);
  const [dayNotes, setDayNotes] = useState<Record<string, string>>({});
  const noteWriteVersion = useRef(0);
  const [notesModalDate, setNotesModalDate] = useState<string | null>(null);
  const [scheduleViewDate, setScheduleViewDate] = useState<string | null>(null);
  const [scheduleItems, setScheduleItems] = useState<DayScheduleItem[]>([]);
  const [loading, setLoading] = useState(true);
  const router = useRouter();
  const [authReady, setAuthReady] = useState(false);

  useEffect(() => {
    trichCountsRef.current = trichTodayCounts;
  }, [trichTodayCounts]);

  useEffect(() => {
    return () => {
      if (trichFeedbackTimeoutRef.current) clearTimeout(trichFeedbackTimeoutRef.current);
    };
  }, []);
  const [authChecked, setAuthChecked] = useState(false);

  // Drag and drop state
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);
  const [draggedItemType, setDraggedItemType] = useState<"task" | "focus" | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);
  const [dropPosition, setDropPosition] = useState<"above" | "below" | null>(null);
  const [dropTargetContentType, setDropTargetContentType] = useState<"item" | "session" | null>(null);
  const [isTouchDragging, setIsTouchDragging] = useState(false);
  const touchDragContextRef = useRef<{ type: "task" | "focus" | "content" | "dayContent"; context: { date?: string; window?: string; contentTab?: string }; itemType?: "item" | "session" } | null>(null);

  // Fetch schedule items when schedule view opens
  useEffect(() => {
    if (!scheduleViewDate) {
      setScheduleItems([]);
      return;
    }
    supabase
      .from('day_schedule_items')
      .select('*')
      .eq('scheduled_date', scheduleViewDate)
      .then(({ data, error }) => {
        if (!error && data) {
          setScheduleItems(data);
        }
      });
  }, [scheduleViewDate]);

  // CRUD functions for schedule items
  async function createScheduleItem(item: { title: string; starts_at: string; ends_at: string }) {
    if (!scheduleViewDate) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const { data, error } = await supabase
      .from('day_schedule_items')
      .insert({
        user_id: user.id,
        scheduled_date: scheduleViewDate,
        title: item.title,
        starts_at: item.starts_at,
        ends_at: item.ends_at,
      })
      .select()
      .single();

    if (!error && data) {
      setScheduleItems(prev => [...prev, data]);
    }
  }

  async function updateScheduleItem(id: string, updates: Partial<DayScheduleItem>) {
    const { error } = await supabase
      .from('day_schedule_items')
      .update({ ...updates, updated_at: new Date().toISOString() })
      .eq('id', id);

    if (!error) {
      setScheduleItems(prev => prev.map(item =>
        item.id === id ? { ...item, ...updates } : item
      ));
    }
  }

  async function deleteScheduleItem(id: string) {
    const { error } = await supabase
      .from('day_schedule_items')
      .delete()
      .eq('id', id);

    if (!error) {
      setScheduleItems(prev => prev.filter(item => item.id !== id));
    }
  }

  // Touch drag handlers - reorder function reference for use in effect
  const reorderItemsRef = useRef<((type: "task" | "focus", draggedId: string, targetId: string, context: { date?: string; window?: string; contentTab?: string }, position: "above" | "below") => void) | null>(null);
  const reorderContentItemsRef = useRef<((draggedId: string, targetId: string, position: "above" | "below") => void) | null>(null);
  const reorderDayContentRef = useRef<((draggedId: string, draggedType: "item" | "session", targetId: string, targetType: "item" | "session", date: string, position: "above" | "below") => void) | null>(null);

  // Refs to hold current state values for use in touch handlers (avoids stale closure issues)
  const dragStateRef = useRef({ draggedItemId, dropTargetId, dropTargetContentType, dropPosition });
  dragStateRef.current = { draggedItemId, dropTargetId, dropTargetContentType, dropPosition };

  useEffect(() => {
    if (!isTouchDragging) return;

    const handleTouchMove = (e: TouchEvent) => {
      const touch = e.touches[0];
      if (!touch) return;

      // Find element under touch point
      const elementsAtPoint = document.elementsFromPoint(touch.clientX, touch.clientY);
      const targetRow = elementsAtPoint.find((el) => el.getAttribute("data-drag-item-id"));

      if (targetRow) {
        const targetId = targetRow.getAttribute("data-drag-item-id");
        const targetContentType = targetRow.getAttribute("data-drag-content-type") as "item" | "session" | null;
        if (targetId && targetId !== dragStateRef.current.draggedItemId) {
          setDropTargetId(targetId);
          setDropTargetContentType(targetContentType);
          const rect = targetRow.getBoundingClientRect();
          const midpoint = rect.top + rect.height / 2;
          setDropPosition(touch.clientY < midpoint ? "above" : "below");
        }
      } else {
        setDropTargetId(null);
        setDropTargetContentType(null);
        setDropPosition(null);
      }
    };

    const handleTouchEnd = () => {
      const { draggedItemId: dragId, dropTargetId: dropId, dropTargetContentType: dropContentType, dropPosition: dropPos } = dragStateRef.current;
      // Perform reorder if we have valid drop target
      if (dragId && dropId && dropPos && touchDragContextRef.current) {
        const { type, context, itemType } = touchDragContextRef.current;
        if (type === "dayContent" && reorderDayContentRef.current && itemType && dropContentType && context.date) {
          reorderDayContentRef.current(dragId, itemType, dropId, dropContentType, context.date, dropPos);
        } else if (type === "content" && reorderContentItemsRef.current) {
          reorderContentItemsRef.current(dragId, dropId, dropPos);
        } else if ((type === "task" || type === "focus") && reorderItemsRef.current) {
          reorderItemsRef.current(type, dragId, dropId, context, dropPos);
        }
      }
      // Clean up state
      setIsTouchDragging(false);
      setDraggedItemId(null);
      setDraggedItemType(null);
      setDropTargetId(null);
      setDropTargetContentType(null);
      setDropPosition(null);
      touchDragContextRef.current = null;
    };

    document.addEventListener("touchmove", handleTouchMove, { passive: true });
    document.addEventListener("touchend", handleTouchEnd);
    document.addEventListener("touchcancel", handleTouchEnd);

    return () => {
      document.removeEventListener("touchmove", handleTouchMove);
      document.removeEventListener("touchend", handleTouchEnd);
      document.removeEventListener("touchcancel", handleTouchEnd);
    };
  }, [isTouchDragging]);

  const [draftByDay, setDraftByDay] = useState<Record<string, Record<ItemType, string>>>({});
  const [draftTypeByDay, setDraftTypeByDay] = useState<Record<string, ItemType>>({});
  const [activeInlineAddKey, setActiveInlineAddKey] = useState<string | null>(null);

  const PARKING_TAB_KEY = "planner.parkingTab";
  const PARKING_OPEN_KEY = "planner.parkingOpen";

  const CONTENT_TAB_KEY = "planner.contentTab";
  const CONTENT_OPEN_KEY = "planner.contentOpen";

  const [contentTab, setContentTab] = useState<ContentTab>(() => {
    if (typeof window === "undefined") return "cook";
    const raw = window.localStorage.getItem(CONTENT_TAB_KEY);
    const allowed: ContentTab[] = ["cook", "watch", "movies", "listen", "city", "read"];
    return allowed.includes(raw as ContentTab) ? (raw as ContentTab) : "cook";
  });
const [movieItems, setMovieItems] = useState<MovieTrackerItem[]>([]);
// Lookup map for ALL movies (including watched) - used for session title display
const [movieLookup, setMovieLookup] = useState<Map<string, string>>(new Map());
const [watchingMovieId, setWatchingMovieId] = useState<string | null>(null);
const [watchingMovieSessionId, setWatchingMovieSessionId] = useState<string | null>(null);
const [watchedDate, setWatchedDate] = useState<string>("");
const [watchedNote, setWatchedNote] = useState<string>("");
const [movieDropdownId, setMovieDropdownId] = useState<string | null>(null);

  const [contentOpen, setContentOpen] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    const raw = window.localStorage.getItem(CONTENT_OPEN_KEY);
    if (raw === null) return true;
    return raw === "1";
  });

  const [contentDraft, setContentDraft] = useState("");
  const [contentDraftOngoing, setContentDraftOngoing] = useState(false);
  const [editingContentItem, setEditingContentItem] = useState<ContentItemRow | null>(null);
  const [contentDragId, setContentDragId] = useState<string | null>(null);
  const [contentDropTargetId, setContentDropTargetId] = useState<string | null>(null);
  const [contentDropPosition, setContentDropPosition] = useState<"above" | "below" | null>(null);

  // Content items by tab (from new content_items table)
  // Shows: unscheduled one-offs OR all active ongoing items
  const contentItemsByCategory = useMemo(() => {
    const out: Record<ContentTab, ContentItemRow[]> = {
      cook: [],
      watch: [],
      listen: [],
      read: [],
      movies: [], // not used - movies come from movie_tracker
      city: [],
    };

    for (const item of contentItems) {
      if (item.status !== "active") continue;
      const cat = item.category as ContentTab;
      if (!cat || cat === "movies") continue;

      // One-off: only show if not scheduled (no scheduled_for AND no window_kind)
      // Ongoing: always show in tab
      const isScheduled = item.scheduled_for || item.window_kind;
      if (!item.is_ongoing && isScheduled) continue;

      if (out[cat]) out[cat].push(item);
    }

    // Sort by sort_order
    (["cook", "watch", "listen", "read", "city"] as ContentTab[]).forEach((k) => {
      out[k].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    });

    return out;
  }, [contentItems]);

  // Legacy: keep contentFocusesByTab for backwards compat during transition
  const contentFocusesByTab = useMemo(() => {
  const out: Record<ContentTab, Focus[]> = {
    cook: [],
    watch: [],
    listen: [],
    read: [],
    movies: [],
    city: [],
  };

  for (const f of focuses) {
    const cat = (f as any).content_category as ContentTab | null | undefined;

    if (!cat) continue;
    if (cat === "movies") continue; // movies comes from movie_tracker
    if (f.scheduled_for) continue;  // only items not placed on a day
    if (f.window_kind || f.window_start) continue; // only truly unplaced
    if (out[cat]) out[cat].push(f);
  }

  // Sort by sort_order for drag-and-drop reordering
  (["cook", "watch", "listen", "read", "city"] as ContentTab[]).forEach((k) => {
    out[k].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  });

  return out;
}, [focuses]);


  function handleContentTabClick(next: ContentTab) {
    // Tap the active tab => toggle open/closed
    // Tap a different tab => switch tab and force open
    if (next === contentTab) {
      setContentOpen((o) => !o);
      return;
    }
    setContentTab(next);
    setContentOpen(true);
  }

  const [drawerWindow, setDrawerWindow] = useState<DrawerWindow>(() => {
    if (typeof window === "undefined") return "thisWeek";
    const raw = window.localStorage.getItem(PARKING_TAB_KEY);
    const allowed: DrawerWindow[] = ["thisWeek", "thisWeekend", "nextWeek", "nextWeekend", "open"];
    return allowed.includes(raw as DrawerWindow) ? (raw as DrawerWindow) : "thisWeek";
  });

  const [parkingOpen, setParkingOpen] = useState<boolean>(() => {
    if (typeof window === "undefined") return true;
    const raw = window.localStorage.getItem(PARKING_OPEN_KEY);
    if (raw === null) return true;
    return raw === "1"; // stored as "1" or "0"
  });
  const [drawerDraft, setDrawerDraft] = useState("");
  const [drawerType, setDrawerType] = useState<ItemType>("task");

  const [openDayIso, setOpenDayIso] = useState<string | null>(null);
  const [addDefaultDate, setAddDefaultDate] = useState<string | null>(null);
  const [editOpen, setEditOpen] = useState(false);
  const [editType, setEditType] = useState<ItemType>("task");
  const [editItem, setEditItem] = useState<Task | Plan | Focus | null>(null);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(PARKING_TAB_KEY, drawerWindow);
  }, [drawerWindow]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(PARKING_OPEN_KEY, parkingOpen ? "1" : "0");
  }, [parkingOpen]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(CONTENT_TAB_KEY, contentTab);
  }, [contentTab]);

  useEffect(() => {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(CONTENT_OPEN_KEY, contentOpen ? "1" : "0");
  }, [contentOpen]);

  // Responsive flag for md (768px+) and up
  const [isMdUp, setIsMdUp] = useState(false);

  useEffect(() => {
    const mql = window.matchMedia("(min-width: 768px)");
    const apply = () => setIsMdUp(mql.matches);
    apply();
    if ("addEventListener" in mql) {
      mql.addEventListener("change", apply);
      return () => mql.removeEventListener("change", apply);
    }
    // Safari fallback
    // @ts-ignore
    mql.addListener(apply);
    // @ts-ignore
    return () => mql.removeListener(apply);
  }, []);

  const [today, setToday] = useState(() => plannerTodayDate());

  useEffect(() => {
    let timer: number | null = null;

    const refreshPlannerToday = () => {
      setToday((current) => {
        const next = plannerTodayDate();
        return toISODate(current) === toISODate(next) ? current : next;
      });
    };

    const scheduleNextBoundary = () => {
      const delay = Math.max(1000, nextPlannerDayBoundary().getTime() - Date.now() + 250);
      timer = window.setTimeout(() => {
        refreshPlannerToday();
        scheduleNextBoundary();
      }, delay);
    };

    scheduleNextBoundary();
    window.addEventListener("focus", refreshPlannerToday);
    document.addEventListener("visibilitychange", refreshPlannerToday);

    return () => {
      if (timer !== null) window.clearTimeout(timer);
      window.removeEventListener("focus", refreshPlannerToday);
      document.removeEventListener("visibilitychange", refreshPlannerToday);
    };
  }, []);

  const days = useMemo(() => {
    return Array.from({ length: 7 }).map((_, i) => {
      const d = new Date(today);
      d.setDate(today.getDate() + i);
      return d;
    });
  }, [today]);

  const windows = useMemo(() => computePlanningWindows(days[0]), [days]);

  const moveTargets = useMemo<MoveTarget[]>(() => {
    const dayTargets: MoveTarget[] = days.map((d, idx) => ({
      label: fmtDayLabel(d, idx),
      value: `D|${toISODate(d)}`,
      group: "days",
    }));

    const parkingTargets: MoveTarget[] = [
      { label: "This Week", value: `P|workweek|${windows.thisWeekStart}`, group: "parking" },
      { label: "This Weekend", value: `P|weekend|${windows.thisWeekendStart}`, group: "parking" },
      { label: "Next Week", value: `P|workweek|${windows.nextWeekStart}`, group: "parking" },
      { label: "Next Weekend", value: `P|weekend|${windows.nextWeekendStart}`, group: "parking" },
      { label: "Open", value: "none", group: "parking" },
      
    ];

    
    return [...dayTargets, ...parkingTargets];
  }, [days, windows]);

function getWindowValue(which: DrawerWindow) {
  if (which === "open") return "none";
    if (which === "thisWeek") return `P|workweek|${windows.thisWeekStart}`;
    if (which === "thisWeekend") return `P|weekend|${windows.thisWeekendStart}`;
    if (which === "nextWeek") return `P|workweek|${windows.nextWeekStart}`;
    return `P|weekend|${windows.nextWeekendStart}`;
  }


  async function fetchAll() {
    const planLoad = ++planLoadVersion.current;
    const planWritesAtStart = planWriteVersion.current;
    const noteWritesAtStart = noteWriteVersion.current;
    const dividerWritesAtStart = dividerWriteVersion.current;
    setLoading(true);

    // Auth guard: if session is missing, bounce to /login and stop.
    const {
      data: { session },
      error: sessionErr,
    } = await supabase.auth.getSession();

    if (sessionErr) {
      console.warn("auth getSession (fetchAll)", sessionErr);
    }

    
    if (!session) {
      setAuthReady(false);
      setAuthChecked(true);
      setLoading(false);
      router.replace("/login");
      return;
    }

    const todayIso = toISODate(days[0]);
    const trichTodayIso = localTrackingTime().trackingDate;
    const start = toISODate(days[0]);

    // We normally show 7 days (today + next 6). But we ALSO want future-dated items that fall into
    // This Week / This Weekend / Next Week / Next Weekend to appear in the Parking Lot tabs.
    // So we extend the fetch horizon to at least the end of next weekend.
    const thisWeekEnd = toISODate(addDays(fromISODate(windows.thisWeekStart), 4));
    const nextWeekEnd = toISODate(addDays(fromISODate(windows.nextWeekStart), 4));
    const thisWeekendEnd = toISODate(addDays(fromISODate(windows.thisWeekendStart), 1));
    const nextWeekendEnd = toISODate(addDays(fromISODate(windows.nextWeekendStart), 1));

    const endCandidates = [
      days[6],
      fromISODate(thisWeekEnd),
      fromISODate(nextWeekEnd),
      fromISODate(thisWeekendEnd),
      fromISODate(nextWeekendEnd),
    ];
    const maxEnd = endCandidates.reduce((a, b) => (a.getTime() > b.getTime() ? a : b));
    const end = toISODate(maxEnd);

    const parkingOr = [
      `and(window_kind.eq.workweek,window_start.eq.${windows.thisWeekStart})`,
      `and(window_kind.eq.weekend,window_start.eq.${windows.thisWeekendStart})`,
      `and(window_kind.eq.workweek,window_start.eq.${windows.nextWeekStart})`,
      `and(window_kind.eq.weekend,window_start.eq.${windows.nextWeekendStart})`,
    ].join(",");

    // For tasks: also fetch items from past windows so they roll over
    const taskParkingOr = [
      parkingOr,
      `and(window_kind.eq.workweek,window_start.lt.${windows.thisWeekStart})`,
      `and(window_kind.eq.weekend,window_start.lt.${windows.thisWeekendStart})`,
    ].join(",");

    const [
      tasksScheduledRes,
      tasksOverdueRes,
      tasksParkingRes,
      plansScheduledRes,
      plansParkingRes,
      focusesScheduledRes,
      focusesParkingRes,
      habitsRes,
      habitLogsTodayRes,
      workoutSessionsTodayRes,
      trichEventsTodayRes,
      movieTrackerRes,
      movieLookupRes,
      projectGoalsRes,
      dayNotesRes,
      contentItemsRes,
      contentSessionsRes,
    ] = await Promise.all([
      supabase
        .from("tasks")
        .select("id,title,notes,status,scheduled_for,window_kind,window_start,project_goal_id,created_at,sort_order")
        .in("status", ["open", "done"])
        .not("scheduled_for", "is", null)
        .gte("scheduled_for", start)
        .lte("scheduled_for", end)
        .order("scheduled_for", { ascending: true })
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),

      supabase
        .from("tasks")
        .select("id,title,notes,status,scheduled_for,window_kind,window_start,project_goal_id,created_at,sort_order")
        .eq("status", "open")
        .not("scheduled_for", "is", null)
        .lt("scheduled_for", start)
        .order("scheduled_for", { ascending: true })
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),

      supabase
        .from("tasks")
        .select("id,title,notes,status,scheduled_for,window_kind,window_start,project_goal_id,created_at,sort_order")
        .eq("status", "open")
        .is("scheduled_for", null)
        .or(`${taskParkingOr},and(window_kind.is.null,window_start.is.null)`)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),

      supabase
        .from("plans")
        .select("id,title,notes,starts_at,ends_at,end_date,day_off,status,scheduled_for,window_kind,window_start,project_goal_id,created_at")
        .eq("status", "open")
        .not("scheduled_for", "is", null)
         .or(`and(scheduled_for.gte.${start},scheduled_for.lte.${end}),and(scheduled_for.lt.${start},end_date.gte.${start})`)
        .order("scheduled_for", { ascending: true })
        .order("starts_at", { ascending: true, nullsFirst: true })
        .order("created_at", { ascending: true }),

      supabase
        .from("plans")
        .select("id,title,notes,starts_at,ends_at,end_date,day_off,status,scheduled_for,window_kind,window_start,project_goal_id,created_at")
        .eq("status", "open")
        .is("scheduled_for", null)
        .or(`${parkingOr},and(window_kind.is.null,window_start.is.null)`)
        .order("created_at", { ascending: true }),

      supabase
        .from("focuses")
        .select("id,title,notes,status,scheduled_for,window_kind,window_start,content_category,project_goal_id,created_at,sort_order")
        .eq("status", "active")
        .not("scheduled_for", "is", null)
        .gte("scheduled_for", start)
        .lte("scheduled_for", end)
        .order("scheduled_for", { ascending: true })
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),

      supabase
        .from("focuses")
        .select("id,title,notes,status,scheduled_for,window_kind,window_start,content_category,project_goal_id,created_at,sort_order")
        .eq("status", "active")
        .is("scheduled_for", null)
        .or(`${parkingOr},and(window_kind.is.null,window_start.is.null)`)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),

      supabase
        .from("habits")
        .select("id,name,short_label,is_active,created_at")
        .eq("is_active", true)
        .order("created_at", { ascending: true }),

      supabase
        .from("habit_logs")
        .select("habit_id,done_on")
        .eq("done_on", todayIso),
      supabase
        .from("workout_sessions")
        .select("id")
        .eq("performed_on", todayIso)
        .limit(1),
      supabase
        .from("trich_events")
        .select("trich")
        .eq("occurred_on", trichTodayIso),
        supabase
  .from("movie_tracker")
  .select("id,title,priority,note")
  .not("priority", "is", null)
  .neq("priority", 99)
  .order("priority", { ascending: true })
  .order("title", { ascending: true }),
      // Fetch ALL movies for lookup (including watched) - used for session title display
      supabase
        .from("movie_tracker")
        .select("id,title"),
      supabase
        .from("projects_goals")
        .select("id,goal,bucket,archived,created_at")
        .eq("archived", false)
        .order("sort_order", { ascending: true })
        .order("goal", { ascending: true }),
      supabase
        .from("day_notes")
        .select("note_date,notes")
        .gte("note_date", start)
        .lte("note_date", end),
      // New content system queries: active items + done items scheduled in visible range
      supabase
        .from("content_items")
        .select("id,user_id,title,notes,category,is_ongoing,status,scheduled_for,window_kind,window_start,sort_order,day_sort_order,created_at,completed_at")
        .or(`status.eq.active,and(status.eq.done,scheduled_for.gte.${start},scheduled_for.lte.${end})`)
        .order("sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
      // Sessions: scheduled to specific days OR in parking lots (combined into one query)
      supabase
        .from("content_sessions")
        .select("id,user_id,content_item_id,movie_tracker_id,scheduled_for,window_kind,window_start,status,day_sort_order,created_at,completed_at")
        .or(`and(scheduled_for.gte.${start},scheduled_for.lte.${end}),window_kind.not.is.null`)
        .order("day_sort_order", { ascending: true })
        .order("created_at", { ascending: true }),
    ]);

    if (tasksScheduledRes.error) console.warn("tasksScheduledRes", tasksScheduledRes.error);
    if (tasksOverdueRes.error) console.warn("tasksOverdueRes", tasksOverdueRes.error);
    if (tasksParkingRes.error) console.warn("tasksParkingRes", tasksParkingRes.error);
    if (plansScheduledRes.error) console.warn("plansScheduledRes", plansScheduledRes.error);
    if (plansParkingRes.error) console.warn("plansParkingRes", plansParkingRes.error);
    if (focusesScheduledRes.error) console.warn("focusesScheduledRes", focusesScheduledRes.error);
    if (focusesParkingRes.error) console.warn("focusesParkingRes", focusesParkingRes.error);
    if (habitsRes.error) console.warn("habitsRes", habitsRes.error);
    if (habitLogsTodayRes.error) console.warn("habitLogsTodayRes", habitLogsTodayRes.error);
    if (workoutSessionsTodayRes.error) console.warn("workoutSessionsTodayRes", workoutSessionsTodayRes.error);
    if (trichEventsTodayRes.error) console.warn("trichEventsTodayRes", trichEventsTodayRes.error);
    if (movieTrackerRes.error) console.warn("movieTrackerRes", movieTrackerRes.error);
    if (movieLookupRes.error) console.warn("movieLookupRes", movieLookupRes.error);
    if (projectGoalsRes.error) console.warn("projectGoalsRes", projectGoalsRes.error);
    if (dayNotesRes.error) console.warn("dayNotesRes", dayNotesRes.error);
    if (contentItemsRes.error) console.warn("contentItemsRes", contentItemsRes.error);
    if (contentSessionsRes.error) console.warn("contentSessionsRes", contentSessionsRes.error);
    if (dividerWritesAtStart === dividerWriteVersion.current && dayTaskReorders.current.size === 0) {
      setTasks([
        ...((tasksOverdueRes.data ?? []) as Task[]),
        ...((tasksScheduledRes.data ?? []) as Task[]),
        ...((tasksParkingRes.data ?? []) as Task[]),
      ]);
    }

    if (planLoad === planLoadVersion.current && planWritesAtStart === planWriteVersion.current
      && !plansScheduledRes.error && !plansParkingRes.error) {
      setPlans([
        ...((plansScheduledRes.data ?? []) as Plan[]),
        ...((plansParkingRes.data ?? []) as Plan[]),
      ]);
    }

    setFocuses([
      ...((focusesScheduledRes.data ?? []) as Focus[]),
      ...((focusesParkingRes.data ?? []) as Focus[]),
    ]);

    setProjectGoals((projectGoalsRes.data ?? []) as ProjectGoal[]);

    if (!dayNotesRes.error && noteWritesAtStart === noteWriteVersion.current) {
      const notesMap: Record<string, string> = {};
      for (const row of (dayNotesRes.data ?? []) as DayNote[]) {
        if (row.notes) notesMap[row.note_date] = row.notes;
      }
      setDayNotes(notesMap);
    }

    // Set new content system state
    setContentItems((contentItemsRes.data ?? []) as ContentItemRow[]);
    setContentSessions((contentSessionsRes.data ?? []) as ContentSessionRow[]);

    let habitsData = (habitsRes.data ?? []) as any[];
    if (habitsRes.error) {
      // Fallback: try a minimal select in case the schema is missing newer columns (e.g., short_label)
      const alt = await supabase
        .from("habits")
        .select("id,name,short_label,is_active,created_at")
        .eq("is_active", true)
        .order("created_at", { ascending: true });
      if (!alt.error) habitsData = (alt.data ?? []) as any[];
      else console.warn("habitsRes fallback", alt.error);
    }

    // If short_label was not returned (or is null), try to hydrate it with a lightweight follow-up query.
    // This prevents the Today chips from falling back to the first 3 letters of the name.
    const needsShortLabel = habitsData.some((h) => !(h?.short_label && String(h.short_label).trim()));
    if (needsShortLabel) {
      const labelsRes = await supabase
        .from("habits")
        .select("id,short_label")
        .eq("is_active", true);

      if (!labelsRes.error && labelsRes.data) {
        const labelById = new Map<string, string | null>(
          (labelsRes.data as any[]).map((r) => [String(r.id), (r.short_label ?? null) as string | null])
        );

        habitsData = habitsData.map((h) => {
          const current = h?.short_label && String(h.short_label).trim() ? String(h.short_label) : null;
          const hydrated = labelById.get(String(h.id)) ?? null;
          return { ...h, short_label: current ?? hydrated };
        });
      } else if (labelsRes.error) {
        console.warn("habits short_label hydration", labelsRes.error);
      }
    }

    setHabits(habitsData as Habit[]);

    const doneRows = (habitLogsTodayRes.error ? [] : (habitLogsTodayRes.data ?? [])) as HabitLog[];
    const doneSet = new Set<string>(doneRows.map((r) => r.habit_id));
    setHabitDoneIds(doneSet);
    const gymDone = !workoutSessionsTodayRes.error && ((workoutSessionsTodayRes.data ?? []) as any[]).length > 0;
    setGymDoneToday(gymDone);
    trichCountsDay.current = trichTodayIso;
    if (trichEventsTodayRes.error) {
      setTrichTodayCounts({ t1: 0, t2: 0 });
    } else {
      const counts = { t1: 0, t2: 0 };
      for (const row of (trichEventsTodayRes.data ?? []) as Array<{ trich: number | string | null }>) {
        const trich = Number(row.trich);
        if (trich === 1) counts.t1 += 1;
        if (trich === 2) counts.t2 += 1;
      }
      setTrichTodayCounts(counts);
    }
    const movies = (movieTrackerRes.error ? [] : (movieTrackerRes.data ?? [])) as any[];
setMovieItems(
  movies.map((m) => ({
    id: String(m.id),
    title: String(m.title ?? ""),
    priority: (m.priority ?? null) as number | null,
  }))
);

    // Build movie lookup map from ALL movies (including watched)
    const allMovies = (movieLookupRes.error ? [] : (movieLookupRes.data ?? [])) as any[];
    const lookupMap = new Map<string, string>();
    for (const m of allMovies) {
      lookupMap.set(String(m.id), String(m.title ?? ""));
    }
    setMovieLookup(lookupMap);

    setLoading(false);
  }

  // Cleanup overdue one-off content items on app load
  // Clears scheduled_for for one-offs that have past dates (returns them to their tab)
  async function cleanupOverdueOneOffs() {
    const todayIso = toISODate(days[0]);

    // Find one-off content items with scheduled_for < today and status = 'active'
    const { data: overdueItems, error: fetchErr } = await supabase
      .from("content_items")
      .select("id")
      .eq("status", "active")
      .eq("is_ongoing", false)
      .not("scheduled_for", "is", null)
      .lt("scheduled_for", todayIso);

    if (fetchErr) {
      console.warn("cleanupOverdueOneOffs fetch", fetchErr);
      return;
    }

    if (!overdueItems || overdueItems.length === 0) return;

    const ids = overdueItems.map((item) => item.id);

    // Clear scheduled_for for these items (returns them to content tab)
    const { error: updateErr } = await supabase
      .from("content_items")
      .update({ scheduled_for: null })
      .in("id", ids);

    if (updateErr) {
      console.warn("cleanupOverdueOneOffs update", updateErr);
      return;
    }

    // Update local state
    setContentItems((prev) =>
      prev.map((item) =>
        ids.includes(item.id) ? { ...item, scheduled_for: null } : item
      )
    );
  }

  async function toggleHabitDone(habitId: string) {
    const todayIso = toISODate(days[0]);
    const isDone = habitDoneIds.has(habitId);

    // Optimistic update
    setHabitDoneIds((prev) => {
      const next = new Set(prev);
      if (isDone) next.delete(habitId);
      else next.add(habitId);
      return next;
    });

    if (isDone) {
      const { error } = await supabase
        .from("habit_logs")
        .delete()
        .eq("habit_id", habitId)
        .eq("done_on", todayIso);
      if (error) {
        console.warn("habit toggle", error);
        // revert
        setHabitDoneIds((prev) => {
          const next = new Set(prev);
          next.add(habitId);
          return next;
        });
      }
      return;
    }

    const { error } = await supabase
      .from("habit_logs")
      .insert({ habit_id: habitId, done_on: todayIso });
    if (error) {
      // If unique constraint hit (already logged), keep UI green.
      // Otherwise revert.
      const code = (error as any)?.code;
      if (code !== "23505") {
        console.warn("habit toggle", error);
        setHabitDoneIds((prev) => {
          const next = new Set(prev);
          next.delete(habitId);
          return next;
        });
      }
    }
  }

  function showTrichFeedback(label: string, count: number) {
    if (trichFeedbackTimeoutRef.current) clearTimeout(trichFeedbackTimeoutRef.current);
    setTrichFeedback({ label, count, token: Date.now() });
    trichFeedbackTimeoutRef.current = setTimeout(() => {
      setTrichFeedback(null);
      trichFeedbackTimeoutRef.current = null;
    }, 1400);
  }

  async function logTrichPull(n: 1 | 2) {
    const fields = trichLogFields();
    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser();

    if (userError || !user) {
      if (userError) console.warn("trich planner log auth", userError);
      return;
    }

    const label = n === 1 ? "T1" : "T2";
    const previousCounts = trichCountsDay.current === fields.occurred_on ? trichCountsRef.current : { t1: 0, t2: 0 };
    trichCountsDay.current = fields.occurred_on;
    const nextCounts = {
      t1: n === 1 ? previousCounts.t1 + 1 : previousCounts.t1,
      t2: n === 2 ? previousCounts.t2 + 1 : previousCounts.t2,
    };

    trichCountsRef.current = nextCounts;
    setTrichTodayCounts(nextCounts);
    showTrichFeedback(label, n === 1 ? nextCounts.t1 : nextCounts.t2);

    const { error } = await supabase.from("trich_events").insert({
      user_id: user.id,
      trich: n,
      ...fields,
    });

    if (error) {
      console.warn("trich planner log", error);
      trichCountsRef.current = previousCounts;
      setTrichTodayCounts(previousCounts);
    }
  }

  // Movie tracker functions
  function sortMoviesByPriority(list: MovieTrackerItem[]): MovieTrackerItem[] {
    return [...list].sort((a, b) => {
      const ap = a.priority ?? 999999;
      const bp = b.priority ?? 999999;
      if (ap !== bp) return ap - bp;
      return (a.title ?? "").localeCompare(b.title ?? "");
    });
  }

  const maxNon99MoviePriority = useMemo(() => {
    let max = -1;
    for (const m of movieItems) {
      if (m.priority === null || m.priority === 99) continue;
      if (m.priority > max) max = m.priority;
    }
    return max;
  }, [movieItems]);

  async function moveMoviePriority(id: string, direction: "up" | "down") {
    const me = movieItems.find((m) => m.id === id);
    if (!me) return;

    const p = me.priority;
    if (p === null) return;

    // bounds: priority 1 is the highest
    if (p === 1 && direction === "up") return;

    const target = direction === "up" ? p - 1 : p + 1;

    const sameCount = movieItems.filter((m) => m.priority === p).length;

    // if this movie is the *only* one at the current highest non-99 priority,
    // a single DOWN click should demote it directly to On Deck (99).
    if (direction === "down" && p === maxNon99MoviePriority && sameCount === 1) {
      const newP = 99;

      // optimistic UI update
      setMovieItems((prev) =>
        sortMoviesByPriority(prev.map((m) => (m.id === id ? { ...m, priority: newP } : m)))
      );

      const { error } = await supabase
        .from("movie_tracker")
        .update({ priority: newP })
        .eq("id", id);

      if (error) {
        alert(`Move failed: ${error.message}`);
        await fetchAll();
      }
      return;
    }

    const targetCount = movieItems.filter((m) => m.priority === target).length;

    // Only swap if BOTH sides are singletons
    const shouldSwap = sameCount === 1 && targetCount === 1;

    if (!shouldSwap) {
      // optimistic UI update
      setMovieItems((prev) =>
        sortMoviesByPriority(prev.map((m) => (m.id === id ? { ...m, priority: target } : m)))
      );

      const { error } = await supabase
        .from("movie_tracker")
        .update({ priority: target })
        .eq("id", id);

      if (error) {
        alert(`Move failed: ${error.message}`);
        await fetchAll();
      }
      return;
    }

    // Swap with the single movie at the target priority
    const targetMovieId = movieItems.find((m) => m.priority === target)?.id;
    if (!targetMovieId) {
      await fetchAll();
      return;
    }

    // optimistic UI update
    setMovieItems((prev) =>
      sortMoviesByPriority(
        prev.map((m) => {
          if (m.id === id) return { ...m, priority: target };
          if (m.id === targetMovieId) return { ...m, priority: p };
          return m;
        })
      )
    );

    try {
      const { error: e1 } = await supabase
        .from("movie_tracker")
        .update({ priority: p })
        .eq("id", targetMovieId);
      if (e1) throw e1;

      const { error: e2 } = await supabase
        .from("movie_tracker")
        .update({ priority: target })
        .eq("id", id);
      if (e2) throw e2;
    } catch (e: any) {
      alert(`Move failed: ${e?.message ?? "Unknown error"}`);
      await fetchAll();
    }
  }

  function openWatchedModal(id: string, sessionId: string | null = null, defaultDate?: string | null) {
    setWatchingMovieId(id);
    setWatchingMovieSessionId(sessionId);
    setWatchedDate(defaultDate ?? toISODate(new Date()));
    setWatchedNote("");
  }

  function closeWatchedModal() {
    setWatchingMovieId(null);
    setWatchingMovieSessionId(null);
    setWatchedNote("");
  }

  async function confirmMarkWatched() {
    if (!watchingMovieId) return;

    let movie: MovieTrackerItem | null = movieItems.find((m) => m.id === watchingMovieId) ?? null;
    if (!movie) {
      const { data, error } = await supabase
        .from("movie_tracker")
        .select("id,title,priority,note")
        .eq("id", watchingMovieId)
        .single();

      if (error) {
        alert(`Could not load movie: ${error.message}`);
        return;
      }

      movie = data as MovieTrackerItem;
    }

    if (!movie) {
      closeWatchedModal();
      return;
    }

    const watchedPriority = movie.priority;
    const extra = watchedNote.trim();
    const mergedNote =
      extra === "" ? movie.note ?? null : movie.note ? `${movie.note}\n${extra}` : extra;

    const payload: any = {
      status: "watched",
      date_watched: watchedDate,
      note: mergedNote,
      priority: null,
    };

    const { error } = await supabase
      .from("movie_tracker")
      .update(payload)
      .eq("id", movie.id);

    if (error) {
      alert(`Mark watched failed: ${error.message}`);
      return;
    }

    const sessionToComplete = watchingMovieSessionId
      ? contentSessions.find((s) => s.id === watchingMovieSessionId)
      : null;

    if (sessionToComplete && sessionToComplete.status !== "done") {
      const completed_at = new Date().toISOString();
      let newDaySortOrder = sessionToComplete.day_sort_order;

      if (sessionToComplete.scheduled_for) {
        const dayContent = unifiedContentByDay[sessionToComplete.scheduled_for] ?? [];
        const others = dayContent.filter((e) => !(e.kind === "session" && e.session.id === sessionToComplete.id));
        const openOthers = others.filter((e) => e.kind === "item" ? e.item.status !== "done" : e.session.status !== "done");
        if (openOthers.length > 0) {
          const minOpenOrder = Math.min(...openOthers.map((e) => e.kind === "item" ? (e.item.day_sort_order ?? 0) : (e.session.day_sort_order ?? 0)));
          newDaySortOrder = minOpenOrder - 1;
        } else {
          const doneOthers = others.filter((e) => e.kind === "item" ? e.item.status === "done" : e.session.status === "done");
          newDaySortOrder = doneOthers.length > 0 ? Math.max(...doneOthers.map((e) => e.kind === "item" ? (e.item.day_sort_order ?? 0) : (e.session.day_sort_order ?? 0))) + 1 : 0;
        }
      }

      const { error: sessionError } = await supabase
        .from("content_sessions")
        .update({ status: "done", completed_at, day_sort_order: newDaySortOrder })
        .eq("id", sessionToComplete.id);

      if (sessionError) {
        alert(`Movie marked watched, but planner session update failed: ${sessionError.message}`);
      } else {
        setContentSessions((p) =>
          p.map((s) => (s.id === sessionToComplete.id ? { ...s, status: "done", completed_at, day_sort_order: newDaySortOrder } : s))
        );
      }
    }

    closeWatchedModal();

    // Rebalance priorities
    if (watchedPriority !== null && watchedPriority !== 99) {
      try {
        const { data: affected, error: selErr } = await supabase
          .from("movie_tracker")
          .select("id,priority")
          .eq("status", "to_watch")
          .not("priority", "is", null)
          .neq("priority", 99)
          .gt("priority", watchedPriority);

        if (selErr) throw selErr;

        const updates = (affected ?? []).map((r: any) => {
          const nextP = Math.max(0, (r.priority as number) - 1);
          return supabase.from("movie_tracker").update({ priority: nextP }).eq("id", r.id);
        });

        if (updates.length > 0) {
          const results = await Promise.all(updates);
          const firstErr = results.find((res: any) => res?.error)?.error;
          if (firstErr) throw firstErr;
        }
      } catch (e: any) {
        alert(`Priority rebalance failed: ${e?.message ?? "Unknown error"}`);
      }
    }

    await fetchAll();
  }

  async function scheduleMovieAsIntention(movieId: string, targetValue: string) {
    const movie = movieItems.find((m) => m.id === movieId);
    if (!movie) return;

    // Don't process if "Open" (none) is selected
    if (targetValue === "none") {
      setMovieDropdownId(null);
      return;
    }

    setMovieDropdownId(null);

    // Parse the target value to get the scheduled_for date
    let scheduledFor: string | null = null;

    if (targetValue.startsWith("D|")) {
      // Day target: D|YYYY-MM-DD
      scheduledFor = targetValue.slice(2);
    } else if (targetValue.startsWith("P|week|") || targetValue.startsWith("P|weekend|")) {
      // Parking lot target - use the window start date
      const windowStart = targetValue.split("|")[2];
      scheduledFor = windowStart;
    }

    if (!scheduledFor) {
      alert("Invalid target selected");
      return;
    }

    // Create a focus (intention) with content_category = "movies"
    const payload: any = {
      title: movie.title,
      scheduled_for: scheduledFor,
      content_category: "movies",
      status: "active",
    };

    const { error } = await supabase.from("focuses").insert(payload);

    if (error) {
      alert(`Failed to schedule movie: ${error.message}`);
      return;
    }

    await fetchAll();
  }

  useEffect(() => {
    let unsub: { data: { subscription: { unsubscribe: () => void } } } | null = null;

    const init = async () => {
      const {
        data: { session },
        error,
      } = await supabase.auth.getSession();

      if (error) {
        console.warn("auth getSession", error);
      }
      setAuthChecked(true);

      if (!session) {
        setAuthReady(false);
        setLoading(false);
        router.replace("/login");
        return;
      }

      setAuthReady(true);
      setOpenDayIso(toISODate(days[0]));
      setAuthChecked(true);
      await fetchAll();
      // After initial fetch, cleanup any overdue one-off content items
      cleanupOverdueOneOffs();

      unsub = supabase.auth.onAuthStateChange((_event, nextSession) => {
        if (!nextSession) {
          setAuthReady(false);
          setAuthChecked(true);
          setLoading(false);
          router.replace("/login");
        }
      });
    };

    init();

    return () => {
      try {
        unsub?.data?.subscription?.unsubscribe?.();
      } catch {
        // no-op
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!authReady) return;

    if (trichCountsDay.current !== trackingToday) void fetchAll();
    const refetchIfVisible = () => {
      if (document.visibilityState === "visible") {
        fetchAll();
      }
    };

    window.addEventListener("focus", refetchIfVisible);
    document.addEventListener("visibilitychange", refetchIfVisible);

    return () => {
      window.removeEventListener("focus", refetchIfVisible);
      document.removeEventListener("visibilitychange", refetchIfVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, trackingToday]);

  const dayRangeStart = useMemo(() => toISODate(days[0]), [days]);

  useEffect(() => {
    if (!authReady) return;

    if (previousDayRangeStartRef.current === null) {
      previousDayRangeStartRef.current = dayRangeStart;
      return;
    }

    if (previousDayRangeStartRef.current === dayRangeStart) return;

    previousDayRangeStartRef.current = dayRangeStart;
    setOpenDayIso(dayRangeStart);
    fetchAll().then(() => cleanupOverdueOneOffs());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, dayRangeStart]);

  const overdueTasks = useMemo(() => {
    return tasks.filter((t) => t.status === "open" && t.scheduled_for && t.scheduled_for < dayRangeStart);
  }, [tasks, dayRangeStart]);

  const tasksByDay = useMemo(() => {
    const map: Record<string, Task[]> = {};
    for (const d of days) map[toISODate(d)] = [];
    for (const t of tasks) {
      if (!t.scheduled_for) continue;
      if (t.scheduled_for < dayRangeStart) continue;
      if (map[t.scheduled_for]) map[t.scheduled_for].push(t);
    }
    // Sort each day's tasks by sort_order
    for (const k of Object.keys(map)) {
      map[k].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    }
    return map;
  }, [tasks, days, dayRangeStart]);

  const plansByDay = useMemo(() => {
    const map: Record<string, Plan[]> = {};
    const dayIsos = days.map((d) => toISODate(d));
    for (const iso of dayIsos) map[iso] = [];

    for (const plan of plans) {
      if (!plan.scheduled_for) continue;
      const end = planEndDate(plan) ?? plan.scheduled_for;
      for (const day of dayIsos) {
        if (day < plan.scheduled_for) continue;
        if (day > end) break;
        map[day].push(plan);
      }
    }

    for (const k of Object.keys(map)) {
      map[k].sort((a, b) => {
        // Keep timed plans earlier; otherwise keep stable by created_at.
        if (a.starts_at && b.starts_at) return a.starts_at.localeCompare(b.starts_at);
        if (a.starts_at && !b.starts_at) return -1;
        if (!a.starts_at && b.starts_at) return 1;
        return a.created_at.localeCompare(b.created_at);
      });
    }

    return map;
  }, [plans, days]);

  const focusesByDay = useMemo(() => {
    const map: Record<string, Focus[]> = {};
    for (const d of days) map[toISODate(d)] = [];
    for (const f of focuses) {
      if (!f.scheduled_for) continue;
      if (map[f.scheduled_for]) map[f.scheduled_for].push(f);
    }
    // Sort each day's focuses by sort_order
    for (const k of Object.keys(map)) {
      map[k].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    }
    return map;
  }, [focuses, days]);

  // Scheduled one-off content items by day (from content_items where scheduled_for is set)
  const scheduledContentByDay = useMemo(() => {
    const map: Record<string, ContentItemRow[]> = {};
    for (const d of days) map[toISODate(d)] = [];
    for (const item of contentItems) {
      if (!item.scheduled_for) continue;
      if (!item.is_ongoing && map[item.scheduled_for]) {
        map[item.scheduled_for].push(item);
      }
    }
    // Sort each day's items by day_sort_order
    for (const key of Object.keys(map)) {
      map[key].sort((a, b) => (a.day_sort_order ?? 0) - (b.day_sort_order ?? 0));
    }
    return map;
  }, [contentItems, days]);

  // Content sessions by day (from content_sessions - for ongoing items and movies)
  const contentSessionsByDay = useMemo(() => {
    const map: Record<string, ContentSessionRow[]> = {};
    for (const d of days) map[toISODate(d)] = [];
    for (const session of contentSessions) {
      // Only include sessions with specific scheduled_for dates (not parking lot sessions)
      if (session.scheduled_for && map[session.scheduled_for]) {
        map[session.scheduled_for].push(session);
      }
    }
    // Sort each day's sessions by day_sort_order
    for (const key of Object.keys(map)) {
      map[key].sort((a, b) => (a.day_sort_order ?? 0) - (b.day_sort_order ?? 0));
    }
    return map;
  }, [contentSessions, days]);

  // Unified content for each day (items + sessions sorted together by day_sort_order)
  type UnifiedDayContent =
    | { kind: "item"; item: ContentItemRow }
    | { kind: "session"; session: ContentSessionRow };

  const unifiedContentByDay = useMemo(() => {
    const map: Record<string, UnifiedDayContent[]> = {};
    for (const d of days) map[toISODate(d)] = [];

    // Add scheduled one-off content items
    for (const item of contentItems) {
      if (!item.scheduled_for) continue;
      if (!item.is_ongoing && map[item.scheduled_for]) {
        map[item.scheduled_for].push({ kind: "item", item });
      }
    }

    // Add content sessions
    for (const session of contentSessions) {
      if (session.scheduled_for && map[session.scheduled_for]) {
        map[session.scheduled_for].push({ kind: "session", session });
      }
    }

    // Sort each day by day_sort_order
    for (const key of Object.keys(map)) {
      map[key].sort((a, b) => {
        const aOrder = a.kind === "item" ? (a.item.day_sort_order ?? 0) : (a.session.day_sort_order ?? 0);
        const bOrder = b.kind === "item" ? (b.item.day_sort_order ?? 0) : (b.session.day_sort_order ?? 0);
        return aOrder - bOrder;
      });
    }
    return map;
  }, [contentItems, contentSessions, days]);

  // Helper to get title for a session (looks up content_item or movie)
  const getSessionTitle = (session: ContentSessionRow): string => {
    if (session.content_item_id) {
      const item = contentItems.find((i) => i.id === session.content_item_id);
      return item?.title ?? "Unknown";
    }
    if (session.movie_tracker_id) {
      // Use movieLookup which includes ALL movies (including watched)
      const title = movieLookup.get(session.movie_tracker_id);
      return title ?? "Unknown Movie";
    }
    return "Unknown";
  };

  const drawerLists = useMemo(() => {
    const out = {
      thisWeek: { task: [] as Task[], plan: [] as Plan[], focus: [] as Focus[], content: [] as ContentItemRow[], session: [] as ContentSessionRow[] },
      thisWeekend: { task: [] as Task[], plan: [] as Plan[], focus: [] as Focus[], content: [] as ContentItemRow[], session: [] as ContentSessionRow[] },
      nextWeek: { task: [] as Task[], plan: [] as Plan[], focus: [] as Focus[], content: [] as ContentItemRow[], session: [] as ContentSessionRow[] },
      nextWeekend: { task: [] as Task[], plan: [] as Plan[], focus: [] as Focus[], content: [] as ContentItemRow[], session: [] as ContentSessionRow[] },
      open: { task: [] as Task[], plan: [] as Plan[], focus: [] as Focus[], content: [] as ContentItemRow[], session: [] as ContentSessionRow[] },
    };

    const visibleStart = toISODate(days[0]);
    const visibleEnd = toISODate(days[6]);

    const thisWeekEnd = toISODate(addDays(fromISODate(windows.thisWeekStart), 4));
    const nextWeekEnd = toISODate(addDays(fromISODate(windows.nextWeekStart), 4));
    const thisWeekendEnd = toISODate(addDays(fromISODate(windows.thisWeekendStart), 1));
    const nextWeekendEnd = toISODate(addDays(fromISODate(windows.nextWeekendStart), 1));

    const classifyScheduled = (iso: string) => {
      // Workweek windows: Mon–Fri
      if (iso >= windows.thisWeekStart && iso <= thisWeekEnd) return "thisWeek" as const;
      if (iso >= windows.nextWeekStart && iso <= nextWeekEnd) return "nextWeek" as const;
      // Weekend windows: Sat–Sun
      if (iso >= windows.thisWeekendStart && iso <= thisWeekendEnd) return "thisWeekend" as const;
      if (iso >= windows.nextWeekendStart && iso <= nextWeekendEnd) return "nextWeekend" as const;
      return null;
    };

    const matchWindow = (kind: WindowKind | null, start: string | null, rollover = false) => {
      if (!kind || !start) return null;
      if (kind === "workweek" && start === windows.thisWeekStart) return "thisWeek" as const;
      if (kind === "weekend" && start === windows.thisWeekendStart) return "thisWeekend" as const;
      if (kind === "workweek" && start === windows.nextWeekStart) return "nextWeek" as const;
      if (kind === "weekend" && start === windows.nextWeekendStart) return "nextWeekend" as const;
      if (rollover) {
        if (kind === "workweek" && start < windows.thisWeekStart) return "thisWeek" as const;
        if (kind === "weekend" && start < windows.thisWeekendStart) return "thisWeekend" as const;
      }
      return null;
    };

    for (const t of tasks) {
      if (t.scheduled_for) {
        // If it's outside the 7-day cards, but within one of the planning windows, show it in that tab.
        if (t.scheduled_for < visibleStart || t.scheduled_for > visibleEnd) {
          const which = classifyScheduled(t.scheduled_for);
          if (which) out[which].task.push(t);
        }
        continue;
      }
      const which = matchWindow(t.window_kind, t.window_start, true);
      if (which) out[which].task.push(t);
      else if (!t.window_kind && !t.window_start) out.open.task.push(t);
    }
    for (const p of plans) {
      if (p.scheduled_for) {
        if (p.scheduled_for < visibleStart || p.scheduled_for > visibleEnd) {
          const which = classifyScheduled(p.scheduled_for);
          if (which) out[which].plan.push(p);
        }
        continue;
      }
      const which = matchWindow(p.window_kind, p.window_start);
      if (which) out[which].plan.push(p);
      else if (!p.window_kind && !p.window_start) out.open.plan.push(p);
    }
    for (const f of focuses) {
      if (f.scheduled_for) {
        if (f.scheduled_for < visibleStart || f.scheduled_for > visibleEnd) {
          const which = classifyScheduled(f.scheduled_for);
          if (which) out[which].focus.push(f);
        }
        continue;
      }
      const which = matchWindow(f.window_kind, f.window_start);
      if (which) out[which].focus.push(f);
      else if (!f.window_kind && !f.window_start && !(f as any).content_category) out.open.focus.push(f);
    }

    // Add content items to parking lots (one-offs only, not ongoing)
    for (const c of contentItems) {
      if (c.status !== "active") continue;
      if (c.is_ongoing) continue; // Ongoing items don't go to parking lots

      const which = matchWindow(c.window_kind, c.window_start, true);
      if (which) out[which].content.push(c);
      // Note: content items without window_kind stay in the content card, not in "open" drawer
    }

    // Add content sessions to parking lots (for ongoing items and movies)
    for (const s of contentSessions) {
      if (s.status === "done") continue;
      const which = matchWindow(s.window_kind, s.window_start, true);
      if (which) out[which].session.push(s);
    }

    const sortBySortOrder = <T extends { sort_order?: number }>(arr: T[]) => {
      arr.sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
    };

    // Sort each window's items by sort_order
    for (const key of Object.keys(out) as (keyof typeof out)[]) {
      sortBySortOrder(out[key].task);
      sortBySortOrder(out[key].focus);
      sortBySortOrder(out[key].content);
    }

    return out;
  }, [tasks, plans, focuses, contentItems, contentSessions, windows, days]);


  function ensureDayDraft(iso: string) {
    setDraftByDay((prev) => (prev[iso] ? prev : { ...prev, [iso]: { task: "", plan: "", focus: "" } }));
    setDraftTypeByDay((prev) => ({ ...prev, [iso]: prev[iso] ?? "task" }));
  }

  async function createItem(args: {
    titleRaw: string;
    notes: string;
    targetValue: string;
    itemType: ItemType;
    planStartTime?: string;
    planEndTime?: string;
    planEndDate?: string;
    planDayOff?: boolean;
    projectGoalId?: string;
  }) {
    const { targetValue, itemType } = args;
    const title = args.titleRaw.trim();
    if (!title) throw new Error("Enter a title.");

    let placement: { scheduled_for: string | null; window_kind: WindowKind | null; window_start: string | null };

    if (targetValue.startsWith("D|")) placement = { scheduled_for: targetValue.split("|")[1], window_kind: null, window_start: null };
    else if (targetValue.startsWith("P|")) {
      const [, kind, start] = targetValue.split("|");
      placement = { scheduled_for: null, window_kind: kind as WindowKind, window_start: start };
    } else placement = { scheduled_for: null, window_kind: null, window_start: null };

    const notesVal = args.notes.trim() ? args.notes.trim() : null;

    // Calculate sort_order to place new item at the bottom of its context list
    const getNextSortOrder = (items: { sort_order?: number; scheduled_for: string | null; window_kind: WindowKind | null; window_start: string | null }[]) => {
      // Filter to items in the same context
      const contextItems = items.filter((item) => {
        if (placement.scheduled_for) {
          return item.scheduled_for === placement.scheduled_for;
        }
        if (placement.window_kind && placement.window_start) {
          return item.window_kind === placement.window_kind && item.window_start === placement.window_start;
        }
        // Unscheduled items (content box or truly unplaced)
        return !item.scheduled_for && !item.window_kind && !item.window_start;
      });
      const maxOrder = contextItems.reduce((max, item) => Math.max(max, item.sort_order ?? 0), -1);
      return maxOrder + 1;
    };

    if (itemType === "task") {
      const sort_order = getNextSortOrder(tasks);
      const { data, error } = await supabase
        .from("tasks")
        .insert({ title, notes: notesVal, status: "open", project_goal_id: args.projectGoalId || null, sort_order, ...placement })
        .select("id,title,notes,status,scheduled_for,window_kind,window_start,project_goal_id,created_at,sort_order")
        .single();
      if (error) throw error;
      if (data) setTasks((p) => [...p, data as Task]);
      return;
    }

    if (itemType === "focus") {
      const sort_order = getNextSortOrder(focuses);
      const { data, error } = await supabase
        .from("focuses")
        .insert({ title, notes: notesVal, status: "active", project_goal_id: args.projectGoalId || null, sort_order, ...placement })
        .select("id,title,notes,status,scheduled_for,window_kind,window_start,content_category,project_goal_id,created_at,sort_order")
        .single();
      if (error) throw error;
      if (data) setFocuses((p) => [...p, data as Focus]);
      return;
    }

    const schedule = planScheduleFields(
      placement.scheduled_for,
      args.planEndDate || null,
      args.planStartTime || "",
      args.planEndTime || "",
    );
    const { data, error } = await supabase.from("plans")
      .insert({
        title, notes: notesVal, status: "open", day_off: Boolean(args.planDayOff),
        project_goal_id: args.projectGoalId || null, ...placement, ...schedule,
      })
      .select("*")
      .single();
    if (error) throw error;
    planWriteVersion.current += 1;
    setPlans((previous) => [...previous, data as Plan]);
  }

  async function moveItem(type: ItemType, id: string, targetValue: string) {
    if (targetValue === "__sep") return;

    let placement: { scheduled_for: string | null; window_kind: WindowKind | null; window_start: string | null };

    if (targetValue === "none") placement = { scheduled_for: null, window_kind: null, window_start: null };
    else if (targetValue.startsWith("D|")) placement = { scheduled_for: targetValue.split("|")[1], window_kind: null, window_start: null };
    else if (targetValue.startsWith("P|")) {
      const [, kind, start] = targetValue.split("|");
      placement = { scheduled_for: null, window_kind: kind as WindowKind, window_start: start };
    } else placement = { scheduled_for: null, window_kind: null, window_start: null };

    if (type === "plan") {
      const plan = plans.find((item) => item.id === id);
      if (!plan) return;
      try {
        const schedule = movePlanSchedule(plan, placement.scheduled_for);
        const { data, error } = await supabase.from("plans")
          .update({ ...placement, ...schedule }).eq("id", id).select("*").single();
        if (error) throw error;
        planWriteVersion.current += 1;
        setPlans((previous) => previous.map((item) => item.id === id ? data as Plan : item));
      } catch (error) {
        window.alert(`Could not move plan. ${plannerSaveMessage(error)}`);
      }
      return;
    }

    const task = type === "task" && placement.scheduled_for === dayRangeStart
      ? tasks.find((item) => item.id === id)
      : undefined;
    if (task?.status === "open" && task.scheduled_for && task.scheduled_for < dayRangeStart
      && task.notes !== null && hasTaskDivider(task.notes)) {
      setDividerError("");
      const patch = { ...placement, notes: taskNoteText(task.notes) };
      const { data, error } = await supabase.from("tasks").update(patch).eq("id", id)
        .eq("scheduled_for", task.scheduled_for).eq("notes", task.notes)
        .select("id").maybeSingle();
      if (error || !data) {
        console.warn("moveOverdueTask", error ?? "Task changed before it could be moved.");
        setDividerError("Could not move the task to Today. Try again.");
        void fetchAll();
        return;
      }
      dividerWriteVersion.current += 1;
      setTasks((prev) => prev.map((item) => item.id === id ? { ...item, ...patch } : item));
      return;
    }

    const table = type === "task" ? "tasks" : "focuses";
    const { error } = await supabase.from(table).update(placement).eq("id", id);
    if (error) return console.error(error);

    if (type === "task") setTasks((p) => p.map((t) => (t.id === id ? ({ ...t, ...placement } as Task) : t)));
    if (type === "focus") setFocuses((p) => p.map((x) => (x.id === id ? ({ ...x, ...placement } as Focus) : x)));
  }

  async function reorderDayTasks(
    date: string,
    original: Task[],
    reordered: Task[],
    draggedId: string,
    targetId: string,
  ) {
    if (dayTaskReorders.current.has(date) || original.some((task) => dividerWrites.current.has(task.id))) return;

    // Assign the dragged task to the target's group. The other tasks keep their groups.
    const groups = new Map<string, number>();
    let group = 0;
    original.forEach((task, index) => {
      if (index > 0 && hasTaskDivider(task.notes)) group += 1;
      groups.set(task.id, group);
    });
    groups.set(draggedId, groups.get(targetId) ?? 0);

    const edits = reordered.flatMap((task, index) => {
      const divider = index > 0 && groups.get(task.id) !== groups.get(reordered[index - 1].id);
      const before = { sort_order: task.sort_order ?? null };
      const after = { sort_order: index };
      if (divider !== hasTaskDivider(task.notes)) {
        return [{ id: task.id, before: { ...before, notes: task.notes }, after: { ...after, notes: setTaskDivider(task.notes, divider) } }];
      }
      return before.sort_order === index ? [] : [{ id: task.id, before, after }];
    });
    if (!edits.length) return;

    const editsById = new Map(edits.map((edit) => [edit.id, edit.after]));
    dayTaskReorders.current.add(date);
    setDividerError("");
    setTasks((prev) => prev.map((task) => {
      const edit = editsById.get(task.id);
      return edit ? { ...task, ...edit } : task;
    }));

    type OrderPatch = { sort_order: number | null; notes?: string | null };
    async function write(id: string, from: OrderPatch, to: OrderPatch) {
      let query = supabase.from("tasks").update(to).eq("id", id).eq("scheduled_for", date);
      query = from.sort_order === null ? query.is("sort_order", null) : query.eq("sort_order", from.sort_order);
      if ("notes" in from) {
        query = from.notes == null ? query.is("notes", null) : query.eq("notes", from.notes);
      }
      const { data, error } = await query.select("id").maybeSingle();
      if (error || !data) throw error ?? new Error("A task changed while its order was being saved.");
    }

    const saved: typeof edits = [];
    let failed = false;
    try {
      for (const edit of edits) {
        await write(edit.id, edit.before, edit.after);
        saved.push(edit);
      }
    } catch (error) {
      failed = true;
      console.warn("reorderDayTasks", error);
      for (const edit of saved.reverse()) {
        try {
          await write(edit.id, edit.after, edit.before);
        } catch (rollbackError) {
          console.warn("reorderDayTasks rollback", rollbackError);
        }
      }
      setDividerError("Could not save the task order. Try again.");
    } finally {
      dayTaskReorders.current.delete(date);
      dividerWriteVersion.current += 1;
    }
    if (failed) await fetchAll();
  }

  async function reorderItems(
    type: "task" | "focus",
    draggedId: string,
    targetId: string,
    context: { date?: string; window?: string; contentTab?: string },
    position: "above" | "below" = "above"
  ) {
    // 2. Get the items in the current context
    let contextItems: (Task | Focus)[];
    if (context.date) {
      contextItems = type === "task" ? (tasksByDay[context.date] ?? []) : (focusesByDay[context.date] ?? []);
    } else if (context.window) {
      contextItems = drawerLists[context.window as DrawerWindow][type];
    } else if (context.contentTab) {
      contextItems = contentFocusesByTab[context.contentTab as ContentTab] ?? [];
    } else {
      return;
    }

    // 3. Find indices in context
    const draggedIndex = contextItems.findIndex((i) => i.id === draggedId);
    const targetIndex = contextItems.findIndex((i) => i.id === targetId);
    if (draggedIndex === -1 || targetIndex === -1) return;

    // 4. Reorder the context items
    const reordered = [...contextItems];
    const [removed] = reordered.splice(draggedIndex, 1);
    // Calculate insertion index: if dragging down, "below" means +1 from current target index
    // After removal, indices shift, so we need to account for that
    let insertIndex = targetIndex;
    if (position === "below") {
      // Insert after the target
      insertIndex = draggedIndex < targetIndex ? targetIndex : targetIndex + 1;
    } else {
      // Insert before the target
      insertIndex = draggedIndex < targetIndex ? targetIndex - 1 : targetIndex;
    }
    reordered.splice(insertIndex, 0, removed);

    if (type === "task" && context.date) {
      await reorderDayTasks(context.date, contextItems as Task[], reordered as Task[], draggedId, targetId);
      return;
    }

    // 5. Update sort_order for all items in the reordered list
    const updates = reordered.map((item, index) => ({
      id: item.id,
      sort_order: index,
    }));

    // 6. Optimistically update the source array with new sort_order values
    if (type === "task") {
      setTasks((prev) =>
        prev.map((task) => {
          const update = updates.find((u) => u.id === task.id);
          return update ? { ...task, sort_order: update.sort_order } : task;
        })
      );
    } else {
      setFocuses((prev) =>
        prev.map((focus) => {
          const update = updates.find((u) => u.id === focus.id);
          return update ? { ...focus, sort_order: update.sort_order } : focus;
        })
      );
    }

    // 7. Persist to database in background
    const table = type === "task" ? "tasks" : "focuses";

    // Update each item's sort_order
    for (const { id, sort_order } of updates) {
      const { error } = await supabase
        .from(table)
        .update({ sort_order })
        .eq("id", id);

      if (error) {
        console.error("Failed to update sort order:", error);
        // Revert on error by reloading
        await fetchAll();
        return;
      }
    }
  }

  // Keep ref updated for touch drag effect
  reorderItemsRef.current = reorderItems;
  reorderContentItemsRef.current = reorderContentItems;
  reorderDayContentRef.current = reorderDayContent;

  async function toggleTaskDone(id: string, nextDone: boolean) {
    const nextStatus = nextDone ? "done" : "open";
    const patch: any = { status: nextStatus };
    patch.completed_at = nextDone ? new Date().toISOString() : null;

    // When marking done, move to bottom of done group (above open items)
    const task = tasks.find((t) => t.id === id);
    if (nextDone && task?.scheduled_for && task.scheduled_for < dayRangeStart) {
      patch.scheduled_for = dayRangeStart;
      patch.window_kind = null;
      patch.window_start = null;
    }
    if (nextDone && task?.scheduled_for) {
      const sortDate = patch.scheduled_for ?? task.scheduled_for;
      const dayTasks = tasksByDay[sortDate] ?? [];
      const others = dayTasks.filter((t) => t.id !== id);
      const openOthers = others.filter((t) => t.status !== "done");
      if (openOthers.length > 0) {
        const minOpenOrder = Math.min(...openOthers.map((t) => t.sort_order ?? 0));
        patch.sort_order = minOpenOrder - 1;
      } else {
        const doneOthers = others.filter((t) => t.status === "done");
        patch.sort_order = doneOthers.length > 0 ? Math.max(...doneOthers.map((t) => t.sort_order ?? 0)) + 1 : 0;
      }
    }

    const { error } = await supabase.from("tasks").update(patch).eq("id", id);
    if (error) return console.error(error);

    setTasks((p) =>
      p.map((t) => (t.id === id ? ({ ...t, ...patch, status: nextStatus, completed_at: patch.completed_at, sort_order: patch.sort_order ?? t.sort_order } as Task) : t))
    );
  }

  function updateDayNotes(date: string, notes: string) {
    noteWriteVersion.current += 1;
    setDayNotes((prev) => ({ ...prev, [date]: notes }));
  }

  async function toggleTaskDivider(task: Task) {
    if (dividerWrites.current.has(task.id) || (task.scheduled_for && dayTaskReorders.current.has(task.scheduled_for))) return;
    dividerWrites.current.add(task.id);
    setDividerError("");
    const active = !hasTaskDivider(task.notes);
    setPendingDividers((prev) => ({ ...prev, [task.id]: active }));
    try {
      const notes = setTaskDivider(task.notes, active);
      const update = supabase.from("tasks").update({ notes }).eq("id", task.id);
      const match = task.notes === null ? update.is("notes", null) : update.eq("notes", task.notes);
      const { data, error } = await match.select("notes").maybeSingle();
      if (error || !data) throw error ?? new Error("Task changed before the divider could be saved.");
      dividerWriteVersion.current += 1;
      setTasks((prev) => prev.map((item) => item.id === task.id ? { ...item, notes: data.notes } : item));
    } catch (error) {
      console.warn("toggleTaskDivider", error);
      setDividerError("Could not save the divider. Try again.");
      void fetchAll();
    } finally {
      dividerWrites.current.delete(task.id);
      setPendingDividers((prev) => {
        const next = { ...prev };
        delete next[task.id];
        return next;
      });
    }
  }

  function taskDivider(task: Task, index: number) {
    return index > 0 ? {
      active: pendingDividers[task.id] ?? hasTaskDivider(task.notes),
      dragInProgress: draggedItemId !== null,
      onToggle: () => void toggleTaskDivider(task),
    } : undefined;
  }

  async function deleteTask(id: string) {
    const { error } = await supabase.from("tasks").delete().eq("id", id);
    if (error) return console.error(error);
    setTasks((p) => p.filter((t) => t.id !== id));
  }

  async function deletePlan(id: string) {
    const { error } = await supabase.from("plans").delete().eq("id", id).select("id").single();
    if (error) throw error;
    planWriteVersion.current += 1;
    setPlans((p) => p.filter((t) => t.id !== id));
  }

  async function deleteFocus(id: string) {
    const { error } = await supabase.from("focuses").delete().eq("id", id);
    if (error) return console.error(error);
    setFocuses((p) => p.filter((t) => t.id !== id));
  }

  async function addInline(iso: string) {
    ensureDayDraft(iso);
    const type = draftTypeByDay[iso] ?? "task";
    const raw = (draftByDay[iso]?.[type] ?? "").trim();
    if (!raw) return;

    try {
      await createItem({ titleRaw: raw, notes: "", targetValue: `D|${iso}`, itemType: type });
    } catch (error) {
      window.alert(plannerSaveMessage(error));
      return;
    }

    setDraftByDay((prev) => ({
      ...prev,
      [iso]: { ...(prev[iso] ?? { task: "", plan: "", focus: "" }), [type]: "" },
    }));
  }

  async function addDrawer() {
    const raw = drawerDraft.trim();
    if (!raw) return;

    try {
      await createItem({ titleRaw: raw, notes: "", targetValue: getWindowValue(drawerWindow), itemType: drawerType });
    } catch (error) {
      window.alert(plannerSaveMessage(error));
      return;
    }
    setDrawerDraft("");
  }

  function blurActiveElement() {
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  }

  function chooseDrawerDraftType(type: ItemType) {
    if (activeInlineAddKey === "drawer" && drawerType === type) {
      setActiveInlineAddKey(null);
      blurActiveElement();
      return;
    }

    setActiveInlineAddKey("drawer");
    setDrawerType(type);
  }

  function chooseDayDraftType(iso: string, type: ItemType) {
    ensureDayDraft(iso);
    const key = `day:${iso}`;
    const currentType = draftTypeByDay[iso] ?? "task";

    if (activeInlineAddKey === key && currentType === type) {
      setActiveInlineAddKey(null);
      blurActiveElement();
      return;
    }

    setActiveInlineAddKey(key);
    setDraftTypeByDay((p) => ({ ...p, [iso]: type }));
  }

  function makeLocalId() {
    // Prefer UUID when available; fallback to a stable-ish string.
    const anyCrypto = globalThis.crypto as any;
    if (anyCrypto?.randomUUID) return anyCrypto.randomUUID() as string;
    return `${Date.now()}-${Math.random().toString(16).slice(2)}`;
  }

  // NEW CONTENT SYSTEM FUNCTIONS

  // Add a new content item to content_items table
  async function addNewContentItem() {
    const title = contentDraft.trim();
    if (!title) return;
    if (contentTab === "movies") return;

    // Get user_id from session
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user?.id) {
      console.warn("addNewContentItem: no user session");
      return;
    }

    const { data, error } = await supabase
      .from("content_items")
      .insert({
        title,
        notes: null,
        category: contentTab,
        is_ongoing: contentDraftOngoing,
        status: "active",
        scheduled_for: null,
        window_kind: null,
        window_start: null,
        sort_order: 0,
        user_id: session.user.id,
      })
      .select("id,title,notes,category,is_ongoing,status,scheduled_for,window_kind,window_start,sort_order,created_at,completed_at,user_id")
      .single();

    if (error) {
      console.warn("addNewContentItem", error);
      return;
    }

    if (data) setContentItems((p) => [data as ContentItemRow, ...p]);
    setContentDraft("");
    setContentDraftOngoing(false);
  }

  // Toggle a scheduled one-off content item done (on day card)
  async function toggleScheduledContentDone(itemId: string) {
    const item = contentItems.find((i) => i.id === itemId);
    if (!item) return;

    const newStatus = item.status === "done" ? "active" : "done";
    const completed_at = newStatus === "done" ? new Date().toISOString() : null;

    // When marking done, move to bottom of done group (above open items)
    let newDaySortOrder = item.day_sort_order;
    if (newStatus === "done" && item.scheduled_for) {
      const dayContent = unifiedContentByDay[item.scheduled_for] ?? [];
      const others = dayContent.filter((e) => !(e.kind === "item" && e.item.id === itemId));
      const openOthers = others.filter((e) => e.kind === "item" ? e.item.status !== "done" : e.session.status !== "done");
      if (openOthers.length > 0) {
        const minOpenOrder = Math.min(...openOthers.map((e) => e.kind === "item" ? (e.item.day_sort_order ?? 0) : (e.session.day_sort_order ?? 0)));
        newDaySortOrder = minOpenOrder - 1;
      } else {
        const doneOthers = others.filter((e) => e.kind === "item" ? e.item.status === "done" : e.session.status === "done");
        newDaySortOrder = doneOthers.length > 0 ? Math.max(...doneOthers.map((e) => e.kind === "item" ? (e.item.day_sort_order ?? 0) : (e.session.day_sort_order ?? 0))) + 1 : 0;
      }
    }

    // Optimistic update
    setContentItems((p) =>
      p.map((i) => (i.id === itemId ? { ...i, status: newStatus, completed_at, day_sort_order: newDaySortOrder } : i))
    );

    const { error } = await supabase
      .from("content_items")
      .update({ status: newStatus, completed_at, day_sort_order: newDaySortOrder })
      .eq("id", itemId);

    if (error) {
      console.warn("toggleScheduledContentDone", error);
      // Revert
      setContentItems((p) =>
        p.map((i) => (i.id === itemId ? { ...i, status: item.status, completed_at: item.completed_at, day_sort_order: item.day_sort_order } : i))
      );
    }
  }

  // Toggle a content session done (for ongoing items and movies on day card)
  async function toggleContentSessionDone(sessionId: string) {
    const session = contentSessions.find((s) => s.id === sessionId);
    if (!session) return;

    if (session.movie_tracker_id && session.status !== "done") {
      openWatchedModal(session.movie_tracker_id, session.id, session.scheduled_for);
      return;
    }

    const newStatus = session.status === "done" ? "open" : "done";
    const completed_at = newStatus === "done" ? new Date().toISOString() : null;

    // When marking done, move to bottom of done group (above open items)
    let newDaySortOrder = session.day_sort_order;
    if (newStatus === "done" && session.scheduled_for) {
      const dayContent = unifiedContentByDay[session.scheduled_for] ?? [];
      const others = dayContent.filter((e) => !(e.kind === "session" && e.session.id === sessionId));
      const openOthers = others.filter((e) => e.kind === "item" ? e.item.status !== "done" : e.session.status !== "done");
      if (openOthers.length > 0) {
        const minOpenOrder = Math.min(...openOthers.map((e) => e.kind === "item" ? (e.item.day_sort_order ?? 0) : (e.session.day_sort_order ?? 0)));
        newDaySortOrder = minOpenOrder - 1;
      } else {
        const doneOthers = others.filter((e) => e.kind === "item" ? e.item.status === "done" : e.session.status === "done");
        newDaySortOrder = doneOthers.length > 0 ? Math.max(...doneOthers.map((e) => e.kind === "item" ? (e.item.day_sort_order ?? 0) : (e.session.day_sort_order ?? 0))) + 1 : 0;
      }
    }

    // Optimistic update
    setContentSessions((p) =>
      p.map((s) => (s.id === sessionId ? { ...s, status: newStatus, completed_at, day_sort_order: newDaySortOrder } : s))
    );

    const { error } = await supabase
      .from("content_sessions")
      .update({ status: newStatus, completed_at, day_sort_order: newDaySortOrder })
      .eq("id", sessionId);

    if (error) {
      console.warn("toggleContentSessionDone", error);
      // Revert
      setContentSessions((p) =>
        p.map((s) => (s.id === sessionId ? { ...s, status: session.status, completed_at: session.completed_at, day_sort_order: session.day_sort_order } : s))
      );
    }
  }

  // Helper to get next day_sort_order for a specific day
  function getNextDaySortOrder(date: string): number {
    const existingContent = unifiedContentByDay[date] ?? [];
    if (existingContent.length === 0) return 0;
    const maxOrder = Math.max(
      ...existingContent.map((e) =>
        e.kind === "item" ? (e.item.day_sort_order ?? 0) : (e.session.day_sort_order ?? 0)
      )
    );
    return maxOrder + 1;
  }

  // Schedule a content item to a day or parking lot
  async function scheduleContentItem(itemId: string, targetValue: string) {
    const item = contentItems.find((i) => i.id === itemId);
    if (!item) return;
    if (targetValue === "__sep") return;

    // Parse target value (same logic as moveItem)
    let placement: { scheduled_for: string | null; window_kind: WindowKind | null; window_start: string | null; day_sort_order: number | null };

    if (targetValue === "none") {
      placement = { scheduled_for: null, window_kind: null, window_start: null, day_sort_order: null };
    } else if (targetValue.startsWith("D|")) {
      const date = targetValue.split("|")[1];
      placement = { scheduled_for: date, window_kind: null, window_start: null, day_sort_order: getNextDaySortOrder(date) };
    } else if (targetValue.startsWith("P|")) {
      const [, kind, start] = targetValue.split("|");
      placement = { scheduled_for: null, window_kind: kind as WindowKind, window_start: start, day_sort_order: null };
    } else {
      placement = { scheduled_for: null, window_kind: null, window_start: null, day_sort_order: null };
    }

    if (item.is_ongoing) {
      // For ongoing items: create a session (can be a specific day or parking lot)
      if (!placement.scheduled_for && !placement.window_kind) {
        return;
      }

      const { data: { session } } = await supabase.auth.getSession();
      if (!session?.user?.id) return;

      const { data, error } = await supabase
        .from("content_sessions")
        .insert({
          content_item_id: itemId,
          movie_tracker_id: null,
          scheduled_for: placement.scheduled_for,
          window_kind: placement.window_kind,
          window_start: placement.window_start,
          day_sort_order: placement.day_sort_order,
          status: "open",
          user_id: session.user.id,
        })
        .select("id,content_item_id,movie_tracker_id,scheduled_for,window_kind,window_start,status,day_sort_order,created_at,completed_at,user_id")
        .single();

      if (error) return;
      if (data) setContentSessions((p) => [...p, data as ContentSessionRow]);
    } else {
      // For one-offs: update placement fields
      // Optimistic update first
      setContentItems((p) =>
        p.map((i) => (i.id === itemId ? { ...i, ...placement } : i))
      );

      const { error } = await supabase
        .from("content_items")
        .update(placement)
        .eq("id", itemId);

      if (error) {
        // Revert on error
        setContentItems((p) =>
          p.map((i) => (i.id === itemId ? { ...i, scheduled_for: item.scheduled_for, window_kind: item.window_kind, window_start: item.window_start, day_sort_order: item.day_sort_order } : i))
        );
      }
    }
  }

  // Schedule a movie to a day or parking lot (creates a session referencing movie_tracker)
  async function scheduleMovie(movieId: string, targetValue: string) {
    if (targetValue === "__sep" || targetValue === "none") return;

    // Parse target value
    let placement: { scheduled_for: string | null; window_kind: WindowKind | null; window_start: string | null; day_sort_order: number | null };

    if (targetValue.startsWith("D|")) {
      const date = targetValue.split("|")[1];
      placement = { scheduled_for: date, window_kind: null, window_start: null, day_sort_order: getNextDaySortOrder(date) };
    } else if (targetValue.startsWith("P|")) {
      const [, kind, start] = targetValue.split("|");
      placement = { scheduled_for: null, window_kind: kind as WindowKind, window_start: start, day_sort_order: null };
    } else {
      // Fallback: treat as date
      placement = { scheduled_for: targetValue, window_kind: null, window_start: null, day_sort_order: getNextDaySortOrder(targetValue) };
    }

    if (!placement.scheduled_for && !placement.window_kind) {
      console.warn("scheduleMovie: need either a day or parking lot");
      return;
    }

    // Get user_id from session
    const { data: { session } } = await supabase.auth.getSession();
    if (!session?.user?.id) {
      console.warn("scheduleMovie: no user session");
      return;
    }

    const { data, error } = await supabase
      .from("content_sessions")
      .insert({
        content_item_id: null,
        movie_tracker_id: movieId,
        scheduled_for: placement.scheduled_for,
        window_kind: placement.window_kind,
        window_start: placement.window_start,
        day_sort_order: placement.day_sort_order,
        status: "open",
        user_id: session.user.id,
      })
      .select("id,user_id,content_item_id,movie_tracker_id,scheduled_for,window_kind,window_start,status,day_sort_order,created_at,completed_at")
      .single();

    if (error) {
      console.warn("scheduleMovie", error);
      return;
    }

    if (data) setContentSessions((p) => [...p, data as ContentSessionRow]);
  }

  // Unschedule content (move back to "Open")
  async function unscheduleContent(itemId: string, isSession: boolean, sessionId?: string) {
    if (isSession && sessionId) {
      // Delete the session
      const { error } = await supabase
        .from("content_sessions")
        .delete()
        .eq("id", sessionId);

      if (error) {
        console.warn("unscheduleContent (session)", error);
        return;
      }

      setContentSessions((p) => p.filter((s) => s.id !== sessionId));
    } else {
      // Clear scheduled_for on the content item
      const { error } = await supabase
        .from("content_items")
        .update({ scheduled_for: null })
        .eq("id", itemId);

      if (error) {
        console.warn("unscheduleContent (one-off)", error);
        return;
      }

      setContentItems((p) =>
        p.map((i) => (i.id === itemId ? { ...i, scheduled_for: null } : i))
      );
    }
  }

  // Reschedule a content session to a different day or parking lot
  async function rescheduleContentSession(sessionId: string, targetValue: string) {
    const session = contentSessions.find((s) => s.id === sessionId);
    if (!session) return;
    if (targetValue === "__sep") return;

    // Parse target value
    let placement: { scheduled_for: string | null; window_kind: WindowKind | null; window_start: string | null; day_sort_order: number | null };

    if (targetValue.startsWith("D|")) {
      const date = targetValue.split("|")[1];
      placement = { scheduled_for: date, window_kind: null, window_start: null, day_sort_order: getNextDaySortOrder(date) };
    } else if (targetValue.startsWith("P|")) {
      const [, kind, start] = targetValue.split("|");
      placement = { scheduled_for: null, window_kind: kind as WindowKind, window_start: start, day_sort_order: null };
    } else {
      // Fallback: treat as date string
      placement = { scheduled_for: targetValue, window_kind: null, window_start: null, day_sort_order: getNextDaySortOrder(targetValue) };
    }

    // Optimistic update
    setContentSessions((p) =>
      p.map((s) => (s.id === sessionId ? { ...s, ...placement } : s))
    );

    const { error } = await supabase
      .from("content_sessions")
      .update(placement)
      .eq("id", sessionId);

    if (error) {
      console.warn("rescheduleContentSession", error);
      // Revert
      setContentSessions((p) =>
        p.map((s) => (s.id === sessionId ? { ...s, scheduled_for: session.scheduled_for, window_kind: session.window_kind, window_start: session.window_start, day_sort_order: session.day_sort_order } : s))
      );
    }
  }

  // Mark an ongoing content item as fully done (from the tab)
  async function markContentItemFullyDone(itemId: string) {
    const { error } = await supabase
      .from("content_items")
      .update({ status: "done", completed_at: new Date().toISOString() })
      .eq("id", itemId);

    if (error) {
      console.warn("markContentItemFullyDone", error);
      return;
    }

    setContentItems((p) => p.filter((i) => i.id !== itemId));
  }

  // Delete a content item
  async function deleteContentItem(itemId: string) {
    const { error } = await supabase
      .from("content_items")
      .delete()
      .eq("id", itemId);

    if (error) {
      console.warn("deleteContentItem", error);
      return;
    }

    setContentItems((p) => p.filter((i) => i.id !== itemId));
  }

  // Toggle content item done in the content card (for checking off items)
  async function toggleContentItemDone(itemId: string) {
    const item = contentItems.find((i) => i.id === itemId);
    if (!item) return;

    const newStatus = item.status === "done" ? "active" : "done";
    const completed_at = newStatus === "done" ? new Date().toISOString() : null;

    // Optimistic update
    setContentItems((p) =>
      p.map((i) => (i.id === itemId ? { ...i, status: newStatus, completed_at } : i))
    );

    const { error } = await supabase
      .from("content_items")
      .update({ status: newStatus, completed_at })
      .eq("id", itemId);

    if (error) {
      console.warn("toggleContentItemDone", error);
      // Revert
      setContentItems((p) =>
        p.map((i) => (i.id === itemId ? { ...i, status: item.status, completed_at: item.completed_at } : i))
      );
    }
  }

  // Reorder content items within a category
  async function reorderContentItems(draggedId: string, targetId: string, position: "above" | "below") {
    const category = contentItems.find((i) => i.id === draggedId)?.category;
    if (!category) return;

    // Get items in this category, sorted by sort_order
    const categoryItems = contentItems
      .filter((i) => i.category === category && i.status === "active")
      .sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

    const draggedIndex = categoryItems.findIndex((i) => i.id === draggedId);
    const targetIndex = categoryItems.findIndex((i) => i.id === targetId);
    if (draggedIndex === -1 || targetIndex === -1) return;

    // Remove dragged item and insert at new position
    const reordered = [...categoryItems];
    const [removed] = reordered.splice(draggedIndex, 1);
    let insertIndex: number;
    if (position === "below") {
      insertIndex = draggedIndex < targetIndex ? targetIndex : targetIndex + 1;
    } else {
      insertIndex = draggedIndex < targetIndex ? targetIndex - 1 : targetIndex;
    }
    reordered.splice(insertIndex, 0, removed);

    // Update sort_order for all items
    const updates = reordered.map((item, index) => ({
      id: item.id,
      sort_order: index,
    }));

    // Optimistic update
    setContentItems((prev) =>
      prev.map((item) => {
        const update = updates.find((u) => u.id === item.id);
        return update ? { ...item, sort_order: update.sort_order } : item;
      })
    );

    // Persist to database
    for (const { id, sort_order } of updates) {
      const { error } = await supabase
        .from("content_items")
        .update({ sort_order })
        .eq("id", id);
      if (error) console.warn("reorderContentItems", error);
    }
  }

  // Reorder content on a specific day (unified list of content items and sessions)
  async function reorderDayContent(
    draggedId: string,
    draggedType: "item" | "session",
    targetId: string,
    targetType: "item" | "session",
    date: string,
    position: "above" | "below"
  ) {
    // Use the unified list (already sorted by day_sort_order)
    type UnifiedItem = { id: string; type: "item" | "session"; day_sort_order: number };
    const dayItems: UnifiedItem[] = (unifiedContentByDay[date] ?? []).map((entry) => ({
      id: entry.kind === "item" ? entry.item.id : entry.session.id,
      type: entry.kind,
      day_sort_order: entry.kind === "item" ? (entry.item.day_sort_order ?? 0) : (entry.session.day_sort_order ?? 0),
    }));

    // Find indices
    const draggedIndex = dayItems.findIndex((i) => i.id === draggedId && i.type === draggedType);
    const targetIndex = dayItems.findIndex((i) => i.id === targetId && i.type === targetType);
    if (draggedIndex === -1 || targetIndex === -1) return;

    // Reorder
    const reordered = [...dayItems];
    const [removed] = reordered.splice(draggedIndex, 1);
    let insertIndex: number;
    if (position === "below") {
      insertIndex = draggedIndex < targetIndex ? targetIndex : targetIndex + 1;
    } else {
      insertIndex = draggedIndex < targetIndex ? targetIndex - 1 : targetIndex;
    }
    reordered.splice(insertIndex, 0, removed);

    // Build updates
    const itemUpdates: { id: string; day_sort_order: number }[] = [];
    const sessionUpdates: { id: string; day_sort_order: number }[] = [];

    reordered.forEach((item, index) => {
      if (item.type === "item") {
        itemUpdates.push({ id: item.id, day_sort_order: index });
      } else {
        sessionUpdates.push({ id: item.id, day_sort_order: index });
      }
    });

    // Optimistic update for content items
    setContentItems((prev) =>
      prev.map((item) => {
        const update = itemUpdates.find((u) => u.id === item.id);
        return update ? { ...item, day_sort_order: update.day_sort_order } : item;
      })
    );

    // Optimistic update for content sessions
    setContentSessions((prev) =>
      prev.map((session) => {
        const update = sessionUpdates.find((u) => u.id === session.id);
        return update ? { ...session, day_sort_order: update.day_sort_order } : session;
      })
    );

    // Persist to database
    for (const { id, day_sort_order } of itemUpdates) {
      const { error } = await supabase
        .from("content_items")
        .update({ day_sort_order })
        .eq("id", id);
      if (error) console.warn("reorderDayContent (item)", error);
    }
    for (const { id, day_sort_order } of sessionUpdates) {
      const { error } = await supabase
        .from("content_sessions")
        .update({ day_sort_order })
        .eq("id", id);
      if (error) console.warn("reorderDayContent (session)", error);
    }
  }

  // Update content item (title/notes/is_ongoing)
  async function updateContentItem(itemId: string, patch: { title?: string; notes?: string | null; is_ongoing?: boolean }) {
    const item = contentItems.find((i) => i.id === itemId);
    if (!item) return;

    // Optimistic update
    setContentItems((p) =>
      p.map((i) => (i.id === itemId ? { ...i, ...patch } : i))
    );

    const { error } = await supabase
      .from("content_items")
      .update(patch)
      .eq("id", itemId);

    if (error) {
      console.warn("updateContentItem", error);
      // Revert
      setContentItems((p) =>
        p.map((i) => (i.id === itemId ? item : i))
      );
    }
  }

  // LEGACY: Keep old functions for backward compatibility during transition
  async function addContentItem() {
  const title = contentDraft.trim();
  if (!title) return;
  if (contentTab === "movies") return;

  const { data, error } = await supabase
    .from("focuses")
    .insert({
      title,
      notes: null,
      status: "active",
      scheduled_for: null,
      window_kind: null,
      window_start: null,
      content_category: contentTab,
    })
    .select("id,title,notes,status,scheduled_for,window_kind,window_start,content_category,created_at")
    .single();

  if (error) {
    console.warn("addContentItem", error);
    return;
  }

  if (data) setFocuses((p) => [data as any, ...p]);
  setContentDraft("");
}

  async function removeContentItem(id: string) {
  if (contentTab === "movies") return;

  const { error } = await supabase.from("focuses").delete().eq("id", id);
  if (error) {
    console.warn("removeContentItem", error);
    return;
  }

  setFocuses((p) => p.filter((f) => f.id !== id));
}

  // Items to show in the current content tab (from new content_items table)
  const currentTabContentItems = useMemo(() => {
    if (contentTab === "movies") return [] as ContentItemRow[];
    return (contentItemsByCategory[contentTab] ?? []) as ContentItemRow[];
  }, [contentTab, contentItemsByCategory]);

  // Legacy: Keep old memo for any remaining legacy code
  const contentItemsLegacy = useMemo(() => {
    if (contentTab === "movies") return [] as Focus[];
    return (contentFocusesByTab[contentTab] ?? []) as Focus[];
  }, [contentTab, contentFocusesByTab]);

  const todayIso = toISODate(days[0]);
  const bottomOpenIso = openDayIso && openDayIso !== todayIso ? openDayIso : null;

  function openEdit(type: ItemType, item: Task | Plan | Focus) {
    setEditType(type);
    setEditItem(item);
    setEditOpen(true);
  }

  async function saveEdit(patch: { itemType: ItemType; title: string; notes: string | null; targetValue: string; planStartTime?: string; planEndTime?: string; planEndDate?: string; projectGoalId?: string }) {
    if (!editItem) return;
    if (!patch.title) throw new Error("Enter a title.");
    const id = editItem.id;

    let placement: { scheduled_for: string | null; window_kind: WindowKind | null; window_start: string | null };

    const tv = patch.targetValue;
    if (tv === "none") placement = { scheduled_for: null, window_kind: null, window_start: null };
    else if (tv.startsWith("D|")) placement = { scheduled_for: tv.split("|")[1], window_kind: null, window_start: null };
    else if (tv.startsWith("P|")) {
      const [, kind, start] = tv.split("|");
      placement = { scheduled_for: null, window_kind: kind as WindowKind, window_start: start };
    } else placement = { scheduled_for: null, window_kind: null, window_start: null };

    // If the type changed, convert by creating in the new table and deleting the old row.
    if (patch.itemType !== editType) {
      // Create in destination table
      if (patch.itemType === "task") {
        const { data, error } = await supabase
          .from("tasks")
          .insert({ title: patch.title, notes: patch.notes, status: "open", project_goal_id: null, ...placement })
          .select("id,title,notes,status,scheduled_for,window_kind,window_start,project_goal_id,created_at")
          .single();
        if (error) throw error;
        if (data) setTasks((p) => [...p, data as Task]);
      }

      if (patch.itemType === "focus") {
        const { data, error } = await supabase
          .from("focuses")
          .insert({ title: patch.title, notes: patch.notes, status: "active", project_goal_id: null, ...placement })
          .select("id,title,notes,status,scheduled_for,window_kind,window_start,content_category,project_goal_id,created_at")
          .single();
        if (error) throw error;
        if (data) setFocuses((p) => [...p, data as Focus]);
      }

      if (patch.itemType === "plan") {
        const schedule = planScheduleFields(
          placement.scheduled_for, placement.scheduled_for ? patch.planEndDate || null : null,
          placement.scheduled_for ? patch.planStartTime || "" : "",
          placement.scheduled_for ? patch.planEndTime || "" : "",
        );
        const { data, error } = await supabase.from("plans")
          .insert({ title: patch.title, notes: patch.notes, status: "open", project_goal_id: patch.projectGoalId || null, ...placement, ...schedule })
          .select("*").single();
        if (error) throw error;
        planWriteVersion.current += 1;
        if (data) setPlans((p) => [...p, data as Plan]);
      }

      // Delete from source table + update local state arrays
      if (editType === "task") await deleteTask(id);
      if (editType === "plan") {
        try {
          await deletePlan(id);
        } catch (error) {
          window.alert(`The new item was created. Deletion of the original plan could not be confirmed. ${plannerSaveMessage(error)}`);
        }
      }
      if (editType === "focus") await deleteFocus(id);

      setEditOpen(false);
      return;
    }

    if (editType === "task") {
      const project_goal_id = patch.projectGoalId ? patch.projectGoalId : null;
      const task = tasks.find((item) => item.id === id) ?? editItem;
      const notes = setTaskDivider(patch.notes, hasTaskDivider(task.notes));
      const update = supabase.from("tasks").update({ title: patch.title, notes, project_goal_id, ...placement }).eq("id", id);
      const match = task.notes === null ? update.is("notes", null) : update.eq("notes", task.notes);
      const { data, error } = await match.select("id").maybeSingle();
      if (error) throw error;
      if (!data) {
        void fetchAll();
        throw new Error("This task changed while it was open. Try saving again.");
      }
      setTasks((p) => p.map((t) => (t.id === id ? { ...t, title: patch.title, notes, project_goal_id, ...placement } : t)));
      setEditOpen(false);
      return;
    }

    if (editType === "focus") {
      const project_goal_id = patch.projectGoalId ? patch.projectGoalId : null;
      const { error } = await supabase.from("focuses").update({ title: patch.title, notes: patch.notes, project_goal_id, ...placement }).eq("id", id);
      if (error) throw error;
      setFocuses((p) => p.map((f) => (f.id === id ? ({ ...f, title: patch.title, notes: patch.notes, project_goal_id, ...placement } as Focus) : f)));
      setEditOpen(false);
      return;
    }

    const plan = editItem as Plan;
    const startDate = placement.scheduled_for;
    const endDate = startDate ? patch.planEndDate || null : null;
    const startTime = startDate ? patch.planStartTime || "" : "";
    const endTime = startDate ? patch.planEndTime || "" : "";
    const scheduleChanged = startDate !== plan.scheduled_for || endDate !== plan.end_date
      || startTime !== planClockTime(plan.starts_at) || endTime !== planClockTime(plan.ends_at);
    const schedule = scheduleChanged ? planScheduleFields(startDate, endDate, startTime, endTime, plan) : {};
    const { data, error } = await supabase.from("plans")
      .update({ title: patch.title, notes: patch.notes, project_goal_id: patch.projectGoalId || null, ...placement, ...schedule })
      .eq("id", id).select("*").single();
    if (error) throw error;
    planWriteVersion.current += 1;
    setPlans((previous) => previous.map((item) => item.id === id ? data as Plan : item));
    setEditOpen(false);
  }

  async function deleteEditItem() {
    if (!editItem) return;
    const id = (editItem as any).id as string;
    if (editType === "task") await deleteTask(id);
    if (editType === "plan") await deletePlan(id);
    if (editType === "focus") await deleteFocus(id);
    setEditOpen(false);
  }

  async function archiveEditedFocus() {
    if (!editItem || editType !== "focus") return;
    const id = (editItem as any).id as string;
    const { error } = await supabase.from("focuses").update({ status: "archived" }).eq("id", id);
    if (error) return console.error(error);
    setFocuses((p) => p.filter((f) => f.id !== id));
    setEditOpen(false);
  }

  return (
    <main className="h-full w-full max-w-full overflow-y-auto px-4 pt-2 pb-[calc(100px+env(safe-area-inset-bottom))] sm:mx-auto sm:max-w-[1600px] lg:px-6 md:overflow-hidden md:flex md:flex-col md:pb-3">
      {!authChecked ? (
        <div className="mt-3 text-sm text-neutral-400">Loading…</div>
      ) : !authReady ? (
        <div className="mt-3 text-sm text-neutral-400">Redirecting…</div>
      ) : loading ? (
        <div className="mt-3 text-sm text-neutral-400">Loading…</div>
      ) : (
        <>
          <div className="mt-0 grid min-w-0 gap-3 md:flex-shrink md:min-h-0 md:grid-cols-3 md:grid-rows-2 md:flex-[0_0_65%] md:items-stretch lg:gap-4">
            {/* Parking + Content stacked (right column on desktop) */}
            <section
              className={clsx(
                "order-1 min-w-0 rounded-2xl border border-neutral-800 bg-neutral-900 shadow-sm md:order-none md:col-start-3 md:row-start-1 md:h-full md:overflow-y-auto md:overscroll-contain",
                parkingOpen ? "px-3 pt-2 pb-3" : "p-2"
              )}
            >
              <div className="flex min-w-0 gap-1.5 overflow-x-auto">
                {([
                  ["thisWeek", `This Week (${drawerLists.thisWeek.task.length + drawerLists.thisWeek.plan.length + drawerLists.thisWeek.focus.length + drawerLists.thisWeek.content.length + drawerLists.thisWeek.session.length})`],
                  ["thisWeekend", `This Weekend (${drawerLists.thisWeekend.task.length + drawerLists.thisWeekend.plan.length + drawerLists.thisWeekend.focus.length + drawerLists.thisWeekend.content.length + drawerLists.thisWeekend.session.length})`],
                  ["nextWeek", `Next Week (${drawerLists.nextWeek.task.length + drawerLists.nextWeek.plan.length + drawerLists.nextWeek.focus.length + drawerLists.nextWeek.content.length + drawerLists.nextWeek.session.length})`],
                  ["nextWeekend", `Next Weekend (${drawerLists.nextWeekend.task.length + drawerLists.nextWeekend.plan.length + drawerLists.nextWeekend.focus.length + drawerLists.nextWeekend.content.length + drawerLists.nextWeekend.session.length})`],
                  ["open", `Open (${drawerLists.open.task.length + drawerLists.open.plan.length + drawerLists.open.focus.length})`],
                ] as const).map(([k, label]) => {
                  const active = parkingOpen && drawerWindow === k;
                  return (
                    <button
                      key={k}
                      onClick={() => {
                        const next = k as DrawerWindow;
                        // If already open and they tap the same tab, collapse.
                        if (parkingOpen && drawerWindow === next) {
                          setParkingOpen(false);
                          return;
                        }
                        // Otherwise ensure it's open and switch to the tapped tab.
                        setParkingOpen(true);
                        setDrawerWindow(next);
                      }}
                      className={clsx(
                        "whitespace-nowrap rounded-lg border px-2 py-1 text-xs font-semibold",
                        active
                          ? "border-neutral-200 bg-neutral-100 text-neutral-900"
                          : "border-neutral-800 bg-neutral-950 text-neutral-200"
                      )}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              {parkingOpen && (
                <>
                  <div className="mt-1.5">
                    <div className="mb-2 hidden gap-2 sm:mb-2 sm:gap-2 group-focus-within:flex" />
                    <div className="group">
                      <div className={clsx("mb-2 gap-2", activeInlineAddKey === "drawer" ? "flex" : "hidden group-focus-within:flex")}>
                        {([
                          ["task", "Task"],
                          ["plan", "Plan"],
                          ["focus", "Intention"],
                        ] as const).map(([k, label]) => (
                          <button
                            key={k}
                            type="button"
                            onPointerDown={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              if (e.pointerType === "touch") return;
                              chooseDrawerDraftType(k as ItemType);
                            }}
                            onTouchStart={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              chooseDrawerDraftType(k as ItemType);
                            }}
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                            }}
                            className={clsx(
                              "rounded-xl border px-3 py-1.5 text-xs font-semibold",
                              drawerType === k
                                ? "border-neutral-200 bg-neutral-100 text-neutral-900"
                                : "border-neutral-800 bg-neutral-950 text-neutral-200"
                            )}
                          >
                            {label}
                          </button>
                        ))}
                      </div>

                      <div className="flex gap-2">
                        <input
                          value={drawerDraft}
                          onFocus={() => setActiveInlineAddKey("drawer")}
                          onChange={(e) => setDrawerDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addDrawer();
                            }
                          }}
                          placeholder="Add…"
                          className="w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2 text-[16px] text-neutral-100 placeholder:text-neutral-500 outline-none sm:text-sm"
                        />

                        <button
                          type="button"
                          onPointerDown={(e) => {
                            // Prevent the input from blurring first (which collapses the type chips)
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          onMouseDown={(e) => {
                            // Extra safety for desktop browsers
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            addDrawer();
                          }}
                          className="rounded-xl bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-900 active:scale-[0.99]"
                        >
                          Add
                        </button>
                      </div>
                    </div>
                  </div>
                  {/* Plans (italic, unboxed) */}
                  {drawerLists[drawerWindow].plan.length > 0 ? (
                    <div className="mt-3 space-y-1">
                      {drawerLists[drawerWindow].plan.map((p) => (
                        <PlanLine
                          key={p.id}
                          compact
                          plan={p}
                          moveTargets={moveTargets}
                          onMove={(id, v) => moveItem("plan", id, v)}
                          onEdit={(x) => openEdit("plan", x)}
                        />
                      ))}
                    </div>
                  ) : null}

                  {/* Focuses + Tasks (boxed) */}
                  <div
                    className={clsx(
                      "mt-3 overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950/20",
                      drawerLists[drawerWindow].plan.length > 0 ? "" : ""
                    )}
                  >
                    {drawerLists[drawerWindow].focus.map((f) => (
                      <FocusFloat
                        key={f.id}
                        focus={f}
                        moveTargets={moveTargets}
                        onMove={(id, v) => moveItem("focus", id, v)}
                        onEdit={(x) => openEdit("focus", x)}
                        showDragHandle={true}
                        isDragging={draggedItemId === f.id}
                        isDropTarget={dropTargetId === f.id && draggedItemId !== f.id}
                        dropPosition={dropTargetId === f.id ? dropPosition : null}
                        onDragStart={(id) => {
                          setDraggedItemId(id);
                          setDraggedItemType("focus");
                        }}
                        onDragEnd={() => {
                          setDraggedItemId(null);
                          setDraggedItemType(null);
                          setDropTargetId(null);
                          setDropPosition(null);
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDropTargetId(f.id);
                          const rect = e.currentTarget.getBoundingClientRect();
                          const midpoint = rect.top + rect.height / 2;
                          setDropPosition(e.clientY < midpoint ? "above" : "below");
                        }}
                        onDrop={() => {
                          if (draggedItemId && draggedItemType === "focus" && dropPosition) {
                            reorderItems("focus", draggedItemId, f.id, { window: drawerWindow }, dropPosition);
                          }
                        }}
                        onTouchDragStart={(id) => {
                          setDraggedItemId(id);
                          setDraggedItemType("focus");
                          setIsTouchDragging(true);
                          touchDragContextRef.current = { type: "focus", context: { window: drawerWindow } };
                        }}
                      />
                    ))}

                    {drawerLists[drawerWindow].task.map((t) => (
                      <TaskRow
                        key={t.id}
                        task={t}
                        moveTargets={moveTargets}
                        onMove={(id, v) => moveItem("task", id, v)}
                        onToggleDone={toggleTaskDone}
                        onEdit={(x) => openEdit("task", x)}
                        showDragHandle={true}
                        isDragging={draggedItemId === t.id}
                        isDropTarget={dropTargetId === t.id && draggedItemId !== t.id}
                        dropPosition={dropTargetId === t.id ? dropPosition : null}
                        onDragStart={(id) => {
                          setDraggedItemId(id);
                          setDraggedItemType("task");
                        }}
                        onDragEnd={() => {
                          setDraggedItemId(null);
                          setDraggedItemType(null);
                          setDropTargetId(null);
                          setDropPosition(null);
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDropTargetId(t.id);
                          const rect = e.currentTarget.getBoundingClientRect();
                          const midpoint = rect.top + rect.height / 2;
                          setDropPosition(e.clientY < midpoint ? "above" : "below");
                        }}
                        onDrop={() => {
                          if (draggedItemId && draggedItemType === "task" && dropPosition) {
                            reorderItems("task", draggedItemId, t.id, { window: drawerWindow }, dropPosition);
                          }
                        }}
                        onTouchDragStart={(id) => {
                          setDraggedItemId(id);
                          setDraggedItemType("task");
                          setIsTouchDragging(true);
                          touchDragContextRef.current = { type: "task", context: { window: drawerWindow } };
                        }}
                      />
                    ))}

                    {/* Content items in parking lot (one-offs) */}
                    {drawerLists[drawerWindow].content.length > 0 && (
                      <>
                        <div className="mx-3 my-2 h-px bg-neutral-700/50" />
                        {drawerLists[drawerWindow].content.map((item) => (
                          <ContentRow
                            key={`content-${item.id}`}
                            title={item.title}
                            isDone={item.status === "done"}
                            onToggleDone={() => toggleContentItemDone(item.id)}
                            currentValue={`P|${item.window_kind}|${item.window_start}`}
                            onMove={(v) => scheduleContentItem(item.id, v)}
                            moveTargets={moveTargets}
                          />
                        ))}
                      </>
                    )}

                    {/* Content sessions in parking lot (ongoing items and movies) */}
                    {drawerLists[drawerWindow].session.length > 0 && (
                      <>
                        {drawerLists[drawerWindow].content.length === 0 && (
                          <div className="mx-3 my-2 h-px bg-neutral-700/50" />
                        )}
                        {drawerLists[drawerWindow].session.map((session) => (
                          <ContentRow
                            key={`session-${session.id}`}
                            title={getSessionTitle(session)}
                            isDone={session.status === "done"}
                            onToggleDone={() => toggleContentSessionDone(session.id)}
                            currentValue={`P|${session.window_kind}|${session.window_start}`}
                            onMove={(v) => {
                              if (v === "none") {
                                unscheduleContent(session.content_item_id ?? "", true, session.id);
                              } else {
                                rescheduleContentSession(session.id, v);
                              }
                            }}
                            moveTargets={moveTargets}
                          />
                        ))}
                      </>
                    )}

                    {drawerLists[drawerWindow].focus.length + drawerLists[drawerWindow].task.length + drawerLists[drawerWindow].content.length + drawerLists[drawerWindow].session.length === 0 &&
                      drawerLists[drawerWindow].plan.length === 0 && (
                        <div className="px-3 py-2 text-sm text-neutral-500">Empty.</div>
                      )}
                  </div>
                </>
              )}
            </section>

            {/* Content */}
            {/* Content (stacked below parking on desktop) */}
            <section
  className={clsx(
    "order-2 min-w-0 rounded-2xl border border-neutral-800 bg-neutral-900 shadow-sm md:order-none md:col-start-3 md:row-start-2 md:h-full md:overflow-y-auto md:overscroll-contain",
    contentOpen ? "px-3 pt-2 pb-3" : "p-2"
  )}
>
<div className="flex min-w-0 gap-1.5 overflow-x-auto">                {([
                  ["movies", "Movies"],
                  ["cook", "Cook"],
                  ["watch", "Watch"],
                  ["listen", "Listen"],
                  ["read", "Read"],
                  ["city", "City"],
                ] as const).map(([k, label]) => {
                  // Use new content system count
                  const count = k === "movies" ? movieItems.length : (contentItemsByCategory[k]?.length ?? 0);
                  // active only if contentOpen and contentTab match
                  const active = contentOpen && contentTab === k;
                  return (
                    <button
                      key={k}
                      type="button"
                      onClick={() => handleContentTabClick(k as ContentTab)}
                      className={clsx(
                        "shrink-0 rounded-lg border px-2 py-1 text-xs font-semibold",
                        active
                          ? "border-neutral-200 bg-neutral-100 text-neutral-900"
                          : "border-neutral-800 bg-neutral-950 text-neutral-200"
                      )}
                    >
                      {label}{count ? ` (${count})` : ""}
                    </button>
                  );
                })}
              </div>

              {contentOpen && (
                <>
                  {contentTab !== "movies" && (
                    <div className="mt-1.5 space-y-2">
                      <div className="flex items-center gap-2">
                        <input
                          value={contentDraft}
                          onChange={(e) => setContentDraft(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") {
                              e.preventDefault();
                              addNewContentItem();
                            }
                          }}
                          placeholder="Add…"
                          className="h-10 w-full flex-1 rounded-xl border border-neutral-800 bg-neutral-950 px-3 text-[16px] text-neutral-100 placeholder:text-neutral-500 outline-none sm:text-sm"
                        />
                        <button
                          type="button"
                          onClick={() => setContentDraftOngoing((v) => !v)}
                          className={clsx(
                            "grid h-10 w-10 shrink-0 place-items-center rounded-xl border active:scale-[0.99]",
                            contentDraftOngoing
                              ? "border-emerald-400/70 bg-emerald-300 text-neutral-900"
                              : "border-neutral-800 bg-neutral-950 text-neutral-200"
                          )}
                          aria-label="Ongoing"
                          aria-pressed={contentDraftOngoing}
                          title="Ongoing"
                        >
                          <span className="rotate-90">↻</span>
                        </button>
                        <button
                          type="button"
                          onClick={addNewContentItem}
                          className="shrink-0 rounded-xl bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-900 active:scale-[0.99]"
                        >
                          Add
                        </button>
                      </div>
                    </div>
                  )}
                  <div className="mt-3 overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950/25">
                    {contentTab === "movies" ? (
                      movieItems.length === 0 ? (
                        <div className="px-3 py-3 text-xs text-neutral-400">No items yet.</div>
                      ) : (
                        <div className="divide-y divide-neutral-800/60">
                          {movieItems.map((m) => {
                            const showDropdown = movieDropdownId === m.id;
                            return (
                              <div key={m.id}>
                                <div
                                  className="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-neutral-800/30 transition"
                                  onClick={() => setMovieDropdownId(showDropdown ? null : m.id)}
                                >
                                  <div className="min-w-0 flex-1 truncate text-sm text-neutral-200">{m.title}</div>
                                  <div className="flex items-center gap-0.5 shrink-0">
                                    <button
                                      type="button"
                                      aria-label="Move up"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        moveMoviePriority(m.id, "up");
                                      }}
                                      className="h-5 w-5 rounded border border-neutral-700 bg-neutral-800/50 grid place-items-center text-[10px] text-neutral-300 hover:bg-neutral-700/50 active:scale-[0.98] transition"
                                    >
                                      ▲
                                    </button>
                                    <button
                                      type="button"
                                      aria-label="Move down"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        moveMoviePriority(m.id, "down");
                                      }}
                                      className="h-5 w-5 rounded border border-neutral-700 bg-neutral-800/50 grid place-items-center text-[10px] text-neutral-300 hover:bg-neutral-700/50 active:scale-[0.98] transition"
                                    >
                                      ▼
                                    </button>
                                    <button
                                      type="button"
                                      aria-label="Mark watched"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openWatchedModal(m.id);
                                      }}
                                      className="h-5 w-5 rounded border border-neutral-700 bg-neutral-800/50 grid place-items-center text-[10px] text-neutral-300 hover:bg-neutral-700/50 active:scale-[0.98] transition"
                                    >
                                      ✓
                                    </button>
                                  </div>
                                </div>
                                {showDropdown && (
                                  <div className="px-3 pb-2">
                                    <MoveSelect
                                      value="none"
                                      onChange={(v) => {
                                        setMovieDropdownId(null);
                                        if (v === "none") return;
                                        // Pass full target value - scheduleMovie handles parsing
                                        scheduleMovie(m.id, v);
                                      }}
                                      moveTargets={moveTargets}
                                    />
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )
                    ) : currentTabContentItems.length === 0 ? (
                      <div className="px-3 py-3 text-xs text-neutral-400">No items yet.</div>
                    ) : (
                      <div className="divide-y divide-neutral-800/60">
                        {currentTabContentItems.map((item) => (
                          <ContentTabItem
                            key={item.id}
                            item={item}
                            moveTargets={moveTargets}
                            onSchedule={(targetValue) => scheduleContentItem(item.id, targetValue)}
                            onToggleDone={() => toggleContentItemDone(item.id)}
                            onEdit={() => setEditingContentItem(item)}
                            onDelete={() => deleteContentItem(item.id)}
                            onDragStart={() => setContentDragId(item.id)}
                            onDragEnd={() => {
                              setContentDragId(null);
                              setContentDropTargetId(null);
                              setContentDropPosition(null);
                            }}
                            onDragOver={(e) => {
                              e.preventDefault();
                              setContentDropTargetId(item.id);
                              const rect = e.currentTarget.getBoundingClientRect();
                              const midpoint = rect.top + rect.height / 2;
                              setContentDropPosition(e.clientY < midpoint ? "above" : "below");
                            }}
                            onDrop={() => {
                              if (contentDragId && contentDropPosition && contentDragId !== item.id) {
                                reorderContentItems(contentDragId, item.id, contentDropPosition);
                              }
                            }}
                            onTouchDragStart={() => {
                              setDraggedItemId(item.id);
                              setIsTouchDragging(true);
                              touchDragContextRef.current = { type: "content", context: { contentTab } };
                            }}
                            isDragging={contentDragId === item.id || draggedItemId === item.id}
                            isDropTarget={(contentDropTargetId === item.id && contentDragId !== item.id) || (dropTargetId === item.id && draggedItemId !== item.id)}
                            dropPosition={contentDropTargetId === item.id ? contentDropPosition : (dropTargetId === item.id ? dropPosition : null)}
                          />
                        ))}
                      </div>
                    )}
                  </div>
                </>
              )}
            </section>

            {/* Today */}
            <section
              className={clsx(
                "order-2 min-w-0 rounded-2xl border border-neutral-800 p-4 shadow-sm md:order-none md:col-start-1 md:row-start-1 md:row-span-2 md:h-full md:overflow-y-auto md:overscroll-contain",
                (days[0].getDay() === 0 || days[0].getDay() === 6 || (plansByDay[todayIso] ?? []).some((p) => p.day_off)) ? "bg-neutral-800" : "bg-neutral-900"
              )}
            >
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setScheduleViewDate(todayIso)}
                  className="shrink-0 text-left"
                >
                  <div className="text-lg font-semibold">Today</div>
                  <div className="mt-0.5 text-xs text-neutral-400">{fmtMonthDay(days[0])}</div>
                </button>
                <NotesButton
                  hasNotes={!!dayNotes[toISODate(days[0])]}
                  onClick={() => setNotesModalDate(toISODate(days[0]))}
                />
                {weatherButton(todayIso)}
              </div>

    {/* Habit chips (Today only) */}
              <div className="relative flex flex-1 flex-wrap justify-end gap-1">
                {trichFeedback && (
                  <div
                    key={trichFeedback.token}
                    aria-live="polite"
                    className="pointer-events-none absolute right-0 top-12 z-20 rounded-2xl border-2 border-red-400/80 bg-red-950/95 px-5 py-3 text-lg font-black text-red-100 shadow-xl shadow-red-950/40 sm:px-4 sm:py-2 sm:text-base"
                  >
                    {trichFeedback.label}: {trichFeedback.count}
                  </div>
                )}
                {([
                  ["T1", 1, trichTodayCounts.t1],
                  ["T2", 2, trichTodayCounts.t2],
                ] as const).map(([label, trichType, count]) => (
                  <button
                    key={label}
                    type="button"
                    onClick={() => logTrichPull(trichType)}
                    aria-label={`Log ${label} pull`}
                    title={`Log ${label} pull`}
                    className={clsx(
                      "grid h-9 min-w-[34px] shrink-0 place-items-center rounded-xl border px-2 text-xs font-semibold tracking-wide sm:px-3",
                      count === 0
                        ? "border-emerald-400/70 bg-emerald-300 text-neutral-900"
                        : "border-neutral-800 bg-neutral-950 text-neutral-200"
                    )}
                  >
                    {label}
                  </button>
                ))}
                {habits.map((h) => {
                  const label = (h.short_label && h.short_label.trim()) ? h.short_label.trim() : h.name.slice(0, 3).toUpperCase();
                  if (label.toUpperCase() === "W") return null;
                  const isGym = label === "GYM";
                  const done = isGym ? gymDoneToday : habitDoneIds.has(h.id);

                  if (isGym) {
                    return (
                      <div
                        key={h.id}
                        className={clsx(
                          "grid h-9 min-w-[34px] place-items-center rounded-xl border px-2 text-xs font-semibold tracking-wide sm:px-3",
                          done
                            ? "border-emerald-400/70 bg-emerald-300 text-neutral-900"
                            : "border-neutral-800 bg-neutral-950 text-neutral-200"
                        )}
                        aria-label={h.name}
                        title={h.name}
                      >
                        {label}
                      </div>
                    );
                  }

                  return (
                    <button
                      key={h.id}
                      type="button"
                      onPointerDown={(e) => {
                        // prevent text selection on long press
                        e.preventDefault();
                      }}
                      onClick={() => toggleHabitDone(h.id)}
                      className={clsx(
                        "grid h-9 min-w-[34px] place-items-center rounded-xl border px-2 text-xs font-semibold tracking-wide sm:px-3",
                        done
                          ? "border-emerald-400/70 bg-emerald-300 text-neutral-900"
                          : "border-neutral-800 bg-neutral-950 text-neutral-200"
                      )}
                      aria-label={h.name}
                      title={h.name}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Inline add */}
            <div className="mt-3 group">
              <div className={clsx("mb-2 gap-2", activeInlineAddKey === `day:${todayIso}` ? "flex" : "hidden group-focus-within:flex")}>
                {([
                  ["task", "Task"],
                  ["plan", "Plan"],
                  ["focus", "Intention"],
                ] as const).map(([k, label]) => (
                  <button
                    key={k}
                    type="button"
                    onPointerDown={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (e.pointerType === "touch") return;
                      chooseDayDraftType(todayIso, k as ItemType);
                    }}
                    onTouchStart={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      chooseDayDraftType(todayIso, k as ItemType);
                    }}
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                    }}
                    className={clsx(
                      "rounded-xl border px-3 py-1.5 text-xs font-semibold",
                      (draftTypeByDay[todayIso] ?? "task") === k
                        ? "border-neutral-200 bg-neutral-100 text-neutral-900"
                        : "border-neutral-800 bg-neutral-950 text-neutral-200"
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="flex gap-2">
                <input
                  value={draftByDay[todayIso]?.[(draftTypeByDay[todayIso] ?? "task") as ItemType] ?? ""}
                  onFocus={() => {
                    setActiveInlineAddKey(`day:${todayIso}`);
                    ensureDayDraft(todayIso);
                  }}
                  onChange={(e) => {
                    ensureDayDraft(todayIso);
                    const type = (draftTypeByDay[todayIso] ?? "task") as ItemType;
                    setDraftByDay((prev) => ({
                      ...prev,
                      [todayIso]: { ...(prev[todayIso] ?? { task: "", plan: "", focus: "" }), [type]: e.target.value },
                    }));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      addInline(todayIso);
                    }
                  }}
                  placeholder="Add…"
                  className="w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2 text-[16px] text-neutral-100 placeholder:text-neutral-500 outline-none sm:text-sm"
                />

                <button
                  type="button"
                  onPointerDown={(e) => {
                    // Prevent the input from blurring first (which collapses the type chips)
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onMouseDown={(e) => {
                    // Extra safety for desktop browsers
                    e.preventDefault();
                    e.stopPropagation();
                  }}
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    addInline(todayIso);
                  }}
                  className="rounded-xl bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-900 active:scale-[0.99]"
                >
                  Add
                </button>
              </div>
            </div>

            {/* Plans */}
            <PlanBand
              items={plansByDay[todayIso] ?? []}
              moveTargets={moveTargets}
              onMove={(id, v) => moveItem("plan", id, v)}
              onEdit={(p) => openEdit("plan", p)}
            />

            {/* Focuses */}
            {(focusesByDay[todayIso] ?? []).length ? (
              <div className={clsx("mt-3", "overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950/20")}>
                {(focusesByDay[todayIso] ?? []).map((f) => (
                  <FocusRow
                    key={f.id}
                    focus={f}
                    moveTargets={moveTargets}
                    onMove={(id, v) => moveItem("focus", id, v)}
                    onEdit={(x) => openEdit("focus", x)}
                    showDragHandle={true}
                    isDragging={draggedItemId === f.id}
                    isDropTarget={dropTargetId === f.id && draggedItemId !== f.id}
                    dropPosition={dropTargetId === f.id ? dropPosition : null}
                    onDragStart={(id) => {
                      setDraggedItemId(id);
                      setDraggedItemType("focus");
                    }}
                    onDragEnd={() => {
                      setDraggedItemId(null);
                      setDraggedItemType(null);
                      setDropTargetId(null);
                      setDropPosition(null);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDropTargetId(f.id);
                      const rect = e.currentTarget.getBoundingClientRect();
                      const midpoint = rect.top + rect.height / 2;
                      setDropPosition(e.clientY < midpoint ? "above" : "below");
                    }}
                    onDrop={() => {
                      if (draggedItemId && draggedItemType === "focus" && dropPosition) {
                        reorderItems("focus", draggedItemId, f.id, { date: todayIso }, dropPosition);
                      }
                    }}
                    onTouchDragStart={(id) => {
                      setDraggedItemId(id);
                      setDraggedItemType("focus");
                      setIsTouchDragging(true);
                      touchDragContextRef.current = { type: "focus", context: { date: todayIso } };
                    }}
                  />
                ))}
              </div>
            ) : null}

            {/* Tasks */}
            <div className="mt-4">
              {overdueTasks.length > 0 && (
                <div className="mt-2">
                  <div className="text-xs font-semibold text-red-300">Overdue</div>
                  <div className="mt-2 overflow-hidden rounded-xl border border-red-900/50 bg-red-950/10">
                    {overdueTasks.map((t) => (
                      <TaskRow key={t.id} task={t} moveTargets={moveTargets} onMove={(id, v) => moveItem("task", id, v)} onToggleDone={toggleTaskDone} onEdit={(t) => openEdit("task", t)} tone="overdue" />
                    ))}
                  </div>
                </div>
              )}
              <div className="mt-2 overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950/20">
                {(tasksByDay[todayIso] ?? []).map((t, index) => (
                  <TaskRow
                    key={t.id}
                    task={t}
                    divider={taskDivider(t, index)}
                    moveTargets={moveTargets}
                    onMove={(id, v) => moveItem("task", id, v)}
                    onToggleDone={toggleTaskDone}
                    onEdit={(t) => openEdit("task", t)}
                    showDragHandle={true}
                    isDragging={draggedItemId === t.id}
                    isDropTarget={dropTargetId === t.id && draggedItemId !== t.id}
                    dropPosition={dropTargetId === t.id ? dropPosition : null}
                    onDragStart={(id) => {
                      setDraggedItemId(id);
                      setDraggedItemType("task");
                    }}
                    onDragEnd={() => {
                      setDraggedItemId(null);
                      setDraggedItemType(null);
                      setDropTargetId(null);
                      setDropPosition(null);
                    }}
                    onDragOver={(e) => {
                      e.preventDefault();
                      setDropTargetId(t.id);
                      const rect = e.currentTarget.getBoundingClientRect();
                      const midpoint = rect.top + rect.height / 2;
                      setDropPosition(e.clientY < midpoint ? "above" : "below");
                    }}
                    onDrop={() => {
                      if (draggedItemId && draggedItemType === "task" && dropPosition) {
                        reorderItems("task", draggedItemId, t.id, { date: todayIso }, dropPosition);
                      }
                    }}
                    onTouchDragStart={(id) => {
                      setDraggedItemId(id);
                      setDraggedItemType("task");
                      setIsTouchDragging(true);
                      touchDragContextRef.current = { type: "task", context: { date: todayIso } };
                    }}
                  />
                ))}
              </div>
            </div>

            {/* Content section (scheduled one-offs and sessions) */}
            {(unifiedContentByDay[todayIso] ?? []).length > 0 && (
              <div className="mt-4">
                <div className="mb-2 h-px bg-neutral-700/50" />
                <div className="overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950/20 divide-y divide-neutral-800/60">
                  {(unifiedContentByDay[todayIso] ?? []).map((entry) =>
                    entry.kind === "item" ? (
                      <ContentRow
                        key={`content-${entry.item.id}`}
                        itemId={entry.item.id}
                        contentType="item"
                        title={entry.item.title}
                        isDone={entry.item.status === "done"}
                        onToggleDone={() => toggleScheduledContentDone(entry.item.id)}
                        currentValue={`D|${entry.item.scheduled_for}`}
                        onMove={(v) => {
                          scheduleContentItem(entry.item.id, v);
                        }}
                        moveTargets={moveTargets}
                        showDragHandle={true}
                        isDragging={draggedItemId === entry.item.id}
                        isDropTarget={dropTargetId === entry.item.id && draggedItemId !== entry.item.id}
                        dropPosition={dropTargetId === entry.item.id ? dropPosition : null}
                        onDragStart={() => {
                          setDraggedItemId(entry.item.id);
                          touchDragContextRef.current = { type: "dayContent", context: { date: todayIso }, itemType: "item" };
                        }}
                        onDragEnd={() => {
                          setDraggedItemId(null);
                          setDropTargetId(null);
                          setDropTargetContentType(null);
                          setDropPosition(null);
                          touchDragContextRef.current = null;
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDropTargetId(entry.item.id);
                          setDropTargetContentType("item");
                          const rect = e.currentTarget.getBoundingClientRect();
                          const midpoint = rect.top + rect.height / 2;
                          setDropPosition(e.clientY < midpoint ? "above" : "below");
                        }}
                        onDrop={() => {
                          if (draggedItemId && dropPosition && draggedItemId !== entry.item.id && touchDragContextRef.current?.itemType) {
                            reorderDayContent(draggedItemId, touchDragContextRef.current.itemType, entry.item.id, "item", todayIso, dropPosition);
                          }
                        }}
                        onTouchDragStart={() => {
                          setDraggedItemId(entry.item.id);
                          setIsTouchDragging(true);
                          touchDragContextRef.current = { type: "dayContent", context: { date: todayIso }, itemType: "item" };
                        }}
                        onEdit={() => setEditingContentItem(entry.item)}
                        onDelete={() => deleteContentItem(entry.item.id)}
                      />
                    ) : (
                      <ContentRow
                        key={`session-${entry.session.id}`}
                        itemId={entry.session.id}
                        contentType="session"
                        title={getSessionTitle(entry.session)}
                        isDone={entry.session.status === "done"}
                        onToggleDone={() => toggleContentSessionDone(entry.session.id)}
                        currentValue={`D|${entry.session.scheduled_for}`}
                        onMove={(v) => {
                          if (v === "none") {
                            unscheduleContent(entry.session.content_item_id ?? "", true, entry.session.id);
                          } else {
                            rescheduleContentSession(entry.session.id, v);
                          }
                        }}
                        moveTargets={moveTargets}
                        showDragHandle={true}
                        isDragging={draggedItemId === entry.session.id}
                        isDropTarget={dropTargetId === entry.session.id && draggedItemId !== entry.session.id}
                        dropPosition={dropTargetId === entry.session.id ? dropPosition : null}
                        onDragStart={() => {
                          setDraggedItemId(entry.session.id);
                          touchDragContextRef.current = { type: "dayContent", context: { date: todayIso }, itemType: "session" };
                        }}
                        onDragEnd={() => {
                          setDraggedItemId(null);
                          setDropTargetId(null);
                          setDropTargetContentType(null);
                          setDropPosition(null);
                          touchDragContextRef.current = null;
                        }}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDropTargetId(entry.session.id);
                          setDropTargetContentType("session");
                          const rect = e.currentTarget.getBoundingClientRect();
                          const midpoint = rect.top + rect.height / 2;
                          setDropPosition(e.clientY < midpoint ? "above" : "below");
                        }}
                        onDrop={() => {
                          if (draggedItemId && dropPosition && draggedItemId !== entry.session.id && touchDragContextRef.current?.itemType) {
                            reorderDayContent(draggedItemId, touchDragContextRef.current.itemType, entry.session.id, "session", todayIso, dropPosition);
                          }
                        }}
                        onTouchDragStart={() => {
                          setDraggedItemId(entry.session.id);
                          setIsTouchDragging(true);
                          touchDragContextRef.current = { type: "dayContent", context: { date: todayIso }, itemType: "session" };
                        }}
                        onEdit={() => {
                          // For sessions, find the underlying content item to edit
                          if (entry.session.content_item_id) {
                            const item = contentItems.find((i) => i.id === entry.session.content_item_id);
                            if (item) setEditingContentItem(item);
                          }
                        }}
                        onDelete={() => {
                          if (entry.session.content_item_id) {
                            deleteContentItem(entry.session.content_item_id);
                          }
                        }}
                      />
                    )
                  )}
                </div>
              </div>
            )}
            </section>

            {/* Tomorrow */}
            {(() => {
              const tomorrowDay = days[1];
              const tomorrowIso = toISODate(tomorrowDay);
              const tomorrowPlans = plansByDay[tomorrowIso] ?? [];
              const tomorrowTasks = tasksByDay[tomorrowIso] ?? [];
              const tomorrowFocus = focusesByDay[tomorrowIso] ?? [];
              const tomorrowIsWeekend = tomorrowDay.getDay() === 0 || tomorrowDay.getDay() === 6;
              const tomorrowIsDayOff = tomorrowPlans.some((p) => p.day_off);

              return (
                <section
                  className={clsx(
                    "order-3 min-w-0 rounded-2xl border border-neutral-800 p-4 shadow-sm md:order-none md:col-start-2 md:row-start-1 md:row-span-2 md:h-full md:overflow-y-auto md:overscroll-contain",
                    (tomorrowIsWeekend || tomorrowIsDayOff) ? "bg-neutral-800" : "bg-neutral-900"
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setScheduleViewDate(tomorrowIso)}
                        className="shrink-0 text-left"
                      >
                        <div className="text-lg font-semibold">Tomorrow</div>
                        <div className="mt-0.5 text-xs text-neutral-400">{fmtMonthDay(tomorrowDay)}</div>
                      </button>
                      <NotesButton
                        hasNotes={!!dayNotes[tomorrowIso]}
                        onClick={() => setNotesModalDate(tomorrowIso)}
                      />
                      {weatherButton(tomorrowIso)}
                    </div>
                  </div>

                  {/* Inline add */}
                  <div className="mt-3 group">
                    <div className={clsx("mb-2 gap-2", activeInlineAddKey === `day:${tomorrowIso}` ? "flex" : "hidden group-focus-within:flex")}>
                      {([
                        ["task", "Task"],
                        ["plan", "Plan"],
                        ["focus", "Intention"],
                      ] as const).map(([k, label]) => (
                        <button
                          key={k}
                          type="button"
                          onPointerDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            if (e.pointerType === "touch") return;
                            chooseDayDraftType(tomorrowIso, k as ItemType);
                          }}
                          onTouchStart={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            chooseDayDraftType(tomorrowIso, k as ItemType);
                          }}
                          onClick={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          className={clsx(
                            "rounded-xl border px-3 py-1.5 text-xs font-semibold",
                            (draftTypeByDay[tomorrowIso] ?? "task") === k
                              ? "border-neutral-200 bg-neutral-100 text-neutral-900"
                              : "border-neutral-800 bg-neutral-950 text-neutral-200"
                          )}
                        >
                          {label}
                        </button>
                      ))}
                    </div>

                    <div className="flex gap-2">
                      <input
                        value={draftByDay[tomorrowIso]?.[(draftTypeByDay[tomorrowIso] ?? "task") as ItemType] ?? ""}
                        onFocus={() => {
                          setActiveInlineAddKey(`day:${tomorrowIso}`);
                          ensureDayDraft(tomorrowIso);
                        }}
                        onChange={(e) => {
                          ensureDayDraft(tomorrowIso);
                          const type = (draftTypeByDay[tomorrowIso] ?? "task") as ItemType;
                          setDraftByDay((prev) => ({
                            ...prev,
                            [tomorrowIso]: { ...(prev[tomorrowIso] ?? { task: "", plan: "", focus: "" }), [type]: e.target.value },
                          }));
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            addInline(tomorrowIso);
                          }
                        }}
                        placeholder="Add…"
                        className="w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2 text-[16px] text-neutral-100 placeholder:text-neutral-500 outline-none sm:text-sm"
                      />

                      <button
                        type="button"
                        onPointerDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                        }}
                        onMouseDown={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                        }}
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          addInline(tomorrowIso);
                        }}
                        className="rounded-xl bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-900 active:scale-[0.99]"
                      >
                        Add
                      </button>
                    </div>
                  </div>

                  {/* Plans */}
                  <PlanBand
                    items={tomorrowPlans}
                    moveTargets={moveTargets}
                    onMove={(id, v) => moveItem("plan", id, v)}
                    onEdit={(p) => openEdit("plan", p)}
                  />

                  {/* Focuses */}
                  {tomorrowFocus.length ? (
                    <div className={clsx("mt-3", "overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950/20")}>
                      {tomorrowFocus.map((f) => (
                        <FocusRow
                          key={f.id}
                          focus={f}
                          moveTargets={moveTargets}
                          onMove={(id, v) => moveItem("focus", id, v)}
                          onEdit={(x) => openEdit("focus", x)}
                          showDragHandle={true}
                          isDragging={draggedItemId === f.id}
                          isDropTarget={dropTargetId === f.id && draggedItemId !== f.id}
                          dropPosition={dropTargetId === f.id ? dropPosition : null}
                          onDragStart={(id) => {
                            setDraggedItemId(id);
                            setDraggedItemType("focus");
                          }}
                          onDragEnd={() => {
                            setDraggedItemId(null);
                            setDraggedItemType(null);
                            setDropTargetId(null);
                            setDropPosition(null);
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            setDropTargetId(f.id);
                            const rect = e.currentTarget.getBoundingClientRect();
                            const midpoint = rect.top + rect.height / 2;
                            setDropPosition(e.clientY < midpoint ? "above" : "below");
                          }}
                          onDrop={() => {
                            if (draggedItemId && draggedItemType === "focus" && dropPosition) {
                              reorderItems("focus", draggedItemId, f.id, { date: tomorrowIso }, dropPosition);
                            }
                          }}
                          onTouchDragStart={(id) => {
                            setDraggedItemId(id);
                            setDraggedItemType("focus");
                            setIsTouchDragging(true);
                            touchDragContextRef.current = { type: "focus", context: { date: tomorrowIso } };
                          }}
                        />
                      ))}
                    </div>
                  ) : null}

                  {/* Tasks */}
                  <div className="mt-4">
                    <div className="mt-2 overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950/20">
                      {tomorrowTasks.map((t, index) => (
                        <TaskRow
                          key={t.id}
                          task={t}
                          divider={taskDivider(t, index)}
                          moveTargets={moveTargets}
                          onMove={(id, v) => moveItem("task", id, v)}
                          onToggleDone={toggleTaskDone}
                          onEdit={(t) => openEdit("task", t)}
                          showDragHandle={true}
                          isDragging={draggedItemId === t.id}
                          isDropTarget={dropTargetId === t.id && draggedItemId !== t.id}
                          dropPosition={dropTargetId === t.id ? dropPosition : null}
                          onDragStart={(id) => {
                            setDraggedItemId(id);
                            setDraggedItemType("task");
                          }}
                          onDragEnd={() => {
                            setDraggedItemId(null);
                            setDraggedItemType(null);
                            setDropTargetId(null);
                            setDropPosition(null);
                          }}
                          onDragOver={(e) => {
                            e.preventDefault();
                            setDropTargetId(t.id);
                            const rect = e.currentTarget.getBoundingClientRect();
                            const midpoint = rect.top + rect.height / 2;
                            setDropPosition(e.clientY < midpoint ? "above" : "below");
                          }}
                          onDrop={() => {
                            if (draggedItemId && draggedItemType === "task" && dropPosition) {
                              reorderItems("task", draggedItemId, t.id, { date: tomorrowIso }, dropPosition);
                            }
                          }}
                          onTouchDragStart={(id) => {
                            setDraggedItemId(id);
                            setDraggedItemType("task");
                            setIsTouchDragging(true);
                            touchDragContextRef.current = { type: "task", context: { date: tomorrowIso } };
                          }}
                        />
                      ))}
                    </div>
                  </div>

                  {/* Content section (scheduled one-offs and sessions) */}
                  {(unifiedContentByDay[tomorrowIso] ?? []).length > 0 && (
                    <div className="mt-4">
                      <div className="mb-2 h-px bg-neutral-700/50" />
                      <div className="overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950/20 divide-y divide-neutral-800/60">
                        {(unifiedContentByDay[tomorrowIso] ?? []).map((entry) =>
                          entry.kind === "item" ? (
                            <ContentRow
                              key={`content-${entry.item.id}`}
                              itemId={entry.item.id}
                              contentType="item"
                              title={entry.item.title}
                              isDone={entry.item.status === "done"}
                              onToggleDone={() => toggleScheduledContentDone(entry.item.id)}
                              currentValue={`D|${entry.item.scheduled_for}`}
                              onMove={(v) => {
                                scheduleContentItem(entry.item.id, v);
                              }}
                              moveTargets={moveTargets}
                              showDragHandle={true}
                              isDragging={draggedItemId === entry.item.id}
                              isDropTarget={dropTargetId === entry.item.id && draggedItemId !== entry.item.id}
                              dropPosition={dropTargetId === entry.item.id ? dropPosition : null}
                              onDragStart={() => {
                                setDraggedItemId(entry.item.id);
                                touchDragContextRef.current = { type: "dayContent", context: { date: tomorrowIso }, itemType: "item" };
                              }}
                              onDragEnd={() => {
                                setDraggedItemId(null);
                                setDropTargetId(null);
                                setDropTargetContentType(null);
                                setDropPosition(null);
                                touchDragContextRef.current = null;
                              }}
                              onDragOver={(e) => {
                                e.preventDefault();
                                setDropTargetId(entry.item.id);
                                setDropTargetContentType("item");
                                const rect = e.currentTarget.getBoundingClientRect();
                                const midpoint = rect.top + rect.height / 2;
                                setDropPosition(e.clientY < midpoint ? "above" : "below");
                              }}
                              onDrop={() => {
                                if (draggedItemId && dropPosition && draggedItemId !== entry.item.id && touchDragContextRef.current?.itemType) {
                                  reorderDayContent(draggedItemId, touchDragContextRef.current.itemType, entry.item.id, "item", tomorrowIso, dropPosition);
                                }
                              }}
                              onTouchDragStart={() => {
                                setDraggedItemId(entry.item.id);
                                setIsTouchDragging(true);
                                touchDragContextRef.current = { type: "dayContent", context: { date: tomorrowIso }, itemType: "item" };
                              }}
                              onEdit={() => setEditingContentItem(entry.item)}
                            />
                          ) : (
                            <ContentRow
                              key={`session-${entry.session.id}`}
                              itemId={entry.session.id}
                              contentType="session"
                              title={getSessionTitle(entry.session)}
                              isDone={entry.session.status === "done"}
                              onToggleDone={() => toggleContentSessionDone(entry.session.id)}
                              currentValue={`D|${entry.session.scheduled_for}`}
                              onMove={(v) => {
                                if (v === "none") {
                                  unscheduleContent(entry.session.content_item_id ?? "", true, entry.session.id);
                                } else {
                                  rescheduleContentSession(entry.session.id, v);
                                }
                              }}
                              moveTargets={moveTargets}
                              showDragHandle={true}
                              isDragging={draggedItemId === entry.session.id}
                              isDropTarget={dropTargetId === entry.session.id && draggedItemId !== entry.session.id}
                              dropPosition={dropTargetId === entry.session.id ? dropPosition : null}
                              onDragStart={() => {
                                setDraggedItemId(entry.session.id);
                                touchDragContextRef.current = { type: "dayContent", context: { date: tomorrowIso }, itemType: "session" };
                              }}
                              onDragEnd={() => {
                                setDraggedItemId(null);
                                setDropTargetId(null);
                                setDropTargetContentType(null);
                                setDropPosition(null);
                                touchDragContextRef.current = null;
                              }}
                              onDragOver={(e) => {
                                e.preventDefault();
                                setDropTargetId(entry.session.id);
                                setDropTargetContentType("session");
                                const rect = e.currentTarget.getBoundingClientRect();
                                const midpoint = rect.top + rect.height / 2;
                                setDropPosition(e.clientY < midpoint ? "above" : "below");
                              }}
                              onDrop={() => {
                                if (draggedItemId && dropPosition && draggedItemId !== entry.session.id && touchDragContextRef.current?.itemType) {
                                  reorderDayContent(draggedItemId, touchDragContextRef.current.itemType, entry.session.id, "session", tomorrowIso, dropPosition);
                                }
                              }}
                              onTouchDragStart={() => {
                                setDraggedItemId(entry.session.id);
                                setIsTouchDragging(true);
                                touchDragContextRef.current = { type: "dayContent", context: { date: tomorrowIso }, itemType: "session" };
                              }}
                              onEdit={() => {
                                if (entry.session.content_item_id) {
                                  const item = contentItems.find((i) => i.id === entry.session.content_item_id);
                                  if (item) setEditingContentItem(item);
                                }
                              }}
                              onDelete={() => {
                                if (entry.session.content_item_id) {
                                  deleteContentItem(entry.session.content_item_id);
                                }
                              }}
                            />
                          )
                        )}
                      </div>
                    </div>
                  )}
                </section>
              );
            })()}
          </div>

          {/* Next 5 days */}
          <div className="mt-3 flex flex-col gap-3 md:flex-[1_1_0%] md:min-h-0 md:overflow-hidden md:flex-row md:flex-nowrap md:items-stretch lg:gap-4">
            {days.slice(2).map((d, i) => {
              const iso = toISODate(d);
              const label = fmtDayLabel(d, i + 2);
              const isOpen = openDayIso === iso;
              const isAnotherOpen = Boolean(bottomOpenIso && bottomOpenIso !== iso);

              const isWeekend = d.getDay() === 0 || d.getDay() === 6;
              const prevDay = days[i + 1]; // i+1 because we sliced from index 2
              const afterSunday = prevDay.getDay() === 0;

              const dayPlans = plansByDay[iso] ?? [];
              const dayTasks = tasksByDay[iso] ?? [];
              const dayFocus = focusesByDay[iso] ?? [];

              return (
                <Fragment key={iso}>
                  <section
                    className={clsx(
                      "rounded-2xl border border-neutral-800 p-4 shadow-sm md:min-w-0 md:overflow-y-auto md:h-full",
                      // Flex sizing on desktop/iPad: open card grows, others shrink slightly
                      isOpen ? "md:flex-[2]" : isAnotherOpen ? "md:flex-[0.85]" : "md:flex-1",
                      (isWeekend || dayPlans.some((p) => p.day_off)) ? "bg-neutral-800" : "bg-neutral-900"
                    )}
                  >
                  <div className="flex w-full items-center justify-between">
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setScheduleViewDate(iso)}
                        className="text-left"
                      >
                        <div className="font-semibold">{label}</div>
                        <div className="mt-0.5 text-xs text-neutral-400">
                          {fmtMonthDay(d)}
                        </div>
                      </button>
                      <NotesButton
                        hasNotes={!!dayNotes[iso]}
                        onClick={() => setNotesModalDate(iso)}
                      />
                      {weatherButton(iso)}
                    </div>
                    <button
                      onClick={() => {
                        ensureDayDraft(iso);
                        setOpenDayIso((cur) => (cur === iso ? null : iso));
                      }}
                      className="text-sm text-neutral-400"
                    >
                      {isOpen ? "–" : "+"}
                    </button>
                  </div>

                  {isOpen ? (
                    <>
                      <div className="mt-3 group">
                        <div className={clsx("mb-2 gap-2", activeInlineAddKey === `day:${iso}` ? "flex" : "hidden group-focus-within:flex")}>
                          {([
                            ["task", "Task"],
                            ["plan", "Plan"],
                            ["focus", "Intention"],
                          ] as const).map(([k, label]) => (
                            <button
                              key={k}
                              type="button"
                              onPointerDown={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                if (e.pointerType === "touch") return;
                                chooseDayDraftType(iso, k as ItemType);
                              }}
                              onTouchStart={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                                chooseDayDraftType(iso, k as ItemType);
                              }}
                              onClick={(e) => {
                                e.preventDefault();
                                e.stopPropagation();
                              }}
                              className={clsx(
                                "rounded-xl border px-3 py-1.5 text-xs font-semibold",
                                (draftTypeByDay[iso] ?? "task") === k
                                  ? "border-neutral-200 bg-neutral-100 text-neutral-900"
                                  : "border-neutral-800 bg-neutral-950 text-neutral-200"
                              )}
                            >
                              {label}
                            </button>
                          ))}
                        </div>

                        <div className="flex gap-2">
                          <input
                            value={draftByDay[iso]?.[(draftTypeByDay[iso] ?? "task") as ItemType] ?? ""}
                            onFocus={() => {
                              setActiveInlineAddKey(`day:${iso}`);
                              ensureDayDraft(iso);
                            }}
                            onChange={(e) => {
                              const type = (draftTypeByDay[iso] ?? "task") as ItemType;
                              setDraftByDay((prev) => ({
                                ...prev,
                                [iso]: { ...(prev[iso] ?? { task: "", plan: "", focus: "" }), [type]: e.target.value },
                              }));
                            }}
                            onKeyDown={(e) => {
                              if (e.key === "Enter") {
                                e.preventDefault();
                                addInline(iso);
                              }
                            }}
                            placeholder="Add…"
                            className="w-full rounded-xl border border-neutral-800 bg-neutral-950 px-3 py-2 text-[16px] text-neutral-100 placeholder:text-neutral-500 outline-none sm:text-sm"
                          />

                          <button
                            type="button"
                            onPointerDown={(e) => {
                              // Prevent the input from blurring first (which collapses the type chips)
                              e.preventDefault();
                              e.stopPropagation();
                            }}
                            onMouseDown={(e) => {
                              // Extra safety for desktop browsers
                              e.preventDefault();
                              e.stopPropagation();
                            }}
                            onClick={(e) => {
                              e.preventDefault();
                              e.stopPropagation();
                              addInline(iso);
                            }}
                            className="rounded-xl bg-neutral-100 px-4 py-2 text-sm font-semibold text-neutral-900 active:scale-[0.99]"
                          >
                            Add
                          </button>
                        </div>
                      </div>

                      {/* Plans */}
                      <PlanBand
                        compact={isMdUp}
                        items={dayPlans}
                        moveTargets={moveTargets}
                        onMove={(id, v) => moveItem("plan", id, v)}
                        onEdit={(p) => openEdit("plan", p)}
                      />

                      {/* Focuses */}
                      {dayFocus.length ? (
                        <div
                          className={clsx(
                            isMdUp ? "mt-2" : "mt-3",
                            "overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950/20"
                          )}
                        >
                          {dayFocus.map((f) => (
                            <FocusRow
                              compact={isMdUp}
                              key={f.id}
                              focus={f}
                              moveTargets={moveTargets}
                              onMove={(id, v) => moveItem("focus", id, v)}
                              onEdit={(x) => openEdit("focus", x)}
                              showDragHandle={true}
                              isDragging={draggedItemId === f.id}
                              isDropTarget={dropTargetId === f.id && draggedItemId !== f.id}
                              dropPosition={dropTargetId === f.id ? dropPosition : null}
                              onDragStart={(id) => {
                                setDraggedItemId(id);
                                setDraggedItemType("focus");
                              }}
                              onDragEnd={() => {
                                setDraggedItemId(null);
                                setDraggedItemType(null);
                                setDropTargetId(null);
                                setDropPosition(null);
                              }}
                              onDragOver={(e) => {
                                e.preventDefault();
                                setDropTargetId(f.id);
                                const rect = e.currentTarget.getBoundingClientRect();
                                const midpoint = rect.top + rect.height / 2;
                                setDropPosition(e.clientY < midpoint ? "above" : "below");
                              }}
                              onDrop={() => {
                                if (draggedItemId && draggedItemType === "focus" && dropPosition) {
                                  reorderItems("focus", draggedItemId, f.id, { date: iso }, dropPosition);
                                }
                              }}
                              onTouchDragStart={(id) => {
                                setDraggedItemId(id);
                                setDraggedItemType("focus");
                                setIsTouchDragging(true);
                                touchDragContextRef.current = { type: "focus", context: { date: iso } };
                              }}
                            />
                          ))}
                        </div>
                      ) : null}

                      <div className="mt-4">
                        <div className="mt-2 overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950/20">
                          {dayTasks.map((t, index) => (
                            <TaskRow
                              compact={isMdUp}
                              key={t.id}
                              task={t}
                              divider={taskDivider(t, index)}
                              moveTargets={moveTargets}
                              onMove={(id, v) => moveItem("task", id, v)}
                              onToggleDone={toggleTaskDone}
                              onEdit={(t) => openEdit("task", t)}
                              showDragHandle={true}
                              isDragging={draggedItemId === t.id}
                              isDropTarget={dropTargetId === t.id && draggedItemId !== t.id}
                              dropPosition={dropTargetId === t.id ? dropPosition : null}
                              onDragStart={(id) => {
                                setDraggedItemId(id);
                                setDraggedItemType("task");
                              }}
                              onDragEnd={() => {
                                setDraggedItemId(null);
                                setDraggedItemType(null);
                                setDropTargetId(null);
                                setDropPosition(null);
                              }}
                              onDragOver={(e) => {
                                e.preventDefault();
                                setDropTargetId(t.id);
                                const rect = e.currentTarget.getBoundingClientRect();
                                const midpoint = rect.top + rect.height / 2;
                                setDropPosition(e.clientY < midpoint ? "above" : "below");
                              }}
                              onDrop={() => {
                                if (draggedItemId && draggedItemType === "task" && dropPosition) {
                                  reorderItems("task", draggedItemId, t.id, { date: iso }, dropPosition);
                                }
                              }}
                              onTouchDragStart={(id) => {
                                setDraggedItemId(id);
                                setDraggedItemType("task");
                                setIsTouchDragging(true);
                                touchDragContextRef.current = { type: "task", context: { date: iso } };
                              }}
                            />
                          ))}
                        </div>
                      </div>

                      {/* Content section (scheduled one-offs and sessions) */}
                      {(unifiedContentByDay[iso] ?? []).length > 0 && (
                        <div className="mt-4">
                          <div className="mb-2 h-px bg-neutral-700/50" />
                          <div className="overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950/20 divide-y divide-neutral-800/60">
                            {(unifiedContentByDay[iso] ?? []).map((entry) =>
                              entry.kind === "item" ? (
                                <ContentRow
                                  key={`content-${entry.item.id}`}
                                  itemId={entry.item.id}
                                  contentType="item"
                                  compact={isMdUp}
                                  title={entry.item.title}
                                  isDone={entry.item.status === "done"}
                                  onToggleDone={() => toggleScheduledContentDone(entry.item.id)}
                                  currentValue={`D|${entry.item.scheduled_for}`}
                                  onMove={(v) => {
                                    scheduleContentItem(entry.item.id, v);
                                  }}
                                  moveTargets={moveTargets}
                                  showDragHandle={true}
                                  isDragging={draggedItemId === entry.item.id}
                                  isDropTarget={dropTargetId === entry.item.id && draggedItemId !== entry.item.id}
                                  dropPosition={dropTargetId === entry.item.id ? dropPosition : null}
                                  onDragStart={() => {
                                    setDraggedItemId(entry.item.id);
                                    touchDragContextRef.current = { type: "dayContent", context: { date: iso }, itemType: "item" };
                                  }}
                                  onDragEnd={() => {
                                    setDraggedItemId(null);
                                    setDropTargetId(null);
                                    setDropTargetContentType(null);
                                    setDropPosition(null);
                                    touchDragContextRef.current = null;
                                  }}
                                  onDragOver={(e) => {
                                    e.preventDefault();
                                    setDropTargetId(entry.item.id);
                                    setDropTargetContentType("item");
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    const midpoint = rect.top + rect.height / 2;
                                    setDropPosition(e.clientY < midpoint ? "above" : "below");
                                  }}
                                  onDrop={() => {
                                    if (draggedItemId && dropPosition && draggedItemId !== entry.item.id && touchDragContextRef.current?.itemType) {
                                      reorderDayContent(draggedItemId, touchDragContextRef.current.itemType, entry.item.id, "item", iso, dropPosition);
                                    }
                                  }}
                                  onTouchDragStart={() => {
                                    setDraggedItemId(entry.item.id);
                                    setIsTouchDragging(true);
                                    touchDragContextRef.current = { type: "dayContent", context: { date: iso }, itemType: "item" };
                                  }}
                                  onEdit={() => setEditingContentItem(entry.item)}
                                />
                              ) : (
                                <ContentRow
                                  key={`session-${entry.session.id}`}
                                  itemId={entry.session.id}
                                  contentType="session"
                                  compact={isMdUp}
                                  title={getSessionTitle(entry.session)}
                                  isDone={entry.session.status === "done"}
                                  onToggleDone={() => toggleContentSessionDone(entry.session.id)}
                                  currentValue={`D|${entry.session.scheduled_for}`}
                                  onMove={(v) => {
                                    if (v === "none") {
                                      unscheduleContent(entry.session.content_item_id ?? "", true, entry.session.id);
                                    } else {
                                      rescheduleContentSession(entry.session.id, v);
                                    }
                                  }}
                                  moveTargets={moveTargets}
                                  showDragHandle={true}
                                  isDragging={draggedItemId === entry.session.id}
                                  isDropTarget={dropTargetId === entry.session.id && draggedItemId !== entry.session.id}
                                  dropPosition={dropTargetId === entry.session.id ? dropPosition : null}
                                  onDragStart={() => {
                                    setDraggedItemId(entry.session.id);
                                    touchDragContextRef.current = { type: "dayContent", context: { date: iso }, itemType: "session" };
                                  }}
                                  onDragEnd={() => {
                                    setDraggedItemId(null);
                                    setDropTargetId(null);
                                    setDropTargetContentType(null);
                                    setDropPosition(null);
                                    touchDragContextRef.current = null;
                                  }}
                                  onDragOver={(e) => {
                                    e.preventDefault();
                                    setDropTargetId(entry.session.id);
                                    setDropTargetContentType("session");
                                    const rect = e.currentTarget.getBoundingClientRect();
                                    const midpoint = rect.top + rect.height / 2;
                                    setDropPosition(e.clientY < midpoint ? "above" : "below");
                                  }}
                                  onDrop={() => {
                                    if (draggedItemId && dropPosition && draggedItemId !== entry.session.id && touchDragContextRef.current?.itemType) {
                                      reorderDayContent(draggedItemId, touchDragContextRef.current.itemType, entry.session.id, "session", iso, dropPosition);
                                    }
                                  }}
                                  onTouchDragStart={() => {
                                    setDraggedItemId(entry.session.id);
                                    setIsTouchDragging(true);
                                    touchDragContextRef.current = { type: "dayContent", context: { date: iso }, itemType: "session" };
                                  }}
                                  onEdit={() => {
                                    if (entry.session.content_item_id) {
                                      const item = contentItems.find((i) => i.id === entry.session.content_item_id);
                                      if (item) setEditingContentItem(item);
                                    }
                                  }}
                                  onDelete={() => {
                                    if (entry.session.content_item_id) {
                                      deleteContentItem(entry.session.content_item_id);
                                    }
                                  }}
                                />
                              )
                            )}
                          </div>
                        </div>
                      )}
                    </>
                  ) : (
                    <>
                      {/* Plans */}
                      <PlanBand
                        compact
                        items={dayPlans}
                        moveTargets={moveTargets}
                        onMove={(id, v) => moveItem("plan", id, v)}
                        onEdit={(p) => openEdit("plan", p)}
                      />

                      {/* Focuses */}
                      {dayFocus.length ? (
                        <div className={clsx("mt-3", "overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950/20")}>
                          {dayFocus.map((f) => (
                            <FocusRow
                              compact
                              key={f.id}
                              focus={f}
                              moveTargets={moveTargets}
                              onMove={(id, v) => moveItem("focus", id, v)}
                              onEdit={(x) => openEdit("focus", x)}
                            />
                          ))}
                        </div>
                      ) : null}

                      {/* Tasks */}
                      <div className={clsx("mt-3", "overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950/20")}>
                        {dayTasks.map((t, index) => (
                          <TaskRow
                            compact
                            key={t.id}
                            task={t}
                            divider={taskDivider(t, index)}
                            moveTargets={moveTargets}
                            onMove={(id, v) => moveItem("task", id, v)}
                            onToggleDone={toggleTaskDone}
                            onEdit={(t) => openEdit("task", t)}
                          />
                        ))}
                      </div>

                      {/* Content section (collapsed view) */}
                      {((scheduledContentByDay[iso] ?? []).length > 0 || (contentSessionsByDay[iso] ?? []).length > 0) && (
                        <div className="mt-3">
                          <div className="mb-2 h-px bg-neutral-700/50" />
                          <div className="overflow-hidden rounded-xl border border-neutral-800 bg-neutral-950/20">
                            {(scheduledContentByDay[iso] ?? []).map((item) => (
                              <ContentRow
                                key={`content-${item.id}`}
                                compact
                                title={item.title}
                                isDone={item.status === "done"}
                                onToggleDone={() => toggleScheduledContentDone(item.id)}
                              />
                            ))}
                            {(contentSessionsByDay[iso] ?? []).map((session) => (
                              <ContentRow
                                key={`session-${session.id}`}
                                compact
                                title={getSessionTitle(session)}
                                isDone={session.status === "done"}
                                onToggleDone={() => toggleContentSessionDone(session.id)}
                              />
                            ))}
                          </div>
                        </div>
                      )}
                    </>
                  )}
                  </section>
                </Fragment>
              );
            })}
          </div>
        </>
      )}

      {/* Floating add */}
      {dividerError && (
        <div role="alert" className="fixed bottom-[calc(80px+env(safe-area-inset-bottom))] left-4 right-20 z-[55] flex w-fit max-w-[calc(100%-6rem)] items-center gap-2 rounded-lg border border-neutral-700 bg-neutral-900 px-3 py-2 text-sm text-neutral-100 shadow-lg">
          {dividerError}
          <button type="button" aria-label="Dismiss" onClick={() => setDividerError("")} className="px-1 text-lg leading-none">{"\u00D7"}</button>
        </div>
      )}
      <button
        onClick={() => setAddDefaultDate(toISODate(plannerTodayDate()))}
        className="fixed bottom-[calc(72px+env(safe-area-inset-bottom))] right-4 z-[55] h-12 w-12 rounded-full border border-neutral-800 bg-neutral-100 text-xl font-semibold text-neutral-900 shadow-lg active:scale-[0.98]"
        aria-label="Add"
        title="Add"
      >
        +
      </button>

      {addDefaultDate && (
        <AddSheet
          onClose={() => setAddDefaultDate(null)}
          defaultDate={addDefaultDate}
          projectGoals={projectGoals}
          onCreate={createItem}
        />
      )}

      <EditSheet
        open={editOpen}
        item={editItem}
        itemType={editType}
        onClose={() => setEditOpen(false)}
        moveTargets={moveTargets}
        projectGoals={projectGoals}
        onSave={saveEdit}
        onDelete={deleteEditItem}
        onArchiveFocus={archiveEditedFocus}
      />

      {forecast?.appleAttribution && <footer className="text-center"><Attribution forecast={forecast} /></footer>}
      {forecast && weatherIndex >= 0 && <DayDetail planner forecast={forecast} day={weatherIndex}
        today={weatherDates.indexOf(plannerDate(forecast.current.time))}
        onSelect={time => setWeatherDay(weatherDates[forecast.daily.time.indexOf(time)])}
        onClose={() => setWeatherDay(null)} />}
      {weatherDay && !forecast && <div className="fixed bottom-24 left-1/2 z-50 flex -translate-x-1/2 items-center gap-3 rounded-xl bg-neutral-800 px-4 py-2 text-sm" role="status">
        {weatherFailed ? "Forecast unavailable." : "Loading forecast…"}
        {weatherFailed && <button onClick={retryWeather}>Retry</button>}
        <button aria-label="Dismiss weather status" onClick={() => setWeatherDay(null)}>×</button>
      </div>}
      {notesModalDate && (
        <NotesModal
          key={notesModalDate}
          date={notesModalDate}
          dateLabel={notesModalDate === todayIso ? "Today" : fromISODate(notesModalDate).toLocaleDateString("en-US", { weekday: "long", month: "short", day: "numeric" })}
          initialNotes={dayNotes[notesModalDate] ?? ""}
          onSaved={updateDayNotes}
          onClose={() => setNotesModalDate(null)}
        />
      )}

      {scheduleViewDate && <DayScheduleView
        key={scheduleViewDate}
        layer="z-[100]"
        date={scheduleViewDate}
        dateLabel={(() => {
          if (scheduleViewDate === todayIso) return 'Today';
          if (scheduleViewDate === toISODate(days[1])) return 'Tomorrow';
          return fmtDayLabel(fromISODate(scheduleViewDate), days.findIndex(d => toISODate(d) === scheduleViewDate));
        })()}
        items={scheduleItems}
        plans={plans}
        onClose={() => { setScheduleViewDate(null); setScheduleItems([]); }}
        onCreateItem={createScheduleItem}
        onUpdateItem={updateScheduleItem}
        onDeleteItem={deleteScheduleItem}
        onUpdatePlanTime={async (id, endsAtTime) => {
          const plan = plans.find((item) => item.id === id);
          if (!plan?.starts_at || !plan.scheduled_for) return;
          try {
            const times = resizePlanEnd(plan, endsAtTime);
            const { data, error } = await supabase.from("plans").update(times)
              .eq("id", id).eq("scheduled_for", plan.scheduled_for).eq("starts_at", plan.starts_at)
              .select("starts_at,ends_at").single();
            if (error) throw error;
            planWriteVersion.current += 1;
            setPlans((previous) => previous.map((item) => item.id === id ? { ...item, ...data } : item));
          } catch (error) {
            window.alert(`Could not change the end time. ${plannerSaveMessage(error)}`);
          }
        }}
      />}

      {/* Movie Watched Modal */}
      {watchingMovieId ? (
        <div className="fixed inset-0 z-50 grid place-items-center px-5">
          <div
            className="absolute inset-0 bg-black/70"
            onClick={closeWatchedModal}
          />
          <div className="relative w-full max-w-md rounded-2xl border border-neutral-700 bg-neutral-950 p-4 shadow-2xl">
            <div className="text-lg font-semibold mb-1">Mark watched</div>
            <div className="text-sm text-neutral-400 mb-4 truncate">
              {movieItems.find((m) => m.id === watchingMovieId)?.title ?? movieLookup.get(watchingMovieId) ?? ""}
            </div>

            <label className="block text-xs text-neutral-400 mb-1">Watched date</label>
            <input
              type="date"
              value={watchedDate}
              onChange={(e) => setWatchedDate(e.target.value)}
              className="w-full rounded-xl border border-neutral-700 bg-neutral-800/50 px-3 py-2 text-neutral-100 outline-none"
            />

            <label className="mt-4 block text-xs text-neutral-400 mb-1">Notes</label>
            <textarea
              value={watchedNote}
              onChange={(e) => setWatchedNote(e.target.value)}
              rows={3}
              className="w-full resize-none rounded-xl border border-neutral-700 bg-neutral-800/50 px-3 py-2 text-neutral-100 outline-none"
            />

            <div className="mt-4 flex gap-2">
              <button
                type="button"
                onClick={closeWatchedModal}
                className="h-11 flex-1 rounded-xl border border-neutral-700 bg-neutral-800/50 text-neutral-100 font-semibold hover:bg-neutral-700/50 transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={confirmMarkWatched}
                className="h-11 flex-1 rounded-xl bg-white text-black font-semibold hover:bg-neutral-100 transition"
              >
                Save
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Content Item Edit Modal */}
      {editingContentItem && (
        <div className="fixed inset-0 z-50 grid place-items-center px-5">
          <div
            className="absolute inset-0 bg-black/70"
            onClick={() => setEditingContentItem(null)}
          />
          <div className="relative w-full max-w-md rounded-2xl border border-neutral-700 bg-neutral-950 p-4 shadow-2xl">
            <div className="mb-4 flex items-center justify-between gap-3">
              <div className="text-lg font-semibold">Edit Content Item</div>
              <button
                type="button"
                onClick={() => {
                  updateContentItem(editingContentItem.id, {
                    title: editingContentItem.title,
                    notes: editingContentItem.notes,
                    is_ongoing: editingContentItem.is_ongoing,
                  });
                  setEditingContentItem(null);
                }}
                className="rounded-lg border border-neutral-800 bg-neutral-100 px-3 py-1.5 text-xs font-semibold text-neutral-900 active:scale-[0.99]"
              >
                Save
              </button>
            </div>

            <label className="block text-xs text-neutral-400 mb-1">Title</label>
            <input
              type="text"
              value={editingContentItem.title}
              onChange={(e) => setEditingContentItem({ ...editingContentItem, title: e.target.value })}
              className="h-11 w-full rounded-xl border border-neutral-700 bg-neutral-900 px-3 text-[16px] text-neutral-100 placeholder:text-neutral-500 outline-none mb-4"
            />

            <label className="block text-xs text-neutral-400 mb-1">Notes</label>
            <textarea
              value={editingContentItem.notes ?? ""}
              onChange={(e) => setEditingContentItem({ ...editingContentItem, notes: e.target.value || null })}
              placeholder="Optional notes..."
              className="min-h-[80px] w-full resize-none rounded-xl border border-neutral-700 bg-neutral-900 px-3 py-2 text-[16px] text-neutral-100 placeholder:text-neutral-500 outline-none mb-4"
            />

            <label className="flex items-center gap-2 cursor-pointer mb-4">
              <input
                type="checkbox"
                checked={editingContentItem.is_ongoing}
                onChange={(e) => setEditingContentItem({ ...editingContentItem, is_ongoing: e.target.checked })}
                className="h-4 w-4 rounded border-neutral-700 bg-neutral-950 text-emerald-500 focus:ring-emerald-500"
              />
              <span className="text-sm text-neutral-300">Ongoing</span>
              <span className="text-xs text-neutral-500">(item stays in tab when scheduled)</span>
            </label>

            <div className="flex gap-2">
              <button
                type="button"
                onClick={() => setEditingContentItem(null)}
                className="h-11 flex-1 rounded-xl border border-neutral-700 bg-neutral-800/50 text-neutral-100 font-semibold hover:bg-neutral-700/50 transition"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  if (!confirm("Delete this content item?")) return;
                  deleteContentItem(editingContentItem.id);
                  setEditingContentItem(null);
                }}
                className="h-11 flex-1 rounded-xl border border-red-900/60 bg-red-950/30 text-red-200 font-semibold hover:bg-red-950/50 transition"
              >
                Delete
              </button>
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
