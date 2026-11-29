begin;

-- Account reads still work through profiles, but other profiles are served
-- only by the exact-name search and relationship RPCs below.
drop policy if exists arcade_profiles_select_self on public.profiles;
create policy arcade_profiles_select_self on public.profiles as restrictive
  for select to authenticated using ((select auth.uid()) = id);

create schema if not exists arcade_social;
revoke all on schema arcade_social from public, anon, authenticated;

-- A single canonical row is either a pending request or a friendship.
create table if not exists arcade_social.relationships (
  player_a uuid not null references public.profiles(id) on delete cascade,
  player_b uuid not null references public.profiles(id) on delete cascade,
  requested_by uuid not null,
  accepted boolean not null default false,
  primary key (player_a, player_b),
  check (player_a < player_b),
  check (requested_by in (player_a, player_b))
);
create index if not exists relationships_player_b_idx on arcade_social.relationships (player_b, player_a);

create table if not exists arcade_social.blocks (
  blocker uuid not null references public.profiles(id) on delete cascade,
  blocked uuid not null references public.profiles(id) on delete cascade,
  primary key (blocker, blocked),
  check (blocker <> blocked)
);

create table if not exists arcade_social.settings (
  player_id uuid primary key references public.profiles(id) on delete cascade,
  discoverable boolean not null default false,
  visibility text not null default 'private' check (visibility in ('private', 'online', 'invisible')),
  share_game boolean not null default false
);

create table if not exists arcade_social.presence (
  player_id uuid not null references public.profiles(id) on delete cascade,
  tab_id uuid not null,
  auth_session_id uuid not null,
  expires_at timestamptz not null,
  game text check (game in ('cell-wars', 'neon-frontier', 'snake', 'space-shooter', 'terra-ascend')),
  primary key (player_id, tab_id)
);
create index if not exists presence_player_expiry_idx on arcade_social.presence (player_id, expires_at desc);

create table if not exists arcade_social.limits (
  player_id uuid not null references public.profiles(id) on delete cascade,
  bucket text not null check (bucket in ('search', 'request')),
  started_at timestamptz not null,
  used integer not null check (used > 0),
  primary key (player_id, bucket)
);

alter table arcade_social.relationships enable row level security;
alter table arcade_social.blocks enable row level security;
alter table arcade_social.settings enable row level security;
alter table arcade_social.presence enable row level security;
alter table arcade_social.limits enable row level security;
revoke all on all tables in schema arcade_social from public, anon, authenticated;

create or replace function arcade_social.is_blocked(a uuid, b uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from arcade_social.blocks
    where (blocker, blocked) in ((a, b), (b, a))
  );
$$;

create or replace function arcade_social.take_limit(actor uuid, purpose text, max_uses integer, period interval)
returns boolean language plpgsql set search_path = '' as $$
begin
  insert into arcade_social.limits as l (player_id, bucket, started_at, used)
  values (actor, purpose, statement_timestamp(), 1)
  on conflict (player_id, bucket) do update
  set started_at = case when l.started_at <= statement_timestamp() - period
                        then statement_timestamp() else l.started_at end,
      used = case when l.started_at <= statement_timestamp() - period then 1 else l.used + 1 end
  where l.used < max_uses or l.started_at <= statement_timestamp() - period;
  return found;
end;
$$;

