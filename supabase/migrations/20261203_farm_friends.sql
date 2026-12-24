-- KuroCat online friends. Run once in this project's Supabase SQL editor.
-- All game mutations go through authenticated RPCs; tables have RLS and no client grants.

create schema if not exists kuro_private;

create table if not exists public.kuro_profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  friend_code text not null unique,
  nickname text not null default '我的小猫',
  cat_breed text not null default 'black',
  theme_id text not null default 'basic',
  layout_id text not null default '65',
  buildings jsonb not null default '{}'::jsonb,
  steals integer not null default 0,
  flower_steals integer not null default 0,
  reward_seq integer not null default 0,
  water_day date,
  water_used integer not null default 0,
  next_steal_at timestamptz,
  add_window_at timestamptz,
  add_attempts integer not null default 0,
  updated_at timestamptz not null default now()
);
create table if not exists public.kuro_friendships (
  owner_id uuid not null references public.kuro_profiles(id) on delete cascade,
  friend_id uuid not null references public.kuro_profiles(id) on delete cascade,
  primary key (owner_id, friend_id),
  check (owner_id <> friend_id)
);
create table if not exists public.kuro_plots (
  owner_id uuid not null references public.kuro_profiles(id) on delete cascade,
  key text not null,
  planting_id uuid not null,
  crop_id text not null,
  soil text not null,
  stage text not null,
  growth double precision not null,
  quality text not null,
  guarded boolean not null default false,
  stolen_by uuid[] not null default '{}',
  updated_at timestamptz not null default now(),
  primary key (owner_id, key)
);
create table if not exists public.kuro_rewards (
  owner_id uuid not null references public.kuro_profiles(id) on delete cascade,
  sequence integer not null,
  kind text not null check (kind in ('crop', 'coins', 'water')),
  crop_id text,
  quality text,
  amount integer,
  plot_key text,
  planting_id uuid,
  primary key (owner_id, sequence)
);
create table if not exists public.kuro_events (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references public.kuro_profiles(id) on delete cascade,
  owner_id uuid not null references public.kuro_profiles(id) on delete cascade,
  kind text not null check (kind in ('water', 'steal')),
  key text not null,
  crop_id text not null,
  created_at timestamptz not null default now()
);
create index if not exists kuro_events_actor_at on public.kuro_events(actor_id, created_at desc);
create index if not exists kuro_events_owner_at on public.kuro_events(owner_id, created_at desc);

alter table public.kuro_profiles enable row level security;
alter table public.kuro_friendships enable row level security;
alter table public.kuro_plots enable row level security;
alter table public.kuro_rewards enable row level security;
alter table public.kuro_events enable row level security;
revoke all on public.kuro_profiles, public.kuro_friendships, public.kuro_plots,
  public.kuro_rewards, public.kuro_events from public, anon, authenticated;

