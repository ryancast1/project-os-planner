import { useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import { ranges, type HomeData } from "@/lib/home";
import { chartReadings, type metrics } from "./metrics";
import styles from "./home.module.css";

type Metric = typeof metrics[number];
const highColor = "#ff9874";
const lowColor = "#68c4ff";
const height = 240;

function axis(min: number, max: number, digits: number) {
  const rough = Math.max(10 ** -digits, (max - min) / 5);
  const base = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map(n => n * base).find(n => n >= rough && (digits || Number.isInteger(n))) ?? 10 * base;
  const bottom = Math.floor(min / step) * step - (min === max ? 2 * step : 0);
  const count = Math.max(2, Math.ceil((max - bottom) / step), min === max ? 4 : 0);
  return Array.from({ length: count + 1 }, (_, i) => bottom + i * step);
}

export default function HistoryChart({ data, index, fahrenheit, metric }: {
  data: HomeData; index: number; fahrenheit: boolean; metric: Metric;
}) {
  const container = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(320);
  const [cursor, setCursor] = useState<number>();
  const rows = useMemo(() => chartReadings(data, index, fahrenheit), [data, index, fahrenheit]);
  const hasData = rows.length > 0;
  const { start, end, range, timezone } = data;
  const config = ranges[range];
  const { scale, seconds } = config;
  const daily = scale === "1day";
  const withinDay = scale === "max";
  let label: string = config.label;
  if (data.offset) {
    label = range === "Today" ? "Full day" : "";
    if (withinDay && "hours" in config) label = config.hours + " hours";
  }
  const date = useMemo(() => new Intl.DateTimeFormat("en-US", { timeZone: timezone, month: "short", day: "numeric" }), [timezone]);
  const hour = useMemo(() => new Intl.DateTimeFormat("en-US", { timeZone: timezone, hour: "numeric", minute: "2-digit" }), [timezone]);
  const stamp = (t: number) => date.format(t * 1000) + (daily ? "" : " · " + hour.format(t * 1000));
  const format = (v: number) => v.toFixed(metric.digits) + (index > 1 ? " " : "") + metric.unit;

  useEffect(() => {
    const observer = new ResizeObserver(entries => setWidth(entries[0].contentRect.width));
    if (container.current) observer.observe(container.current);
    return () => observer.disconnect();
  }, [hasData]);

  if (!hasData) return <div className={styles.empty}>No {metric.name.toLowerCase()} readings for this period.</div>;

  const high = rows.reduce((a, b) => a.high >= b.high ? a : b);
  const low = rows.reduce((a, b) => a.low <= b.low ? a : b);
  const ticks = axis(low.low, high.high, metric.digits);
  const left = index === 2 ? 51 : 39;
  const right = width - 12;
  const span = Math.max(end - start, 1);
  const x = (t: number) => left + (t - start) / span * (right - left);
  const y = (v: number) => 12 + (ticks[ticks.length - 1] - v) / (ticks[ticks.length - 1] - ticks[0]) * (height - 24);
  const sections: (typeof rows)[] = [];
  const gaps: [number, number][] = [];
  let previous = start;
  for (const row of rows) {
    if (!sections.length || row.time - previous > seconds * 2.2) sections.push([]);
    if (row.time - previous > seconds * 2.2) gaps.push([previous, row.time]);
    sections[sections.length - 1].push(row);
    previous = row.time;
  }
  if (end - previous > seconds * 2.2) gaps.push([previous, end]);

  const selected = cursor === undefined ? undefined : rows[cursor];
  function inspect(event: PointerEvent<SVGSVGElement>) {
    const pos = event.clientX - event.currentTarget.getBoundingClientRect().left;
    const time = start + (pos - left) / (right - left) * span;
    const nearest = rows.reduce((i, row, j) => Math.abs(row.time - time) < Math.abs(rows[i].time - time) ? j : i, 0);
    setCursor(Math.abs(time - rows[nearest].time) < Math.max(seconds * 2, span * .035) ? nearest : undefined);
  }

  const capacity = Math.max(2, Math.floor((right - left) / (withinDay ? 76 : 72)));
  const tickLimit = range === "6H" ? 6 : range === "7D" ? 7 : 12;
  const tickCount = Math.min(capacity, tickLimit, withinDay ? Math.max(1, Math.floor(span / 60)) : 12);
  const step = withinDay && span / tickCount >= 3600 ? 3600 : 60;
  const timeTicks = Array.from({ length: tickCount + 1 }, (_, i) => {
    const sample = start + span * i / tickCount;
    const t = withinDay && i > 0 && i < tickCount ? Math.round(sample / step) * step : sample;
    const text = withinDay ? hour.format(t * 1000).replace(":00", "") : date.format(t * 1000);
    return { t, text };
  });
  const sampling = daily ? "Daily highs & lows" : withinDay ? "5 min readings" : scale === "1hour" ? "Hourly averages" : "30 min averages";
  const detail = selected && (daily ? format(selected.high) + " / " + format(selected.low) : format(selected.high));
  return <>
    <div className={styles.caption}>
      <span>{label && label + " · "}{sampling}</span>
      {daily && <div className="flex gap-3">
        <span><i style={{ background: highColor }}/>High</span>
        <span><i style={{ background: lowColor }}/>Low</span>
      </div>}
    </div>
    <div ref={container} className={styles.plot}>
      <svg width="100%" height={height + 28} role="slider" tabIndex={0}
        aria-label={metric.name + " history, " + (label || sampling) + ". Use arrow keys to inspect."}
        aria-valuemin={0} aria-valuemax={rows.length - 1} aria-valuenow={selected ? cursor : rows.length - 1}
        aria-valuetext={selected ? stamp(selected.time) + " " + detail : "Latest reading"}
        onPointerDown={inspect} onPointerMove={inspect} onPointerLeave={e => { if (e.pointerType === "mouse") setCursor(undefined); }}
        onPointerCancel={() => setCursor(undefined)} onBlur={() => setCursor(undefined)}
        onKeyDown={e => {
          if (e.key === "Escape") return setCursor(undefined);
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) return;
          e.preventDefault();
          const next = (cursor ?? rows.length - 1) + (e.key === "ArrowLeft" ? -1 : 1);
          setCursor(e.key === "Home" ? 0 : e.key === "End" ? rows.length - 1 : Math.max(0, Math.min(rows.length - 1, next)));
        }}>
        <defs>
          <linearGradient id="area" x1="0" y1="0" x2="0" y2="1">
            <stop stopColor={metric.color} stopOpacity=".24"/>
            <stop offset="1" stopColor={metric.color} stopOpacity=".01"/>
          </linearGradient>
        </defs>
        {ticks.map(v => <g key={v}>
          <line x1={left} x2={right} y1={y(v)} y2={y(v)} stroke="#313943" strokeDasharray="3 4"/>
          <text x={left - 9} y={y(v) + 4} textAnchor="end">{v.toFixed(metric.digits)}</text>
        </g>)}
        {timeTicks.map(({ t, text }, i) => <text key={i} x={i === tickCount ? width - 1 : x(t)}
          y={height + 18} textAnchor={i === tickCount ? "end" : "middle"}>{text}</text>)}
        {gaps.map(([a,b]) => x(b) - x(a) > 96 &&
          <text key={a} x={(x(a) + x(b)) / 2} y={height / 2 - 9} textAnchor="middle">No readings</text>)}
        {sections.map((group, i) => {
          const path = (key: "low" | "high") => "M" + group.map(r => x(r.time).toFixed(2) + " " + y(r[key]).toFixed(2)).join("L");
          const upper = path("high");
          const last = group[group.length - 1];
          return <g key={i} strokeLinejoin="round" strokeLinecap="round">
            {!daily && <path d={upper + "V" + (height - 12) + "H" + x(group[0].time) + "Z"} fill="url(#area)"/>}
            {daily && <path d={path("low")} stroke={lowColor} strokeWidth="2" fill="none"/>}
            <path d={upper} stroke={daily ? highColor : metric.color} strokeWidth="2.2" fill="none"/>
            {(group.length === 1 || i === sections.length - 1) && <>
              <circle cx={x(last.time)} cy={y(last.high)} r="3" fill={daily ? highColor : metric.color}/>
              {daily && <circle cx={x(last.time)} cy={y(last.low)} r="3" fill={lowColor}/>}
            </>}
          </g>;
        })}
        {selected && <g>
          <line x1={x(selected.time)} x2={x(selected.time)} y1="4" y2={height - 6} stroke="#a7b2c1"/>
          <circle cx={x(selected.time)} cy={y(selected.high)} r="5" fill={daily ? highColor : metric.color} stroke="#131820" strokeWidth="2"/>
          {daily && <circle cx={x(selected.time)} cy={y(selected.low)} r="5" fill={lowColor} stroke="#131820" strokeWidth="2"/>}
        </g>}
      </svg>
      {selected && <div className={styles.tooltip} style={{
        left: Math.min(width - 96, Math.max(96, x(selected.time))),
        top: y(selected.high) < 95 ? 157 : 0,
      }}>
        <span>{stamp(selected.time)}</span>
        <strong>{detail}</strong>
      </div>}
    </div>
    <div className={styles.summary}>
      {([["High", high, high.high], ["Low", low, low.low]] as const).map(([title, row, v]) =>
        <div key={title}>
          <span>{title}</span>
          <strong>{format(v)}</strong>
          <span>{withinDay ? hour.format(row.time * 1000) : stamp(row.time)}</span>
        </div>)}
    </div>
  </>;
}