create or replace function public.arcade_social_search(p_username text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  result jsonb;
begin
  if not exists (select 1 from public.profiles where id = actor) then
    return jsonb_build_object('code', 'profile_required');
  end if;
  if p_username is null or (p_username collate "C") !~ '^[A-Za-z0-9_]{3,20}$' then
    return jsonb_build_object('code', 'invalid_name');
  end if;
  if not arcade_social.take_limit(actor, 'search', 30, interval '10 minutes') then
    return jsonb_build_object('code', 'search_limit');
  end if;

  select jsonb_build_object('id', p.id, 'username', p.username, 'avatar_url', p.avatar_url,
                            'relation', case when r.accepted then 'friend'
                                             when r.requested_by = actor then 'sent'
                                             when r.requested_by is not null then 'received' end)
  into result
  from public.profiles p
  join arcade_social.settings s on s.player_id = p.id and s.discoverable
  left join arcade_social.relationships r
    on (r.player_a, r.player_b) = (least(actor, p.id), greatest(actor, p.id))
  where lower(p.username collate "C") = lower(p_username collate "C")
    and p.id <> actor and not arcade_social.is_blocked(actor, p.id);
  return jsonb_build_object('code', 'ok', 'profile', result);
end;
$$;

create or replace function public.arcade_social_change(p_action text, p_target uuid, p_username text default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  lo uuid := least(actor, p_target);
  hi uuid := greatest(actor, p_target);
  relation arcade_social.relationships%rowtype;
begin
  if not exists (select 1 from public.profiles where id = actor) then
    return jsonb_build_object('code', 'profile_required');
  end if;
  if p_target is null or actor = p_target or p_action is null
      or p_action not in ('send', 'accept', 'decline', 'cancel', 'remove', 'block', 'unblock') then
    return jsonb_build_object('code', 'invalid_action');
  end if;
  -- All operations on this pair take the same transaction lock, regardless
  -- of direction. Block+delete and crossed requests therefore serialize.
  perform pg_advisory_xact_lock(hashtextextended(lo::text || hi::text, 0));
  select * into relation from arcade_social.relationships where (player_a, player_b) = (lo, hi);

  if p_action = 'unblock' then
    delete from arcade_social.blocks where blocker = actor and blocked = p_target;
  elsif p_action = 'block' then
    if exists (select 1 from arcade_social.blocks where blocker = actor and blocked = p_target) then
      return jsonb_build_object('code', 'ok');
    end if;
    if relation.requested_by is null then
      if not arcade_social.take_limit(actor, 'search', 30, interval '10 minutes') then
        return jsonb_build_object('code', 'search_limit');
      end if;
      if p_username is null or (p_username collate "C") !~ '^[A-Za-z0-9_]{3,20}$'
          or arcade_social.is_blocked(actor, p_target) or not exists (
        select 1 from public.profiles p join arcade_social.settings s on s.player_id = p.id
        where p.id = p_target and s.discoverable
          and lower(p.username collate "C") = lower(p_username collate "C")
      ) then
        return jsonb_build_object('code', 'unavailable');
      end if;
    end if;
    insert into arcade_social.blocks values (actor, p_target);
    delete from arcade_social.relationships where (player_a, player_b) = (lo, hi);
  elsif p_action = 'send' then
    if not arcade_social.take_limit(actor, 'request', 10, interval '1 hour') then
      return jsonb_build_object('code', 'request_limit');
    end if;
    if arcade_social.is_blocked(actor, p_target) then
      return jsonb_build_object('code', 'unavailable');
    end if;
    if relation.requested_by is not null then
      return jsonb_build_object('code', case when relation.accepted then 'already_friend'
                              when relation.requested_by = actor then 'already_sent' else 'already_received' end);
    end if;
    if p_username is null or (p_username collate "C") !~ '^[A-Za-z0-9_]{3,20}$' or not exists (
      select 1 from public.profiles p join arcade_social.settings s on s.player_id = p.id
      where p.id = p_target and s.discoverable
        and lower(p.username collate "C") = lower(p_username collate "C")
    ) then
      return jsonb_build_object('code', 'unavailable');
    end if;
    insert into arcade_social.relationships (player_a, player_b, requested_by) values (lo, hi, actor);
  elsif relation.requested_by is null or arcade_social.is_blocked(actor, p_target) then
    return jsonb_build_object('code', 'not_pending');
  elsif p_action = 'accept' and not relation.accepted and relation.requested_by = p_target then
    update arcade_social.relationships set accepted = true where (player_a, player_b) = (lo, hi);
  elsif (p_action = 'decline' and not relation.accepted and relation.requested_by = p_target)
      or (p_action = 'cancel' and not relation.accepted and relation.requested_by = actor)
      or (p_action = 'remove' and relation.accepted) then
    delete from arcade_social.relationships where (player_a, player_b) = (lo, hi);
  else
    return jsonb_build_object('code', 'not_pending');
  end if;
  return jsonb_build_object('code', 'ok');
end;
$$;

create or replace function public.arcade_social_snapshot()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  prefs arcade_social.settings%rowtype;
  people jsonb;
begin
  if not exists (select 1 from public.profiles where id = actor) then
    return jsonb_build_object('code', 'profile_required');
  end if;
  select * into prefs from arcade_social.settings where player_id = actor;

  with peers as (
    select case when player_a = actor then player_b else player_a end as peer,
           case when accepted then 'friend' when requested_by = actor then 'sent' else 'received' end as relation
    from arcade_social.relationships
    where player_a = actor or player_b = actor
    union all
    select blocked, 'blocked' from arcade_social.blocks where blocker = actor
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', p.id, 'username', p.username, 'avatar_url', p.avatar_url, 'relation', r.relation,
    'online', current_tab.is_online, 'game', case when s.share_game then current_tab.game end
  ) order by lower(p.username collate "C")), '[]'::jsonb) into people
  from peers r
  join public.profiles p on p.id = r.peer
  left join arcade_social.settings s on s.player_id = r.peer and r.relation = 'friend'
  left join lateral (
    select true as is_online, t.game
    from arcade_social.presence t
    where s.visibility = 'online' and t.player_id = r.peer and t.expires_at > statement_timestamp()
    order by t.expires_at desc, t.tab_id
    limit 1
  ) current_tab on true
  where r.relation = 'blocked' or not arcade_social.is_blocked(actor, r.peer);

  return jsonb_build_object('code', 'ok', 'people', people, 'privacy', jsonb_build_object(
    'discoverable', coalesce(prefs.discoverable, false),
    'visibility', coalesce(prefs.visibility, 'private'),
    'share_game', coalesce(prefs.share_game, false)
  ));
