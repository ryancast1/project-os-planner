create or replace function tidbyt_private.phone_guide()
returns text language sql immutable security invoker set search_path='' as $$
select $guide$
Tidbyt is the physical Gen 1 screen running Tronbyt and Project OS. Its permanent internal ID is nyc-test. Treat edits as live. Other screens are out of scope.
The Project OS manager is at https://project-os-planner.vercel.app/tidbyt. Its simulator has a separate playback position. A server response confirms an image was served, not that the panel showed it.
For read-only requests make no changes. For a preview, leave the rotation and active releases alone. A pin takes effect on a future fetch, possibly after an already buffered image.
Tracking days start at 04:00 New York time for Dashboard, Vices and Trich. These private apps should only enter the rotation when explicitly requested.
Read the current rows, settings, pins, mutes, catalog and revision using
select tidbyt_private.command('nyc-test');
To submit one approved edit, use select tidbyt_private.command('nyc-test', EXPECTED_REVISION, COMMAND_JSON::jsonb).
Pass the exact revision from the last read. A conflict requires a fresh read. Use the returned revision for each next command.
Identify placement IDs from rows. Use a specific placement UUID for pin, mute or remove. The same app may have multiple placements.
{"type":"pin","id":"UUID","until":null} sets a permanent pin. The same form with type mute mutes.
Use false instead of null to cancel one override, or an absolute Unix timestamp in milliseconds for timed expiry.
{"type":"normal"} clears all pins and mutes. {"type":"duration","seconds":{"UUID":15}} sets time in five-second increments.
{"type":"move","id":"UUID","pinned":false,"to":0} moves to the first position within that section.
{"type":"save","row":ROW} accepts a complete placement. Edit a copy of a listed row. For a new instance supply a fresh UUID, app key, name, enabled boolean, seconds and a copy of catalog defaults as settings. Optional window has start and end in HH:MM Eastern.
Versioned apps use immutable data. For example, create a new private pixel draft with
{"type":"draft","app":"my-art","definition":{"renderer":"pixels","name":"My art","privacy":"private","defaults":{},"palette":{"a":"#1eebb8"},"frames":[[".a.","aaa",".a."]],"delayMs":500}}
Each of 1 to 16 frames is an array of 1 to 32 equal-width rows, up to 64 characters wide. Palette keys are letters or digits. Dot means black. Frame delay is 100 to 5000 ms. JSON limit is 32 KB. Use the same app key and renderer for revisions.
Get an existing definition from select version,definition,active,published from tidbyt_private.releases where device='nyc-test' and app='APP_KEY' order by version desc;
Preview a pixel draft or WPB Rain using select tidbyt_private.preview('nyc-test','APP_KEY',VERSION); optional fourth parameter is the complete placement settings JSON.
The preview is a palette and frames of exact sample pixels. Center each on black at floor((64-width)/2), floor((32-height)/2). Show enlarged with nearest-neighbor scaling if the chat supports it. A Rain entry with sample set to Live uses the Ecowitt gauge. Use the manager for Live previews. Wet and Dry always use offline samples.
After checking a draft, {"type":"review","app":"APP_KEY","version":VERSION} marks it reviewed. Publishing is a separate command with type publish. Only published versions can be restored with type rollback. Check the result. Existing placement settings survive publication. New apps appear in Add app and require a separate save to enter rotation.
The manager has live previews for S&P 500 and Bitcoin. Other market symbols use samples. For current app names, renderer IDs and settings use the catalog. Dashboard, Vices and Trich use dashboard, elapsed and trich respectively. NFL and NFL Win Probability use nfl and nfl-probability. A placement pin does not bind a particular game or release at the final whistle. New data sources or renderer code require engineering work. No executable code, network URLs, tokens, personal data or changes to stock jobs belong in this workflow.
$guide$::text
$$;
revoke execute on function tidbyt_private.phone_guide() from public, anon, authenticated;