create or replace function kuro_private.kuro_api(op text, payload jsonb default '{}'::jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  me public.kuro_profiles%rowtype;
  target public.kuro_profiles%rowtype;
  farm_plot public.kuro_plots%rowtype;
  item jsonb;
  result jsonb;
  entries jsonb := '[]'::jsonb;
  owner_uuid uuid;
  plot_key text;
  code text;
  new_name text;
  now_at timestamptz := now();
  day_now date := (now() at time zone 'UTC')::date;
  water_left integer;
  cooldown_ms integer;
  reward_cursor integer;
  next_sequence integer;
  growth_value double precision;
  placement_id uuid;
  guard_flag boolean;
  building_key text;
  building_value text;
begin
  if actor is null then raise exception '请先登录好友服务'; end if;
  if payload is null or jsonb_typeof(payload) <> 'object' then raise exception '请求格式无效'; end if;

  insert into public.kuro_profiles(id, friend_code)
    values (actor, 'KURO-' || upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 12)))
    on conflict (id) do nothing;
  if op = 'water' and payload ? 'friendId' then
    perform 1 from public.kuro_profiles where id in (actor, (payload->>'friendId')::uuid)
      order by id for update;
  end if;
  select * into me from public.kuro_profiles where id = actor for update;

  if op = 'profile' then
    if payload ? 'catBreed' and length(payload->>'catBreed') between 1 and 40 then
      update public.kuro_profiles set cat_breed = payload->>'catBreed' where id = actor;
      me.cat_breed := payload->>'catBreed';
    end if;
    return jsonb_build_object('id', me.id, 'friendCode', me.friend_code, 'nickname', me.nickname, 'catBreed', me.cat_breed);
  elsif op = 'name' then
    new_name := btrim(payload->>'name');
    if new_name is null or char_length(new_name) not between 1 and 20 or new_name ~ '[[:cntrl:]]' then
      raise exception '昵称须为 1 至 20 个字，且不能包含控制字符';
    end if;
    update public.kuro_profiles set nickname = new_name where id = actor;
    return jsonb_build_object('id', actor, 'friendCode', me.friend_code, 'nickname', new_name, 'catBreed', me.cat_breed);
  elsif op = 'add' then
    code := upper(btrim(payload->>'code'));
    if code is null or code !~ '^KURO-[A-F0-9]{12}$' then raise exception '好友码格式为 KURO-XXXXXXXXXXXX'; end if;
    if me.add_window_at is null or me.add_window_at < now_at - interval '1 hour' then
      update public.kuro_profiles set add_window_at = now_at, add_attempts = 1 where id = actor;
    else
      if me.add_attempts >= 20 then return jsonb_build_object('error', '好友码尝试过多，请一小时后再试'); end if;
      update public.kuro_profiles set add_attempts = me.add_attempts + 1 where id = actor;
    end if;
    select * into target from public.kuro_profiles where friend_code = code;
    if target.id is null then return jsonb_build_object('error', '未找到此好友码'); end if;
    if target.id = actor then return jsonb_build_object('error', '这是你自己的好友码'); end if;
    if exists(select 1 from public.kuro_friendships where owner_id = actor and friend_id = target.id) then
      return jsonb_build_object('error', '这位玩家已经是好友');
    end if;
    if (select count(*) from public.kuro_friendships where owner_id in (actor, target.id)
      group by owner_id order by count(*) desc limit 1) >= 100 then raise exception '好友数量已达上限'; end if;
    insert into public.kuro_friendships(owner_id, friend_id) values (actor, target.id), (target.id, actor)
      on conflict do nothing;
    return jsonb_build_object('friendId', target.id);
  elsif op = 'remove' then
    owner_uuid := (payload->>'friendId')::uuid;
    delete from public.kuro_friendships where (owner_id = actor and friend_id = owner_uuid)
      or (owner_id = owner_uuid and friend_id = actor);
    return '{}'::jsonb;
  elsif op = 'sync' then
    item := payload->'snapshot';
    if jsonb_typeof(item) <> 'object' then raise exception '农场快照格式无效'; end if;
    reward_cursor := (item->>'rewardCursor')::integer;
    if reward_cursor is null or reward_cursor < 0 or reward_cursor > me.reward_seq then raise exception '好友奖励同步进度无效'; end if;
    if coalesce(item->>'layoutId','') not in ('65', '108') or coalesce(item->>'themeId','') not in
      ('basic', 'forest', 'pond', 'flower', 'beach') then raise exception '农场布局或主题无效'; end if;
    if coalesce(jsonb_typeof(item->'plots'),'') <> 'array' or jsonb_array_length(item->'plots') > 108 then raise exception '农场地块数量无效'; end if;
    if coalesce(jsonb_typeof(item->'buildings'),'') <> 'object' then raise exception '建筑快照无效'; end if;
    if (select count(*) from jsonb_each(item->'buildings')) > 108 then raise exception '建筑数量无效'; end if;
    for building_key, building_value in select key, value from jsonb_each_text(item->'buildings') loop
      if building_key !~ '^[a-zA-Z0-9_]{1,20}$' or building_value not in
        ('cottage','windmill','well','doghouse','beehive') then raise exception '建筑快照无效'; end if;
    end loop;
    update public.kuro_profiles set theme_id = item->>'themeId', layout_id = item->>'layoutId',
      buildings = item->'buildings', updated_at = now_at where id = actor;

    for result in select value from jsonb_array_elements(item->'plots') loop
      plot_key := result->>'key';
      if plot_key is null or plot_key !~ '^[a-zA-Z0-9_]{1,20}$' or
        coalesce(result->>'cropId','') not in ('carrot','tomato','mushroom','lettuce','strawberry','pea','blueberry','eggplant',
          'corn','pumpkin','grape','pineapple','firefly','starmelon','sunflower','moonbell','daisy','tulip',
          'lavender','hydrangea','waterlily','sakura','glow-lily','star-rose') or
        coalesce(result->>'soil','') not in ('basic','fertile','moist','moss','star') or
        coalesce(result->>'stage','') not in ('seed','sprout','growing','ripe','wilted') or
        coalesce(result->>'quality','') not in ('normal','giant','shiny') then raise exception '地块快照无效'; end if;
      growth_value := (result->>'growth')::double precision;
      placement_id := (result->>'plantingId')::uuid;
      if growth_value is null or growth_value < 0 or growth_value > 1 or placement_id is null then
        raise exception '地块成长或播种标识无效'; end if;
      guard_flag := coalesce((result->>'guarded')::boolean, false);
      insert into public.kuro_plots(owner_id,key,planting_id,crop_id,soil,stage,growth,quality,guarded,updated_at)
        values(actor,plot_key,placement_id,result->>'cropId',result->>'soil',result->>'stage',
          growth_value,result->>'quality',guard_flag,now_at)
        on conflict (owner_id,key) do update set
          planting_id = excluded.planting_id, crop_id = excluded.crop_id, soil = excluded.soil,
          stage = case when public.kuro_plots.planting_id = excluded.planting_id
            and public.kuro_plots.growth > excluded.growth then public.kuro_plots.stage else excluded.stage end,
          growth = case when public.kuro_plots.planting_id = excluded.planting_id
            then greatest(public.kuro_plots.growth, excluded.growth) else excluded.growth end,
          quality = excluded.quality,
          guarded = excluded.guarded, updated_at = now_at,
          stolen_by = case when public.kuro_plots.planting_id = excluded.planting_id
            then public.kuro_plots.stolen_by else '{}'::uuid[] end
        where public.kuro_plots.planting_id is distinct from excluded.planting_id
          or public.kuro_plots.crop_id is distinct from excluded.crop_id
          or public.kuro_plots.soil is distinct from excluded.soil
          or public.kuro_plots.quality is distinct from excluded.quality
          or public.kuro_plots.guarded is distinct from excluded.guarded
          or public.kuro_plots.growth < excluded.growth
          or (public.kuro_plots.stage is distinct from excluded.stage
            and public.kuro_plots.growth <= excluded.growth);
    end loop;
    delete from public.kuro_plots p where p.owner_id = actor and not exists
      (select 1 from jsonb_array_elements(item->'plots') v where v->>'key' = p.key);
    select coalesce(jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'sequence', sequence, 'type', kind, 'cropId', crop_id, 'quality', quality, 'amount', amount,
      'key', plot_key, 'plantingId', planting_id)) order by sequence), '[]'::jsonb)
      into entries from public.kuro_rewards where owner_id = actor and sequence > reward_cursor;
    return entries;
  elsif op = 'list' then
    for owner_uuid in select friend_id from public.kuro_friendships where owner_id = actor order by friend_id loop
      result := kuro_private.kuro_api('visit', jsonb_build_object('friendId', owner_uuid));
      entries := entries || jsonb_build_array(jsonb_build_object('profile', result->'owner',
        'themeId', result->'themeId', 'stealablePlots',
        (select count(*) from jsonb_array_elements(result->'plots') v where (v->>'canSteal')::boolean),
        'waterablePlots', (select count(*) from jsonb_array_elements(result->'plots') v where (v->>'canWater')::boolean)));
    end loop;
    return entries;
  elsif op = 'leaderboard' then
    select coalesce(jsonb_agg(jsonb_build_object('profile', jsonb_build_object('id', p.id,
      'friendCode', p.friend_code, 'nickname', p.nickname, 'catBreed', p.cat_breed),
      'steals', p.steals, 'flowerSteals', p.flower_steals)
      order by p.steals desc, p.flower_steals desc, p.nickname, p.id), '[]'::jsonb) into entries
    from public.kuro_profiles p where p.id = actor or exists
      (select 1 from public.kuro_friendships f where f.owner_id = actor and f.friend_id = p.id);
    return entries;
  elsif op = 'visit' or op = 'water' or op = 'steal' then
    owner_uuid := (payload->>'friendId')::uuid;
    if owner_uuid is null or not exists(select 1 from public.kuro_friendships
      where owner_id = actor and friend_id = owner_uuid) then raise exception '这位玩家已不在好友列表中'; end if;
    select * into target from public.kuro_profiles where id = owner_uuid;
    water_left := greatest(0, 5 - case when me.water_day = day_now then me.water_used else 0 end);
    cooldown_ms := greatest(0, (extract(epoch from (me.next_steal_at - now_at))*1000)::integer);
    if op in ('water', 'steal') then
      if target.updated_at < now_at - interval '2 minutes' then raise exception '好友农场暂未同步，请稍后再试'; end if;
      plot_key := payload->>'key';
      select * into farm_plot from public.kuro_plots where owner_id = owner_uuid and key = plot_key for update;
      if farm_plot.key is null then raise exception '这个地块还没有种植'; end if;
      if op = 'water' then
        if farm_plot.stage = 'ripe' then raise exception '作物已经成熟，无需浇水'; end if;
        if water_left <= 0 then raise exception '今天的好友浇水次数已用完'; end if;
        update public.kuro_profiles set water_day = day_now,
          water_used = case when water_day = day_now then water_used + 1 else 1 end,
          reward_seq = reward_seq + 1 where id = actor returning reward_seq into next_sequence;
        insert into public.kuro_rewards(owner_id,sequence,kind,amount) values(actor,next_sequence,'coins',2);
        update public.kuro_plots set growth = least(1, growth + 0.2),
          stage = case when stage = 'wilted' then 'wilted'
            when growth + 0.2 >= 1 then 'ripe'
            when growth + 0.2 >= 0.45 then 'growing'
            when growth + 0.2 >= 0.2 then 'sprout' else 'seed' end,
          updated_at = now_at where owner_id = owner_uuid and key = plot_key;
        update public.kuro_profiles set reward_seq = reward_seq + 1
          where id = owner_uuid returning reward_seq into next_sequence;
        insert into public.kuro_rewards(owner_id,sequence,kind,amount,plot_key,planting_id)
          values(owner_uuid,next_sequence,'water',20,plot_key,farm_plot.planting_id);
        insert into public.kuro_events(actor_id,owner_id,kind,key,crop_id)
          values(actor,owner_uuid,'water',plot_key,farm_plot.crop_id);
        result := jsonb_build_object('message', '已浇水，获得 2 金币');
      else
        if farm_plot.stage <> 'ripe' then raise exception '作物还未成熟'; end if;
        if actor = any(farm_plot.stolen_by) then raise exception '这株作物你已经拿过了，给主人留一份'; end if;
        if cardinality(farm_plot.stolen_by) >= 1 then raise exception '剩余作物已给主人保留'; end if;
        if cooldown_ms > 0 then raise exception '偷菜冷却中'; end if;
        update public.kuro_profiles set next_steal_at = now_at + interval '8 seconds' where id = actor;
        if farm_plot.guarded and random() < 0.75 then
          result := jsonb_build_object('message', '小狗汪汪护住了作物');
        else
          update public.kuro_plots set stolen_by = array_append(stolen_by, actor)
            where owner_id = owner_uuid and key = plot_key;
          update public.kuro_profiles set steals = steals + 1,
            flower_steals = flower_steals + case when farm_plot.crop_id in
              ('sunflower','moonbell','daisy','tulip','lavender','hydrangea','waterlily','sakura','glow-lily','star-rose')
              then 1 else 0 end,
            reward_seq = reward_seq + 1 where id = actor returning reward_seq into next_sequence;
          insert into public.kuro_rewards(owner_id,sequence,kind,crop_id,quality)
            values(actor,next_sequence,'crop',farm_plot.crop_id,farm_plot.quality);
          insert into public.kuro_events(actor_id,owner_id,kind,key,crop_id)
            values(actor,owner_uuid,'steal',plot_key,farm_plot.crop_id);
          result := jsonb_build_object('message', '偷取 1 份作物，同步后按 2 株入库');
        end if;
      end if;
      return result || jsonb_build_object('snapshot', kuro_private.kuro_api('visit', jsonb_build_object('friendId',owner_uuid)));
    end if;
    select coalesce(jsonb_agg(jsonb_build_object('key', p.key, 'plantingId', p.planting_id,
      'cropId', p.crop_id, 'soil', p.soil, 'stage', p.stage, 'growth', p.growth, 'quality', p.quality,
      'guarded', p.guarded, 'stealLeft', case when p.stage = 'ripe' and cardinality(p.stolen_by) = 0 then 1 else 0 end,
      'stolenBy', to_jsonb(p.stolen_by), 'canSteal', p.stage = 'ripe' and cardinality(p.stolen_by) = 0
        and cooldown_ms = 0 and target.updated_at >= now_at - interval '2 minutes',
      'canWater', p.stage <> 'ripe' and water_left > 0
        and target.updated_at >= now_at - interval '2 minutes') order by p.key), '[]'::jsonb)
      into entries from public.kuro_plots p where p.owner_id = owner_uuid;
    return jsonb_build_object('owner', jsonb_build_object('id',target.id,'friendCode',target.friend_code,
      'nickname',target.nickname,'catBreed',target.cat_breed), 'themeId',target.theme_id,
      'layoutId',target.layout_id,'buildings',target.buildings,'plots',entries,
      'waterLeft',water_left,'stealCooldownMs',cooldown_ms);
  elsif op = 'logs' then
    select coalesce(jsonb_agg(jsonb_build_object('id', e.id, 'type', e.kind,
      'actor', jsonb_build_object('id',a.id,'nickname',a.nickname),
      'owner', jsonb_build_object('id',o.id,'nickname',o.nickname),
      'key',e.key,'cropId',e.crop_id,
      'at',(extract(epoch from e.created_at)*1000)::bigint) order by e.created_at desc), '[]'::jsonb)
      into entries from (select * from public.kuro_events e where
        e.actor_id = actor or e.owner_id = actor order by e.created_at desc limit 50) e
        join public.kuro_profiles a on a.id = e.actor_id
        join public.kuro_profiles o on o.id = e.owner_id;
    return entries;
  end if;
  raise exception '未知的好友操作';
end;
$$;
revoke all on function kuro_private.kuro_api(text,jsonb) from public, anon;
grant usage on schema kuro_private to authenticated;
grant execute on function kuro_private.kuro_api(text,jsonb) to authenticated;

-- The Data API exposes only this invoker wrapper; the privileged implementation stays outside exposed schemas.
create or replace function public.kuro_api(op text, payload jsonb default '{}'::jsonb)
returns jsonb language sql security invoker set search_path = '' as $$
  select kuro_private.kuro_api(op, payload);
$$;
revoke all on function public.kuro_api(text,jsonb) from public, anon;
grant execute on function public.kuro_api(text,jsonb) to authenticated;
