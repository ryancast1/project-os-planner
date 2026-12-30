-- Disposable test database only. Use temporary copies of the planner tables.
begin;
do $$
declare
  d tidbyt_private.devices;
  today date:=((now() at time zone 'America/New_York')-interval '3 hours')::date;
  app_id uuid:=gen_random_uuid();
  target constant text:='movie-test';
  film uuid:=gen_random_uuid();
  other uuid:=gen_random_uuid();
  plan jsonb;
begin
  insert into tidbyt_private.devices(device,owner_id,placements)
    select target,owner_id,jsonb_build_array(jsonb_build_object('app','movie-night','id',app_id,'enabled',true,'settings','{}'::jsonb,'seconds',10))
    from tidbyt_private.devices where device='nyc-test' returning * into strict d;
  perform set_config('request.jwt.claim.sub',d.owner_id::text,true);
  insert into tidbyt_private.releases(device,app,version,definition,active,published,reviewed)
    values(target,'movie-night',1,'{"name":"Movie Night","renderer":"movie-night","privacy":"private","defaults":{}}',true,true,true);
  assert not has_function_privilege('authenticated','tidbyt_private.movie_today(uuid,timestamptz)','execute');
  assert tidbyt_private.rotation(d,now())->'eligible'='[]';
  assert public.tidbyt_definition(target,'movie-night',null)->>'movieTitle' is null;
  insert into public.movie_tracker(id,user_id,title,status) values(film,d.owner_id,'Test Film','watched'),(other,d.owner_id,'Another Film','watching');
  insert into public.content_sessions(user_id,movie_tracker_id,scheduled_for,day_sort_order,status)
    values(d.owner_id,film,today,1,'done'),(d.owner_id,other,today,2,'open');
  assert tidbyt_private.movie_today(d.owner_id,(today+time '02:59') at time zone 'America/New_York') is null;
  assert tidbyt_private.movie_today(d.owner_id,(today+time '03:00') at time zone 'America/New_York')='Test Film';
  assert public.tidbyt_definition(target,'movie-night',null)->>'movieTitle'='Test Film';
  plan:=public.tidbyt_frame(target);
  assert plan#>>'{definition,movieTitle}'='Test Film';
  update public.content_sessions set scheduled_for=today+1 where movie_tracker_id=film;
  assert public.tidbyt_frame(target,null,(plan->>'ticket')::uuid,456)->>'accepted'='false';
  assert tidbyt_private.movie_today(d.owner_id,now())='Another Film';
  update public.content_sessions set scheduled_for=null where movie_tracker_id=other;
  assert tidbyt_private.rotation(d,now())->'eligible'='[]';
end $$;
rollback;
