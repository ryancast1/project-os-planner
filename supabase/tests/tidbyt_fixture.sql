-- Provision only on a fresh target, with a previously verified owner UUID.
-- Example psql variable: -v owner=00000000-0000-4000-8000-000000000001
begin;
insert into tidbyt_private.devices(device,owner_id,placements) values('nyc-test', (:'owner'::uuid),
'[{"id":"10000000-0000-4000-8000-000000000000","name":"WPB Rain","app":"rain","enabled":true,"seconds":15,"settings":{"sample":"Wet","accent":"#1eebb8"}},
  {"id":"10000000-0000-4000-8000-000000000001","name":"S&P 500","app":"stocks","enabled":true,"seconds":15,"settings":{"market":"sp500","symbol":""}},
  {"id":"10000000-0000-4000-8000-000000000002","name":"Bitcoin","app":"bitcoin","enabled":true,"seconds":15,"settings":{}}]');
insert into tidbyt_private.releases(device,app,version,definition,reviewed,published,active) values
 ('nyc-test','rain',1,'{"name":"WPB Rain","renderer":"rain","privacy":"private","defaults":{"sample":"Wet","accent":"#1eebb8"}}',true,true,true),
 ('nyc-test','stocks',1,'{"name":"Stocks","renderer":"stocks","privacy":"private","defaults":{"market":"sp500","symbol":""}}',true,true,true),
 ('nyc-test','bitcoin',1,'{"name":"Bitcoin","renderer":"bitcoin","privacy":"private","defaults":{}}',true,true,true);
commit;
