begin;

alter table arcade_multiplayer.lobbies
  add column if not exists match_id uuid unique,
  add column if not exists bots integer not null default 8 check (bots between 0 and 20),
  add column if not exists difficulty text not null default 'normal' check (difficulty in ('easy','normal','hard','ultra')),
  add column if not exists match_seconds integer not null default 120 check (match_seconds in (60,120,180));

-- Keep the deployed invitation and access rules. The old endpoints become
-- private implementation details and can no longer be called by a client.
do $$
begin
  if to_regprocedure('arcade_multiplayer.lobby_dashboard_v3(boolean)') is null then
    alter function public.arcade_multiplayer_dashboard(boolean) set schema arcade_multiplayer;
    alter function arcade_multiplayer.arcade_multiplayer_dashboard(boolean) rename to lobby_dashboard_v3;
  end if;
  if to_regprocedure('arcade_multiplayer.lobby_command_v3(text,uuid,uuid,uuid,text,text,integer,boolean)') is null then
    alter function public.arcade_multiplayer_command(text,uuid,uuid,uuid,text,text,integer,boolean) set schema arcade_multiplayer;
    alter function arcade_multiplayer.arcade_multiplayer_command(text,uuid,uuid,uuid,text,text,integer,boolean)
      rename to lobby_command_v3;
  end if;
end
$$;
revoke all on function arcade_multiplayer.lobby_dashboard_v3(boolean),
  arcade_multiplayer.lobby_command_v3(text,uuid,uuid,uuid,text,text,integer,boolean) from public, anon, authenticated;

create or replace function arcade_multiplayer.status(room arcade_multiplayer.lobbies)
returns text language sql stable set search_path = '' as $$
  select case
    when room.state = 'ended' then 'ended'
    when room.starts_at + make_interval(secs => case when room.match_id is null then 30 else room.match_seconds end)
         <= statement_timestamp() then 'ended'
    when room.expires_at <= statement_timestamp() then 'expired'
    when room.match_id is null and room.host_until <= statement_timestamp() then 'expired'
    when room.starts_at <= statement_timestamp() then 'running'
    else room.state
  end
$$;

create or replace function arcade_multiplayer.end_short_test(room_id uuid)
returns void language sql set search_path = '' as $$
  update arcade_multiplayer.lobbies l set state = 'ended', starts_at = null
  where l.id = room_id and l.match_id is null and arcade_multiplayer.status(l) in ('starting', 'running')
    and (select count(*) from arcade_multiplayer.members where lobby = room_id) < 2
$$;

create or replace function arcade_multiplayer.match_info(room arcade_multiplayer.lobbies)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object('id', room.match_id, 'starts_at_ms', floor(extract(epoch from room.starts_at) * 1000),
    'ends_at_ms', floor(extract(epoch from room.starts_at) * 1000) + room.match_seconds * 1000,
    'bots', room.bots, 'difficulty', room.difficulty, 'seconds', room.match_seconds)
$$;