end;
$$;

create or replace function public.arcade_social_privacy(p_discoverable boolean, p_visibility text, p_share_game boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
begin
  if not exists (select 1 from public.profiles where id = actor) then
    return jsonb_build_object('code', 'profile_required');
  end if;
  if p_discoverable is null or p_visibility is null or p_share_game is null
      or p_visibility not in ('private', 'online', 'invisible') then
    return jsonb_build_object('code', 'invalid_action');
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 1));
  insert into arcade_social.settings values (actor, p_discoverable, p_visibility, p_share_game)
  on conflict (player_id) do update
  set discoverable = excluded.discoverable, visibility = excluded.visibility, share_game = excluded.share_game;
  if p_visibility <> 'online' then
    delete from arcade_social.presence where player_id = actor;
  elsif not p_share_game then
    update arcade_social.presence set game = null where player_id = actor and game is not null;
  end if;
  return jsonb_build_object('code', 'ok');
end;
$$;

create or replace function public.arcade_social_heartbeat(p_tab uuid, p_game text default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  auth_session uuid := (auth.jwt() ->> 'session_id')::uuid;
  prefs arcade_social.settings%rowtype;
  stamp timestamptz := statement_timestamp();
begin
  if actor is null or auth_session is null or p_tab is null then return false; end if;
  if not exists (select 1 from arcade_social.settings where player_id = actor and visibility = 'online') then
    return false;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 1));
  select * into prefs from arcade_social.settings where player_id = actor;
  if not found or prefs.visibility <> 'online' then return false; end if;
  if not prefs.share_game or p_game not in ('cell-wars', 'neon-frontier', 'snake', 'space-shooter', 'terra-ascend') then
    p_game := null;
  end if;

  delete from arcade_social.presence where player_id = actor and expires_at <= stamp;
  if not exists (select 1 from arcade_social.presence where player_id = actor and tab_id = p_tab)
      and (select count(*) from arcade_social.presence where player_id = actor) >= 12 then
    return true;
  end if;
  insert into arcade_social.presence as t values (actor, p_tab, auth_session, stamp + interval '110 seconds', p_game)
  on conflict (player_id, tab_id) do update set expires_at = excluded.expires_at, game = excluded.game
  where t.auth_session_id = auth_session
    and (t.expires_at <= stamp + interval '75 seconds' or t.game is distinct from excluded.game);
  return true;
end;
$$;

create or replace function public.arcade_social_leave(p_tab uuid, p_all_tabs boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  auth_session uuid := (auth.jwt() ->> 'session_id')::uuid;
begin
  if actor is null or auth_session is null then return; end if;
  perform pg_advisory_xact_lock(hashtextextended(actor::text, 1));
  delete from arcade_social.presence where player_id = actor and auth_session_id = auth_session
    and (p_all_tabs is true or tab_id = p_tab);
end;
$$;

revoke all on all functions in schema arcade_social from public, anon, authenticated;
revoke all on function public.arcade_social_search(text),
  public.arcade_social_change(text, uuid, text), public.arcade_social_snapshot(),
  public.arcade_social_privacy(boolean, text, boolean), public.arcade_social_heartbeat(uuid, text),
  public.arcade_social_leave(uuid, boolean) from public, anon, authenticated;
grant execute on function public.arcade_social_search(text),
  public.arcade_social_change(text, uuid, text), public.arcade_social_snapshot(),
  public.arcade_social_privacy(boolean, text, boolean), public.arcade_social_heartbeat(uuid, text),
  public.arcade_social_leave(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
