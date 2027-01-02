import { useEffect, useRef, useState, type ReactNode } from "react";
import Image from "next/image";
import {
  type App,
  categories,
  adjustDuration,
  minSeconds,
  maxSeconds,
  type Assignment,
  createPlacement,
  markets,
  marketFeed,
  radarZoom,
  radarLoop,
  validate,
  type Command,
  type Display,
  type Placement,
  type WindowET,
} from "@/lib/tidbyt/rotation";
import { nflGames, renderPreview } from "./preview";

function GamePicker({
  value,
  change,
}: {
  value: string;
  change: (id: string) => void;
}) {
  const [games, setGames] = useState<{ id: string; label: string }[]>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    nflGames(controller.signal)
      .then(setGames)
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [retry]);
  const expired = value && games && !games.some((g) => g.id === value);
  return (
    <>
      <label>
        Game for NFL and Win Probability
        <select
          value={expired ? "" : value}
          onChange={(e) => change(e.target.value)}
        >
          <option value="">Automatic</option>
          {!games && value && <option value={value}>Saved game</option>}
          {games?.map((g) => (
            <option key={g.id} value={g.id}>
              {g.label}
            </option>
          ))}
        </select>
      </label>
      {failed ? (
        <button
          type="button"
          onClick={() => {
            setFailed(false);
            setRetry((n) => n + 1);
          }}
        >
          Retry loading games
        </button>
      ) : (
        !games && <p className="hint">Loading this week’s games…</p>
      )}
      <p className="hint">
        Automatic shows every live game, or the only game today before and after
        kickoff. A pick takes priority all week and also selects the live
        probability chart. Picks reset with the weekly schedule.
      </p>
    </>
  );
}

type Actions = { send: (cmd: Command) => Promise<void>; close: () => void };

export function Frame({
  blob,
  brightness = 100,
}: {
  blob: Blob;
  brightness?: number;
}) {
  const [url, setUrl] = useState("");
  useEffect(() => {
    const reader = new FileReader();
    reader.onload = () => setUrl(String(reader.result));
    reader.readAsDataURL(blob);
    return () => reader.abort();
  }, [blob]);
  return url ? (
    <Image
      unoptimized
      width={64}
      height={32}
      className="preview"
      alt="64 × 32 app preview"
      src={url}
      style={{ filter: "brightness(" + brightness + "%)" }}
    />
  ) : null;
}

function Modal({
  title,
  close,
  children,
}: {
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog aria-label={title} ref={ref} onCancel={close}>
      <div className="dialog-heading">
        <h2>{title}</h2>
        <button type="button" aria-label="Close" onClick={close}>
          ×
        </button>
      </div>
      {children}
    </dialog>
  );
}
function Times({
  value,
  update,
}: {
  value: WindowET;
  update: (v: WindowET) => void;
}) {
  return (
    <div className="night-times">
      {(["start", "end"] as const).map((k) => (
        <label key={k}>
          {k === "start" ? "Start" : "End"}
          <input
            type="time"
            required
            value={value[k]}
            onChange={(e) => update({ ...value, [k]: e.target.value })}
          />
        </label>
      ))}
    </div>
  );
}
export function DisplayEditor({
  initial,
  send,
  close,
}: Actions & { initial: Display }) {
  const [display, setDisplay] = useState(initial);
  const [status, setStatus] = useState("Changes save automatically.");
  const [error, setError] = useState(false);
  const version = useRef(0);
  const writes = useRef(Promise.resolve());
  function save(d: Display) {
    setDisplay(d);
    setError(false);
    const id = ++version.current;
    setStatus("Saving…");
    writes.current = writes.current
      .then(() => send({ type: "display", display: d }))
      .then(
        () => {
          if (id === version.current) setStatus("Saved to Project OS.");
        },
        (e) => {
          if (id === version.current) {
            setStatus(e.message);
            setError(true);
          }
        },
      );
  }
  return (
    <Modal title="Display" close={close}>
      <form
        id="display-form"
        onSubmit={(e) => {
          e.preventDefault();
          save(display);
        }}
      >
        <label>
          <span className="level">
            Brightness <output>{display.brightness}%</output>
          </span>
          <input
            type="range"
            id="brightness"
            min="1"
            max="100"
            value={display.brightness}
            onChange={(e) =>
              setDisplay({ ...display, brightness: e.target.valueAsNumber })
            }
            onPointerUp={(e) =>
              save({ ...display, brightness: e.currentTarget.valueAsNumber })
            }
            onKeyUp={() => save(display)}
          />
        </label>
        <label>
          Night mode
          <select
            value={display.night}
            onChange={(e) =>
              save({ ...display, night: e.target.value as Display["night"] })
            }
          >
            <option value="disabled">No schedule</option>
            <option value="blank">Screen off</option>
            <option value="clock">Dim clock</option>
          </select>
        </label>
        {display.night !== "disabled" && (
          <Times value={display} update={(t) => save({ ...display, ...t })} />
        )}
        <p className="hint">
          Schedules use New York time.
          {display.night === "clock" &&
            ` The amber clock uses ${Math.min(5, display.brightness)}% brightness.`}
          {display.night !== "disabled" &&
            " Overnight changes can take up to about 3 minutes."}
        </p>
        <p role="status" className={error ? "error" : "hint"}>
          {status}
        </p>
        {error && <button>Retry</button>}
      </form>
    </Modal>
  );
}

