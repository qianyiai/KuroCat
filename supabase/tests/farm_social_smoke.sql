-- Transactional RPC smoke test. All two test users and game data are rolled back.
begin;
insert into auth.users(id,is_anonymous) values
 ('99999999-9999-4999-8999-999999999901',true),
 ('99999999-9999-4999-8999-999999999902',true);
set local role authenticated;
do $test$
declare
 a uuid := '99999999-9999-4999-8999-999999999901';
 b uuid := '99999999-9999-4999-8999-999999999902';
 code text;
 reply jsonb;
 owner_farm jsonb := jsonb_build_object('themeId','basic','layoutId','65','buildings','{}'::jsonb,
  'rewardCursor',0,'plots',jsonb_build_array(
   jsonb_build_object('key','a','cropId','tomato','plantingId','33333333-3333-4333-8333-333333333333',
    'soil','basic','stage','ripe','growth',1,'quality','normal','guarded',false),
   jsonb_build_object('key','b','cropId','daisy','plantingId','44444444-4444-4444-8444-444444444444',
    'soil','basic','stage','growing','growth',0.5,'quality','normal','guarded',false)));
begin
 perform set_config('request.jwt.claim.sub',a::text,true);
 reply := public.kuro_api('profile','{}'::jsonb);
 code := reply->>'friendCode';
 if code is null then raise exception 'profile code missing'; end if;
 reply := public.kuro_api('sync',jsonb_build_object('snapshot',owner_farm));
 if jsonb_array_length(reply) <> 0 then raise exception 'unexpected owner rewards'; end if;

 perform set_config('request.jwt.claim.sub',b::text,true);
 reply := public.kuro_api('profile','{}'::jsonb);
 reply := public.kuro_api('add',jsonb_build_object('code',code));
 if reply->>'friendId' <> a::text then raise exception 'add failed: %',reply; end if;
 reply := public.kuro_api('visit',jsonb_build_object('friendId',a));
 if jsonb_array_length(reply->'plots') <> 2 then raise exception 'visit failed: %',reply; end if;
 reply := public.kuro_api('steal',jsonb_build_object('friendId',a,'key','a'));
 if reply->>'message' not like '偷取%' then raise exception 'steal failed: %',reply; end if;
 reply := public.kuro_api('water',jsonb_build_object('friendId',a,'key','b'));
 if reply->>'message' not like '已浇水%' then raise exception 'water failed: %',reply; end if;
 reply := public.kuro_api('sync',jsonb_build_object('snapshot',jsonb_build_object(
  'themeId','basic','layoutId','65','buildings','{}'::jsonb,'rewardCursor',0,'plots','[]'::jsonb)));
 if jsonb_array_length(reply) <> 2 or reply->0->>'cropId' <> 'tomato'
  or reply->0->>'type' <> 'crop' or reply->1->>'type' <> 'coins' then
  raise exception 'thief rewards failed: %',reply; end if;
 reply := public.kuro_api('leaderboard');
 if not exists(select 1 from jsonb_array_elements(reply) row where
  row->'profile'->>'id' = b::text and (row->>'steals')::integer = 1) then
  raise exception 'leaderboard failed: %',reply; end if;

 perform set_config('request.jwt.claim.sub',a::text,true);
 reply := public.kuro_api('list');
 if jsonb_array_length(reply) <> 1 then raise exception 'reciprocal friend failed: %',reply; end if;
 reply := public.kuro_api('sync',jsonb_build_object('snapshot',owner_farm));
 if jsonb_array_length(reply) <> 1 or reply->0->>'type' <> 'water'
  or reply->0->>'key' <> 'b' or (reply->0->>'amount')::integer <> 20 then
  raise exception 'owner water reward failed: %',reply; end if;
end $test$;
rollback;