create or replace function public.arcade_multiplayer_dashboard(p_include_social boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  payload jsonb := arcade_multiplayer.lobby_dashboard_v3(p_include_social);
  room arcade_multiplayer.lobbies%rowtype;
begin
  if payload -> 'lobby' is null or payload -> 'lobby' = 'null'::jsonb then return payload; end if;
  select l.* into room from arcade_multiplayer.lobbies l
  join arcade_multiplayer.members m on m.lobby = l.id and m.player = auth.uid()
  where l.id = (payload -> 'lobby' ->> 'id')::uuid and not arcade_multiplayer.blocked_in_lobby(m.player, l.id);
  if not found then return jsonb_set(payload, '{lobby}', 'null'::jsonb); end if;
  return jsonb_set(payload, '{lobby}', ((payload -> 'lobby') - 'lobby_code') || jsonb_build_object(
    'bots', room.bots, 'difficulty', room.difficulty, 'seconds', room.match_seconds,
    'match', case when room.match_id is not null then arcade_multiplayer.match_info(room) end
  ));
end
$$;

create or replace function public.arcade_multiplayer_command(
  p_action text, p_lobby uuid default null, p_player uuid default null, p_invite uuid default null,
  p_game text default null, p_capacity integer default null, p_enabled boolean default null,
  p_bots integer default null, p_difficulty text default null, p_seconds integer default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  room arcade_multiplayer.lobbies%rowtype;
  result jsonb;
  stamp timestamptz;
begin
  if not exists (select 1 from public.profiles where id = actor) then
    return jsonb_build_object('code', 'profile_required');
  end if;
  if p_action in ('join', 'start_test') then return jsonb_build_object('code', 'invalid_action'); end if;
  if p_action not in ('settings', 'start', 'return') or p_action is null then
    return arcade_multiplayer.lobby_command_v3(p_action,p_lobby,p_player,p_invite,null,p_game,p_capacity,p_enabled);
  end if;

  perform arcade_multiplayer.serialize();
  stamp := clock_timestamp();
  select l.* into room from arcade_multiplayer.lobbies l
  join arcade_multiplayer.members m on m.lobby = l.id and m.player = actor
  where l.id = p_lobby and not arcade_multiplayer.blocked_in_lobby(actor, l.id);
  if not found then return jsonb_build_object('code', 'lobby_unavailable'); end if;
  if room.host <> actor then return jsonb_build_object('code', 'host_required'); end if;

  if p_action = 'return' then
    if room.match_id is null or arcade_multiplayer.status(room) <> 'ended' or room.expires_at <= stamp then
      return jsonb_build_object('code', 'lobby_closed');
    end if;
    update arcade_multiplayer.lobbies set state = 'waiting', match_id = null, starts_at = null,
      host_until = stamp + interval '150 seconds' where id = room.id;
    update arcade_multiplayer.members set ready = false where lobby = room.id;
    return jsonb_build_object('code', 'ok');
  end if;
  if arcade_multiplayer.status(room) <> 'waiting' or least(room.host_until, room.expires_at) <= stamp then
    return jsonb_build_object('code', 'lobby_closed');
  end if;
  if p_action = 'settings' then
    if p_bots is null or p_bots not between 0 and 20 or p_difficulty is null
        or p_difficulty not in ('easy','normal','hard','ultra') or p_seconds is null or p_seconds not in (60,120,180) then
      return jsonb_build_object('code', 'invalid_settings');
    end if;
    result := arcade_multiplayer.lobby_command_v3('settings',room.id,null,null,null,null,p_capacity,null);
    if result ->> 'code' = 'ok' then
      update arcade_multiplayer.lobbies set bots = p_bots, difficulty = p_difficulty, match_seconds = p_seconds
      where id = room.id;
    end if;
    return result;
  end if;
  if (select count(*) from arcade_multiplayer.members where lobby = room.id) < 2
      or exists (select 1 from arcade_multiplayer.members where lobby = room.id and not ready) then
    return jsonb_build_object('code', 'not_ready');
  end if;
  if room.expires_at <= stamp + make_interval(secs => room.match_seconds + 16) then
    return jsonb_build_object('code', 'lobby_closed');
  end if;
  update arcade_multiplayer.lobbies set state = 'starting', match_id = gen_random_uuid(), starts_at = stamp + interval '15 seconds'
  where id = room.id;
  return jsonb_build_object('code', 'ok');
end
$$;

-- The match service presents the same public key and user JWT as the browser.
-- No signed-in actor can request a different player's identity or another lobby.
create or replace function public.arcade_cellwars_match_access(p_match uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((
    select arcade_multiplayer.match_info(l) || jsonb_build_object(
      'code', 'ok', 'player', m.player, 'lobby', l.id, 'host', l.host,
      'roster', (select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.username) order by (p.id = l.host) desc, p.id)
        from arcade_multiplayer.members roster join public.profiles p on p.id = roster.player where roster.lobby = l.id)
    )
    from arcade_multiplayer.lobbies l
    join arcade_multiplayer.members m on m.lobby = l.id and m.player = auth.uid()
    join auth.sessions s on s.id = (auth.jwt() ->> 'session_id')::uuid and s.user_id = m.player
    where l.match_id = p_match and l.state = 'starting'
      and statement_timestamp() < least(l.expires_at, l.starts_at + make_interval(secs => l.match_seconds + 25))
      and not arcade_multiplayer.blocked_in_lobby(m.player, l.id)
  ), jsonb_build_object('code', 'match_unavailable'))
$$;

revoke all on function arcade_multiplayer.match_info(arcade_multiplayer.lobbies) from public, anon, authenticated;
revoke all on function public.arcade_multiplayer_dashboard(boolean),
  public.arcade_multiplayer_command(text,uuid,uuid,uuid,text,integer,boolean,integer,text,integer),
  public.arcade_cellwars_match_access(uuid) from public, anon, authenticated;
grant execute on function public.arcade_multiplayer_dashboard(boolean),
  public.arcade_multiplayer_command(text,uuid,uuid,uuid,text,integer,boolean,integer,text,integer),
  public.arcade_cellwars_match_access(uuid) to authenticated;

notify pgrst, 'reload schema';
commit;