export function Editor({
  initial,
  catalog,
  send,
  close,
}: Actions & { initial?: Placement; catalog: App[] }) {
  const [row, setRow] = useState(
    () =>
      initial ??
      createPlacement(catalog.find((app) => app.id === "stocks") ?? catalog[0]),
  );
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [frame, setFrame] = useState<Blob>();
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);
  const s = row.settings;
  const definition = catalog.find((app) => app.id === row.app)!;
  const nfl =
    definition.renderer === "nfl" || definition.renderer === "nfl-probability";
  function update(change: Partial<Placement>) {
    request.current?.abort();
    setFrame(undefined);
    setMessage("");
    setError(false);
    setRow({ ...row, ...change });
  }
  function changeRadar(key: "zoom" | "loop" | "wetOnly", value: string) {
    const settings = { ...s, [key]: value };
    if (key === "wetOnly" && !value) delete settings.wetOnly;
    update({ settings });
    void act("preview", 0, { ...row, settings });
  }
  function stock(market: string, symbol: string) {
    update({
      settings: { market, symbol },
      name: market === "symbol" ? symbol || "Stock" : markets[market],
    });
  }
  async function act(
    kind: "preview" | "save" | "copy" | "remove" | "mute" | "pin",
    minutes = 0,
    previewRow = row,
  ) {
    request.current?.abort();
    setError(false);
    setMessage("");
    const controller = new AbortController();
    request.current = controller;
    try {
      if (kind === "preview" || kind === "save" || kind === "copy")
        validate(previewRow, definition);
      if (kind === "preview") {
        setMessage("Rendering…");
        const preview = await renderPreview(
          previewRow,
          controller.signal,
          definition.version,
        );
        if (!controller.signal.aborted) {
          if (!preview) {
            setFrame(undefined);
            setMessage(
              definition.renderer === "movie-night"
                ? "No movie scheduled for Today. This turn will be skipped."
                : definition.renderer === "radar"
                  ? "No precipitation in this loop. Radar will skip this turn."
                  : "No matching live game. This turn will be skipped.",
            );
            return;
          }
          const { image, rainAt, marketAt, dataAt, timer } = preview;
          setFrame(image);
          const waiting = "Waiting for fresh data. Preview again shortly.";
          const renderer = definition.renderer;
          if (renderer === "dashboard")
            setMessage(
              dataAt
                ? "Private · Station " + new Date(dataAt).toLocaleString()
                : waiting,
            );
          else if (timer)
            setMessage(
              timer === "ready"
                ? "Private · Live timer"
                : "No timed entries yet",
            );
          else if (renderer === "markets")
            setMessage(
              marketAt
                ? "Markets · 10Y / WTI / BTC · Quotes may be delayed"
                : "Waiting for all three quotes. Preview again shortly.",
            );
          else if (marketFeed(renderer, s))
            setMessage(
              marketAt
                ? "Quote · " + new Date(marketAt).toLocaleString()
                : waiting,
            );
          else if (renderer.startsWith("nfl"))
            setMessage("NFL · ESPN · " + preview.seconds + " seconds total");
          else if (renderer === "movie-night") setMessage("Today · Planner");
          else if (renderer === "subway")
            setMessage("72 St & 2 Av · MTA arrival estimates in minutes");
          else if (renderer === "radar")
            setMessage("Times in New York · Cyan marks the latest frame");
          else if (renderer === "pixels") setMessage("64 × 32 WebP");
          else if (renderer === "rain" && s.sample === "Live")
            setMessage(
              rainAt
                ? "Live gauge · " + new Date(rainAt).toLocaleTimeString()
                : waiting,
            );
          else if (renderer === "rain")
            setMessage("Sample data · 64 × 32 WebP");
          else
            setMessage(
              dataAt ? "As of " + new Date(dataAt).toLocaleString() : waiting,
            );
        }
        return;
      }
      setBusy(true);
      if (kind === "remove") await send({ type: kind, id: row.id });
      else if (kind === "pin" || kind === "mute")
        await send({
          type: kind,
          id: row.id,
          until: Date.now() + minutes * 60000,
        });
      else if (kind === "copy")
        await send({
          type: "save",
          copyFrom: row.id,
          row: {
            ...row,
            id: crypto.randomUUID(),
            name: row.name.slice(0, 75) + " copy",
          },
        });
      else await send({ type: "save", row });
      close();
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(true);
        setMessage((e as Error).message);
      }
    } finally {
      setBusy(false);
    }
  }
  const [minutes, setMinutes] = useState(60);
  return (
    <Modal title={initial ? "Edit app" : "Add an app"} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void act("save");
        }}
      >
        <fieldset disabled={busy}>
          <label>
            App
            <select
              value={row.app}
              disabled={!!initial}
              onChange={(e) =>
                update({
                  ...createPlacement(
                    catalog.find((app) => app.id === e.target.value)!,
                  ),
                  seconds: row.seconds,
                  window: row.window,
                })
              }
            >
              {catalog.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Name
            <input
              required
              maxLength={80}
              value={row.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          <label>
            Category
            <select
              value={row.category}
              onChange={(e) =>
                update({ category: e.target.value as Assignment })
              }
            >
              <option value="None">No category</option>
              {categories.map((category) => (
                <option key={category}>{category}</option>
              ))}
            </select>
          </label>
          {definition.renderer === "nfl-week" && (
            <p className="hint">
              The full week, up to four games per page. L means live and F means
              final.
            </p>
          )}
          {definition.renderer === "nfl-probability" && (
            <p className="hint">
              Follows the game picker in NFL. Only live games with a chart play.
            </p>
          )}
          {definition.renderer === "nfl" && (
            <GamePicker
              value={s.game ?? ""}
              change={(game) => update({ settings: game ? { game } : {} })}
            />
          )}
          <label htmlFor="app-seconds">
            {nfl
              ? "Seconds per game"
              : definition.renderer === "nfl-week"
                ? "Seconds per page"
                : "Seconds per screen"}
          </label>
          <div className="seconds-editor">
            <input
              id="app-seconds"
              required
              type="number"
              inputMode="numeric"
              min={minSeconds}
              max={maxSeconds}
              step={1}
              value={row.seconds || ""}
              onChange={(e) => update({ seconds: Number(e.target.value) })}
              onKeyDown={(e) => {
                if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                  e.preventDefault();
                  update({
                    seconds: adjustDuration(
                      row.seconds,
                      e.key === "ArrowUp" ? 1 : -1,
                    ),
                  });
                }
              }}
            />
            <button
              type="button"
              aria-label="Decrease by 5 seconds"
              disabled={row.seconds <= minSeconds}
              onClick={() =>
                update({ seconds: adjustDuration(row.seconds, -1) })
              }
            >
              −
            </button>
            <button
              type="button"
              aria-label="Increase by 5 seconds"
              disabled={row.seconds >= maxSeconds}
              onClick={() =>
                update({ seconds: adjustDuration(row.seconds, 1) })
              }
            >
              +
            </button>
          </div>
          {definition.renderer === "markets" && (
            <p className="hint">
              Monday–Friday ET · 10Y Treasury yield in basis points and WTI oil
              in percent from the prior close. Bitcoin uses the past 24 hours.
              Prices in USD.
            </p>
          )}
          {definition.renderer === "stocks" && (
            <>
              <label>
                Show
                <select
                  value={s.market}
                  onChange={(e) => stock(e.target.value, "")}
                >
                  {Object.entries(markets).map(([k, v]) => (
                    <option value={k} key={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </label>
              <p className="hint">
                {s.market === "symbol"
                  ? "US stocks · Regular trading hours, weekdays only. Shows price when space allows."
                  : "Futures from 6 PM Sunday–Thursday. Chart resets at 9:30 AM ET. Change is measured from each market’s previous close."}
              </p>
              {s.market === "symbol" && (
                <label>
                  Symbol
                  <input
                    required
                    maxLength={12}
                    value={s.symbol}
                    onChange={(e) =>
                      stock("symbol", e.target.value.trim().toUpperCase())
                    }
                  />
                </label>
              )}
            </>
          )}
          {definition.renderer === "movie-night" && (
            <p className="hint">
              Shows the first movie in Today, including watched movies. Skips
              days with no movie scheduled.
            </p>
          )}
          {definition.renderer === "subway" && (
            <p className="hint">
              72 St &amp; Second Ave · Downtown first, then Uptown for equal
              time
              <br />
              Next two trains each way, at least 10 minutes away. A dash means
              no matching arrival.
            </p>
          )}
          {definition.renderer === "radar" && (
            <>
              <div className="form-pair">
                <label>
                  Map width
                  <select
                    value={s.zoom}
                    onChange={(e) => changeRadar("zoom", e.target.value)}
                  >
                    {radarZoom.map((width) => (
                      <option value={width} key={width}>
                        {width} miles
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Loop length
                  <select
                    value={s.loop}
                    onChange={(e) => changeRadar("loop", e.target.value)}
                  >
                    {radarLoop.map((seconds) => (
                      <option value={seconds} key={seconds}>
                        {seconds} seconds
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  checked={s.wetOnly === "true"}
                  onChange={(e) =>
                    changeRadar("wetOnly", e.target.checked ? "true" : "")
                  }
                />
                Only show when precipitation is visible
              </label>
              <p className="hint">
                {s.wetOnly === "true" && (
                  <>
                    One pixel of rain or snow in any frame at this zoom is
                    enough.
                    <br />
                  </>
                )}
                Upper East Side · Past 2 hours · 10-minute steps
                <br />
                {Number(s.loop) > row.seconds && (
                  <>
                    Loop shortened to fit screen time.
                    <br />
                  </>
                )}
                Weather data by{" "}
                <a
                  href="https://www.rainviewer.com/"
                  target="_blank"
                  rel="noreferrer"
                >
                  RainViewer
                </a>
              </p>
            </>
          )}
          {definition.renderer === "rain" && (
            <>
              <label>
                Rain source
                <select
                  value={s.sample}
                  onChange={(e) =>
                    update({ settings: { ...s, sample: e.target.value } })
                  }
                >
                  <option value="Live">Live gauge</option>
                  <option value="Wet">Sample · Wet</option>
                  <option value="Dry">Sample · Dry</option>
                </select>
              </label>
              <label>
                Accent
                <input
                  type="color"
                  value={s.accent}
                  onChange={(e) =>
                    update({ settings: { ...s, accent: e.target.value } })
                  }
                />
              </label>
            </>
          )}
          <details className="settings">
            <summary>Schedule and availability</summary>
            <label className="check">
              <input
                type="checkbox"
                checked={row.enabled}
                onChange={(e) => update({ enabled: e.target.checked })}
              />
              Enabled
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={!!row.window}
                onChange={(e) =>
                  update({
                    window: e.target.checked
                      ? { start: "07:00", end: "22:00" }
                      : undefined,
                  })
                }
              />
              Limit hours (Eastern)
            </label>
            {row.window && (
              <Times
                value={row.window}
                update={(window) => update({ window })}
              />
            )}
            <p className="hint">
              Pins ignore these hours. Disabled or muted apps stay out of
              rotation.
            </p>
          </details>
          {initial && (
            <details className="settings">
              <summary>Timed pin or mute</summary>
              <p className="hint">
                Applies immediately to the saved app. Unsaved edits will close.
              </p>
              <label>
                Minutes
                <input
                  type="number"
                  min={1}
                  step={1}
                  value={minutes || ""}
                  onChange={(e) => setMinutes(Number(e.target.value))}
                />
              </label>
              <div className="dialog-actions">
                {(["pin", "mute"] as const).map((k) => (
                  <button
                    key={k}
                    type="button"
                    disabled={!Number.isSafeInteger(minutes) || minutes < 1}
                    onClick={() => act(k, minutes)}
                  >
                    {k === "pin" ? "Pin" : "Mute"} for {minutes} min
                  </button>
                ))}
              </div>
            </details>
          )}
          {frame && <Frame blob={frame} />}
          <p id="form-message" className={error ? "error" : ""} role="status">
            {message}
          </p>
          <div className="dialog-actions">
            <button type="button" onClick={() => act("preview")}>
              Preview
            </button>
            {initial && (
              <>
                <button type="button" onClick={() => act("copy")}>
                  Duplicate
                </button>
                <button
                  className="danger"
                  type="button"
                  onClick={() => act("remove")}
                >
                  Remove
                </button>
              </>
            )}
            <button className="primary" type="submit">
              Save app
            </button>
          </div>
        </fieldset>
      </form>
    </Modal>
  );
}
