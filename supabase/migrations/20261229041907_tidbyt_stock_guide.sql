-- Retain the rest of the current phone guide, including device-specific guidance.
do $$
declare
  guide text := tidbyt_private.phone_guide();
  old_text text := 'The manager has live previews for S&P 500 and Bitcoin. Other market symbols use samples.';
  new_text text := 'The manager uses real quotes for Bitcoin and Stocks. For Stocks choose sp500, dow or nasdaq with an empty symbol, or choose symbol with an uppercase US ticker. Index charts show futures starting Sunday through Thursday at 6 PM New York time and switch to the regular index at 9:30 AM on weekdays. Each uses its own previous close. Individual stocks show point change and price when space permits. Stocks skip weekends except for index futures from Sunday at 6 PM. Quotes may be delayed.';
begin
  if position(old_text in guide)>0 then
    execute format('create or replace function tidbyt_private.phone_guide()
      returns text language sql immutable security invoker set search_path='''' as %L',
      format('select %L::text',replace(guide,old_text,new_text)));
  end if;
end $$;
