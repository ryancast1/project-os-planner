# Tidbyt

The signed-in manager at `/tidbyt` uses the same account as the rest of Project OS. The internal ID `nyc-test` controls a real device. Never seed the production database from the fixtures.

- Push the Next.js app, API routes, renderers, icon and dependency lockfile together. A regular Vercel production build serves both the website and the authenticated screen route.
- Supabase migrations and Edge Functions have a separate release process. Apply migrations in order, then deploy changed workers in `supabase/functions/tidbyt-nyc-*` with their local imports. These workers validate a single-use database claim. No cron jobs are required.
- The station worker renews the existing Netatmo grant inside a transaction under a shared lock. Keep it as the only active refresher for that grant. Do not copy tokens into configuration, URLs or logs.
- For the owner workflow, read `tidbyt_private.phone_guide()` with an authorized database connection. Use revision-checked commands for edits. Preview, review and publish are separate operations. Restoring a release preserves placement settings.
- The GET endpoint uses a separate revocable bearer. POST simulation uses the owner's login and an independent cursor. A successful response only confirms delivery from the server.
- Verify `node --test lib/tidbyt/*.test.mjs` and `npm run build` before deployment. SQL tests in `supabase/tests/tidbyt*.sql` are for disposable databases with synthetic data only. After deployment check unauthenticated denial, the management route and the physical screen's advancing playback counter without exposing a key.

## Categories

Playback follows the visible list, skipping ineligible apps. Eligible pins restrict playback to pinned apps in the same order. An unset category inherits the catalog's `defaultCategory`. Dragging uses `{"type":"categorize","id":"UUID","category":"Fun","to":0}`. The zero-based position is within the destination category after removing the moving app. The editor also accepts a category on save.

Use `{"type":"categorize","id":"UUID","category":"None","to":1}` for a standalone app. The zero-based position counts entries in `categoryLayout` after removing the moving app. The layout contains fixed category names and standalone placement IDs.

Use `{"type":"categoryMute","category":"Weather","muted":true}` to pause a whole group, including pins. Use false to resume. Individual mutes, overrides and expiry times remain independent. The four categories are Weather, Markets, Personal and Fun. Clear pins and mutes also clears group mutes.

## NYC Radar

The private `radar` app takes string settings `{"zoom":"34","loop":"5"}`. Optional `"wetOnly":"true"` skips dry loops for three minutes. The selected zoom includes rain and snow across the full history, before the timestamp and location marker are drawn. Omit this field for unconditional playback. Widths are 24, 34 or 65 miles. Loops are 5 or 10 seconds, shortened for a five-second placement. The clock uses New York time. Cyan marks the newest image.

- [RainViewer](https://www.rainviewer.com/api.html) supplies up to 13 historical tiles at 10-minute intervals. Keep the visible attribution in the editor. These are observations, without forecast interpolation.
- The timeline is checked on demand. The server shares time-specific public tiles between widths, keeps the last good loop through short outages, and skips radar after 30 minutes without a recent frame. No scheduled worker or new database feed is needed.
- The map uses centered 512px Web Mercator tiles at z7. The fixed center is a neighborhood reference point. If it changes, regenerate the matching Census land masks and change the tile cache key. Each mask stores five land-coverage levels sampled over a 64 by 32 grid.
- The timeline, colors, projection and animation tests run with the other Tidbyt tests. Verify the latest timestamp and motion on the screen after changes to upstream tiles or encoding.

## 72 St Subway

The private `subway` app uses empty settings. It reads the [MTA N/Q/R/W feed](https://api.mta.info/) on demand, selecting only Q03N and Q03S on Second Avenue. Downtown appears first, then Uptown for equal time. Each page shows the first two distinct arrivals with at least ten whole minutes remaining when the page starts. Each train has its own route disk. A dash means no qualifying arrival. The server shares the feed for up to 20 seconds and skips the app if it cannot obtain data within a minute of the feed timestamp. The screen itself never contacts the MTA.

## Night mode and status

Display supports `disabled`, `blank` and `clock` on the existing New York schedule. Both overnight modes pause rotation and skip app data refreshes. The 12-hour amber clock uses at most 5% brightness. Display changes still go through the revision-checked command. The normal brightness and playback cursors survive the schedule.

The screen queues a frame while the previous one plays. Each overnight request covers up to 90 seconds, with local minute changes in one WebP. The scheduler estimates the queued start from the previous dwell and shortens the last turn near wake-up. Allow roughly three minutes for unscheduled changes while connected. A disconnected panel can repeat the last image. The simulator has no prefetch and shows clock pixels at full brightness for readability.

Green indicates recent successful delivery without an active render retry or sync failure. The check-in grace period accounts for both the recent and queued dwell. Prior error counts are historical. Server status cannot verify physical pixels.

## Movie Night

The private `movie-night` renderer has empty settings. It reads the first titled movie linked to a planner session for Today, ordered by the planner's day order and creation time, regardless of watch or completion status. Like the NYC planner, it rolls over at 03:00 Eastern. A day without a movie excludes the placement before pin selection. Titles stay out of the catalog, placement settings and playback log.

## NFL

NFL Week (`nfl-week`) always uses the full weekly board, up to four matchups per page. Its duration is per page. NFL (`nfl`) shows live games, or the sole game on a New York calendar day. An optional `settings.game` ESPN event ID takes priority until it leaves the weekly board. Win Probability (`nfl-probability`) uses the first NFL placement’s pick even when muted and skips non-live games or missing charts. Both full-screen apps use their own seconds per game, subject to the 65-second multi-frame and 295-second turn limits. The game picker lives in NFL only.
