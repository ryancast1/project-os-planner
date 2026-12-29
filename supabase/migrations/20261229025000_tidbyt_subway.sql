create or replace function tidbyt_private.check_settings(renderer text, s jsonb)
returns void language plpgsql immutable set search_path = '' as $$
begin
  if not coalesce(jsonb_typeof(s)='object' and case renderer
    when 'rain' then s - array['sample','accent']='{}' and s->>'sample' in ('Wet','Dry','Live')
      and s->>'accent' ~ '^#[0-9a-fA-F]{6}$'
    when 'stocks' then s - array['market','symbol']='{}' and jsonb_typeof(s->'symbol')='string'
      and case when s->>'market'='symbol' then s->>'symbol' ~ '^[A-Z][A-Z0-9.-]{0,11}$'
        else s->>'market' in ('dow','sp500','nasdaq') and s->>'symbol'='' end
    when 'subway' then s='{}'
    when 'radar' then s = jsonb_build_object('zoom',s->>'zoom','loop',s->>'loop')
      and s->>'zoom' in ('24','34','65') and s->>'loop' in ('5','10')
    when 'nfl' then s='{}'
    when 'nfl-probability' then s='{}'
    when 'indoor' then s='{}'
    when 'inout' then s='{}'
    when 'barometer' then s='{}'
    when 'dashboard' then s='{}'
    when 'elapsed' then s='{}'
    when 'trich' then s='{}'
    when 'treasury' then s='{}'
    when 'weather' then s='{}'
    when 'forecast' then s='{}'
    when 'bitcoin' then s='{}'
    when 'pixels' then s='{}'
    else false end,false) then raise exception 'Invalid app settings'; end if;
end $$;
