create index tidbyt_by_owner on tidbyt_private.devices(owner_id);

-- Offline reference pixels allow a fresh phone chat to show the same sample
-- without a website session, device credential or access to providers.
create table tidbyt_private.rain_samples(
  sample text primary key check(sample in ('Wet','Dry')),
  art jsonb not null
);
alter table tidbyt_private.rain_samples enable row level security;
revoke all on tidbyt_private.rain_samples from public,anon,authenticated;

create function tidbyt_private.preview(target text,app_key text,release_version int default null,settings jsonb default null)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare spec jsonb; pixels jsonb; v int;
begin
  select version,definition into strict v,spec from tidbyt_private.releases
    where device=target and app=app_key and (case when release_version is null then active else version=release_version end);
  settings:=coalesce(settings,spec->'defaults');
  perform tidbyt_private.check_settings(spec->>'renderer',settings);
  if spec->>'renderer'='rain' then
    select jsonb_set(art,'{palette,a}',settings->'accent') into strict pixels
      from tidbyt_private.rain_samples where sample=settings->>'sample';
  elsif spec->>'renderer'='pixels' then
    pixels:=spec - array['name','privacy','renderer','defaults'];
  else
    raise exception 'Use the manager for this renderer preview';
  end if;
  return jsonb_build_object('app',app_key,'version',v,'width',64,'height',32,'center',true,'sample',true) || pixels;
end $$;

-- Kept outside the Data API. This is reference material for a fresh connector chat.
create function tidbyt_private.phone_guide()
returns text language sql immutable security invoker set search_path='' as $$
select $guide$
Tidbyt NYC test device only. The physical display is still on stock software.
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
The preview is a palette and frames of exact sample pixels. Center each on black at floor((64-width)/2), floor((32-height)/2). Show enlarged with nearest-neighbor scaling if the chat supports it. No sensor readings are live.
After checking a draft, {"type":"review","app":"APP_KEY","version":VERSION} marks it reviewed. Publishing is a separate command with type publish. Only published versions can be restored with type rollback. Check the result. Existing placement settings survive publication. New apps appear in Add app and require a separate save to enter rotation.
The manager supports stock and bitcoin fixture previews. New data sources or renderer code require engineering work. No executable code, network URLs, tokens, personal data or changes to stock jobs belong in this workflow.
$guide$::text
$$;
revoke execute on function tidbyt_private.preview(text,text,int,jsonb),tidbyt_private.phone_guide() from public,anon,authenticated;
