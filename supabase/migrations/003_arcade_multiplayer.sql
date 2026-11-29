begin;

create schema if not exists arcade_multiplayer;
revoke all on schema arcade_multiplayer from public, anon, authenticated;

alter table arcade_social.settings add column if not exists allow_game_invites boolean not null default false;

create table if not exists arcade_multiplayer.lobbies (
  id uuid primary key default gen_random_uuid(),
  code text unique not null check (code ~ '^[0-9A-F]{6}$'),
  host uuid not null references public.profiles(id) on delete cascade,
  game text not null check (game = 'cell-wars'),
  capacity integer not null check (capacity between 2 and 8),
  state text not null default 'waiting' check (state in ('waiting', 'starting', 'ended')),
  starts_at timestamptz,
  host_until timestamptz not null,
  expires_at timestamptz not null,
  check ((state = 'starting') = (starts_at is not null))
);
create index if not exists arcade_lobby_expiry on arcade_multiplayer.lobbies (expires_at);

create table if not exists arcade_multiplayer.members (
  player uuid primary key references public.profiles(id) on delete cascade,
  lobby uuid not null references arcade_multiplayer.lobbies(id) on delete cascade,
  ready boolean not null default false
);
create index if not exists arcade_lobby_roster on arcade_multiplayer.members (lobby, player);

create table if not exists arcade_multiplayer.invites (
  id uuid primary key default gen_random_uuid(),
  lobby uuid not null references arcade_multiplayer.lobbies(id) on delete cascade,
  sender uuid not null references public.profiles(id) on delete cascade,
  recipient uuid not null references public.profiles(id) on delete cascade,
  expires_at timestamptz not null,
  unique (lobby, recipient),
  check (sender <> recipient)
);
create index if not exists arcade_lobby_invite_recipient on arcade_multiplayer.invites (recipient, sender);
create index if not exists arcade_lobby_invite_sender on arcade_multiplayer.invites (sender, recipient);
create index if not exists arcade_lobby_invite_expiry on arcade_multiplayer.invites (expires_at);

create table if not exists arcade_multiplayer.limits (
  player uuid not null references public.profiles(id) on delete cascade,
  bucket text not null,
  since timestamptz not null,
  attempts integer not null check (attempts > 0),
  primary key (player, bucket)
);

alter table arcade_multiplayer.lobbies enable row level security;
alter table arcade_multiplayer.members enable row level security;
alter table arcade_multiplayer.invites enable row level security;
alter table arcade_multiplayer.limits enable row level security;
revoke all on all tables in schema arcade_multiplayer from public, anon, authenticated;

-- One shared lock orders short lobby writes and access-revoking social writes.
-- The two-integer lock namespace is separate from the social pair locks.
create or replace function arcade_multiplayer.serialize()
returns void language sql set search_path = '' as $$
  select pg_advisory_xact_lock(73621, 3)
$$;

create or replace function arcade_multiplayer.status(room arcade_multiplayer.lobbies)
returns text language sql stable set search_path = '' as $$
  select case
    when room.state = 'ended' or room.starts_at + interval '30 seconds' <= statement_timestamp() then 'ended'
    when least(room.host_until, room.expires_at) <= statement_timestamp() then 'expired'
    when room.starts_at <= statement_timestamp() then 'running'
    else room.state
  end
$$;

create or replace function arcade_multiplayer.friends(a uuid, b uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from arcade_social.relationships
    where (player_a, player_b) = (least(a, b), greatest(a, b)) and accepted
  ) and not arcade_social.is_blocked(a, b)
$$;

create or replace function arcade_multiplayer.accepts_invites(actor uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from arcade_social.settings where player_id = actor and allow_game_invites
  )
$$;

create or replace function arcade_multiplayer.blocked_in_lobby(actor uuid, room_id uuid)
returns boolean language sql stable set search_path = '' as $$
  select exists (
    select 1 from arcade_multiplayer.members m
    where m.lobby = room_id and m.player <> actor and arcade_social.is_blocked(actor, m.player)
  )
$$;

create or replace function arcade_multiplayer.take_limit(actor uuid, purpose text, allowance integer, term interval)
returns boolean language plpgsql set search_path = '' as $$
begin
  insert into arcade_multiplayer.limits as lim values (actor, purpose, statement_timestamp(), 1)
  on conflict (player, bucket) do update
  set since = case when lim.since <= statement_timestamp() - term then statement_timestamp() else lim.since end,
      attempts = case when lim.since <= statement_timestamp() - term then 1 else lim.attempts + 1 end
  where lim.attempts < allowance or lim.since <= statement_timestamp() - term;
  return found;
end
$$;

-- Opportunistic, bounded cleanup. Expiry is enforced on every read and
-- mutation even when no one has visited the hub to do cleanup.
create or replace function arcade_multiplayer.prune()
returns void language plpgsql set search_path = '' as $$
begin
  delete from arcade_multiplayer.invites where id in (
    select id from arcade_multiplayer.invites where expires_at < statement_timestamp() - interval '1 hour'
    order by expires_at limit 32
  );
  delete from arcade_multiplayer.lobbies where id in (
    select id from arcade_multiplayer.lobbies where expires_at < statement_timestamp() - interval '1 day'
    order by expires_at limit 16
  );
end
$$;

create or replace function arcade_multiplayer.lock_social_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform arcade_multiplayer.serialize();
  return null;
end
$$;

create or replace function arcade_multiplayer.invalidate_unfriended()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if old.accepted and (tg_op = 'DELETE' or not new.accepted) then
    delete from arcade_multiplayer.invites
    where (sender, recipient) in ((old.player_a, old.player_b), (old.player_b, old.player_a));
  end if;
  return null;
end
$$;

create or replace function arcade_multiplayer.end_short_test(room_id uuid)
returns void language sql set search_path = '' as $$
  update arcade_multiplayer.lobbies l set state = 'ended', starts_at = null
  where l.id = room_id and arcade_multiplayer.status(l) in ('starting', 'running')
    and (select count(*) from arcade_multiplayer.members where lobby = room_id) < 2
$$;

create or replace function arcade_multiplayer.enforce_block()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  shared_lobby uuid;
  host_id uuid;
begin
  delete from arcade_multiplayer.invites i
  where (i.sender, i.recipient) in ((new.blocker, new.blocked), (new.blocked, new.blocker))
    or exists (
      select 1 from arcade_multiplayer.members m
      where m.lobby = i.lobby and (m.player, i.recipient) in
        ((new.blocker, new.blocked), (new.blocked, new.blocker))
    );

  select a.lobby, l.host into shared_lobby, host_id
  from arcade_multiplayer.members a
  join arcade_multiplayer.members b on b.lobby = a.lobby and b.player = new.blocked
  join arcade_multiplayer.lobbies l on l.id = a.lobby
  where a.player = new.blocker;
  if found then
    delete from arcade_multiplayer.members
    where lobby = shared_lobby and player = case when host_id = new.blocker then new.blocked else new.blocker end;
    perform arcade_multiplayer.end_short_test(shared_lobby);
  end if;
  return null;
end
$$;

drop trigger if exists arcade_lobby_lock_relationship on arcade_social.relationships;
create trigger arcade_lobby_lock_relationship before delete or update
  on arcade_social.relationships for each statement execute function arcade_multiplayer.lock_social_change();
drop trigger if exists arcade_lobby_unfriend on arcade_social.relationships;
create trigger arcade_lobby_unfriend after delete or update of accepted
  on arcade_social.relationships for each row
  when (old.accepted) execute function arcade_multiplayer.invalidate_unfriended();
drop trigger if exists arcade_lobby_lock_block on arcade_social.blocks;
create trigger arcade_lobby_lock_block before insert
  on arcade_social.blocks for each statement execute function arcade_multiplayer.lock_social_change();
drop trigger if exists arcade_lobby_block on arcade_social.blocks;
create trigger arcade_lobby_block after insert
  on arcade_social.blocks for each row execute function arcade_multiplayer.enforce_block();

create or replace function public.arcade_multiplayer_dashboard(p_include_social boolean default false)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  room arcade_multiplayer.lobbies%rowtype;
  lobby_data jsonb;
  games jsonb;
begin
  if not exists (select 1 from public.profiles where id = actor) then
    return jsonb_build_object('code', 'profile_required');
  end if;

  select l.* into room from arcade_multiplayer.members m
  join arcade_multiplayer.lobbies l on l.id = m.lobby where m.player = actor;
  if room.host = actor and arcade_multiplayer.status(room) in ('waiting', 'starting', 'running')
      and room.host_until <= statement_timestamp() + interval '105 seconds' then
    perform arcade_multiplayer.serialize();
    update arcade_multiplayer.lobbies l set host_until = statement_timestamp() + interval '150 seconds'
    where l.id = room.id and l.host = actor and l.host_until <= statement_timestamp() + interval '105 seconds'
      and least(l.host_until, l.expires_at) > clock_timestamp()
      and arcade_multiplayer.status(l) in ('waiting', 'starting', 'running');
  end if;

  -- The room and roster are authorized against the same SQL snapshot.
  select jsonb_build_object(
    'id', l.id, 'lobby_code', l.code, 'host', l.host, 'game', l.game,
    'status', arcade_multiplayer.status(l), 'capacity', l.capacity,
    'members', (
      select jsonb_agg(jsonb_build_object('id', p.id, 'username', p.username,
        'avatar_url', p.avatar_url, 'ready', m.ready) order by (p.id = l.host) desc, p.username)
      from arcade_multiplayer.members m join public.profiles p on p.id = m.player where m.lobby = l.id
    ),
    'starts_in_ms', case when arcade_multiplayer.status(l) = 'starting' then
      greatest(0, floor(extract(epoch from (l.starts_at - clock_timestamp())) * 1000)) end
  ) into lobby_data
  from arcade_multiplayer.members self join arcade_multiplayer.lobbies l on l.id = self.lobby
  where self.player = actor and not arcade_multiplayer.blocked_in_lobby(actor, l.id);

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', i.id, 'direction', case when i.recipient = actor then 'incoming' else 'outgoing' end,
    'username', p.username, 'avatar_url', p.avatar_url, 'player', p.id, 'game', l.game
  ) order by i.expires_at), '[]'::jsonb) into games
  from arcade_multiplayer.invites i join arcade_multiplayer.lobbies l on l.id = i.lobby
  join public.profiles p on p.id = case when i.sender = actor then i.recipient else i.sender end
  where (i.sender = actor or i.recipient = actor) and i.expires_at > statement_timestamp()
    and arcade_multiplayer.status(l) = 'waiting' and arcade_multiplayer.friends(i.sender, i.recipient)
    and arcade_multiplayer.accepts_invites(i.recipient) and not arcade_multiplayer.blocked_in_lobby(i.recipient, l.id);

  return jsonb_build_object('code', 'ok', 'allow_invites', arcade_multiplayer.accepts_invites(actor),
    'lobby', lobby_data, 'invites', games,
    'social', case when p_include_social then public.arcade_social_snapshot() end);
end
$$;

create or replace function public.arcade_multiplayer_command(
  p_action text, p_lobby uuid default null, p_player uuid default null, p_invite uuid default null,
  p_code text default null, p_game text default null, p_capacity integer default null, p_enabled boolean default null
)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  actor uuid := auth.uid();
  room arcade_multiplayer.lobbies%rowtype;
  invitation arcade_multiplayer.invites%rowtype;
  existing uuid;
  room_code text;
  state_now text;
  roster_size integer;
  stamp timestamptz;
begin
  if not exists (select 1 from public.profiles where id = actor) then
    return jsonb_build_object('code', 'profile_required');
  end if;
  if p_action is null or p_action not in ('create', 'join', 'accept', 'decline', 'revoke', 'invite',
      'leave', 'close', 'kick', 'ready', 'settings', 'start_test', 'privacy') then
    return jsonb_build_object('code', 'invalid_action');
  end if;

  perform arcade_multiplayer.serialize();
  stamp := clock_timestamp();
  if p_action in ('create', 'join', 'invite', 'accept') then perform arcade_multiplayer.prune(); end if;

  if p_action = 'privacy' then
    if p_enabled is null then return jsonb_build_object('code', 'invalid_action'); end if;
    insert into arcade_social.settings (player_id, allow_game_invites) values (actor, p_enabled)
    on conflict (player_id) do update set allow_game_invites = excluded.allow_game_invites;
    if not p_enabled then delete from arcade_multiplayer.invites where recipient = actor; end if;
    return jsonb_build_object('code', 'ok');
  end if;

  if p_action in ('create', 'join', 'accept') then
    select m.lobby into existing from arcade_multiplayer.members m join arcade_multiplayer.lobbies l on l.id = m.lobby
    where m.player = actor and arcade_multiplayer.status(l) in ('waiting', 'starting', 'running');
  end if;

  if p_action = 'create' then
    if existing is not null then return jsonb_build_object('code', 'already_member'); end if;
    if p_game is distinct from 'cell-wars' or p_capacity is null or p_capacity not between 2 and 8 then
      return jsonb_build_object('code', 'invalid_settings');
    end if;
    if not arcade_multiplayer.take_limit(actor, 'create', 8, interval '1 hour') then
      return jsonb_build_object('code', 'create_limit');
    end if;
    loop
      room_code := upper(substr(gen_random_uuid()::text, 1, 6));
      insert into arcade_multiplayer.lobbies (code, host, game, capacity, host_until, expires_at)
      values (room_code, actor, p_game, p_capacity, stamp + interval '150 seconds', stamp + interval '8 hours')
      on conflict (code) do nothing returning * into room;
      exit when found;
    end loop;
    delete from arcade_multiplayer.members where player = actor;
    insert into arcade_multiplayer.members (player, lobby) values (actor, room.id);
    return jsonb_build_object('code', 'ok');
  end if;

  if p_action in ('join', 'accept', 'decline', 'revoke') then
    if p_action = 'join' then
      if not arcade_multiplayer.take_limit(actor, 'join', 8, interval '10 minutes') then
        return jsonb_build_object('code', 'join_limit');
      end if;
      if p_code is null or (p_code collate "C") !~ '^[a-fA-F0-9]{6}$' then
        return jsonb_build_object('code', 'invalid_code');
      end if;
      select i.* into invitation from arcade_multiplayer.invites i
      join arcade_multiplayer.lobbies l on l.id = i.lobby
      where l.code = upper(p_code) and i.recipient = actor;
      if not found then return jsonb_build_object('code', 'join_unavailable'); end if;
    else
      select i.* into invitation from arcade_multiplayer.invites i
      where i.id = p_invite and (case when p_action = 'revoke' then i.sender = actor else i.recipient = actor end);
      if not found then return jsonb_build_object('code', 'invite_unavailable'); end if;
    end if;

    if p_action in ('decline', 'revoke') then
      delete from arcade_multiplayer.invites where id = invitation.id;
      return jsonb_build_object('code', 'ok');
    end if;

    if invitation.expires_at <= stamp then return jsonb_build_object('code', 'invite_expired'); end if;
    if not arcade_multiplayer.friends(invitation.sender, actor) or not arcade_multiplayer.accepts_invites(actor)
        or arcade_multiplayer.blocked_in_lobby(actor, invitation.lobby) then
      return jsonb_build_object('code', 'invite_unavailable');
    end if;
    select * into room from arcade_multiplayer.lobbies where id = invitation.lobby;
    if not found or arcade_multiplayer.status(room) <> 'waiting' or least(room.host_until, room.expires_at) <= stamp then
      return jsonb_build_object('code', 'lobby_closed');
    end if;
    if existing is not null then return jsonb_build_object('code', 'already_member'); end if;
    if (select count(*) from arcade_multiplayer.members where lobby = room.id) >= room.capacity then
      return jsonb_build_object('code', 'lobby_full');
    end if;
    delete from arcade_multiplayer.members where player = actor;
    insert into arcade_multiplayer.members (player, lobby) values (actor, room.id);
    delete from arcade_multiplayer.invites where id = invitation.id;
    return jsonb_build_object('code', 'ok');
  end if;

  select l.* into room from arcade_multiplayer.members m
  join arcade_multiplayer.lobbies l on l.id = m.lobby
  where m.player = actor and l.id = p_lobby;
  if not found or arcade_multiplayer.blocked_in_lobby(actor, p_lobby) then
    return jsonb_build_object('code', 'lobby_unavailable');
  end if;
  state_now := arcade_multiplayer.status(room);
  if state_now in ('waiting', 'starting', 'running') and least(room.host_until, room.expires_at) <= stamp then
    state_now := 'expired';
  end if;
  if p_action = 'leave' then
    if room.host = actor and state_now in ('waiting', 'starting', 'running') then
      update arcade_multiplayer.lobbies set state = 'ended', starts_at = null where id = room.id;
    end if;
    delete from arcade_multiplayer.members where player = actor;
    perform arcade_multiplayer.end_short_test(room.id);
    return jsonb_build_object('code', 'ok');
  end if;
  if p_action = 'ready' then
    if state_now <> 'waiting' then return jsonb_build_object('code', 'lobby_closed'); end if;
    if p_enabled is null then return jsonb_build_object('code', 'invalid_action'); end if;
    update arcade_multiplayer.members set ready = p_enabled where player = actor;
    return jsonb_build_object('code', 'ok');
  end if;
  if room.host <> actor then return jsonb_build_object('code', 'host_required'); end if;
  if p_action = 'close' then
    if state_now = 'expired' then return jsonb_build_object('code', 'lobby_closed'); end if;
    update arcade_multiplayer.lobbies set state = 'ended', starts_at = null where id = room.id;
    return jsonb_build_object('code', 'ok');
  end if;
  if state_now <> 'waiting' then return jsonb_build_object('code', 'lobby_closed'); end if;

  if p_action = 'invite' then
    if p_player is null or p_player = actor or not arcade_multiplayer.friends(actor, p_player)
      or not arcade_multiplayer.accepts_invites(p_player) or arcade_multiplayer.blocked_in_lobby(p_player, room.id) then
      return jsonb_build_object('code', 'invite_unavailable');
    end if;
    if exists (select 1 from arcade_multiplayer.members where player = p_player and lobby = room.id) then
      return jsonb_build_object('code', 'already_member');
    end if;
    if exists (select 1 from arcade_multiplayer.invites
      where lobby = room.id and recipient = p_player and expires_at > stamp) then
      return jsonb_build_object('code', 'already_invited');
    end if;
    if not arcade_multiplayer.take_limit(actor, 'invite', 12, interval '1 hour') then
      return jsonb_build_object('code', 'invite_limit');
    end if;
    if not arcade_multiplayer.take_limit(p_player, 'receive', 20, interval '1 hour') then
      return jsonb_build_object('code', 'invite_unavailable');
    end if;
    insert into arcade_multiplayer.invites (lobby, sender, recipient, expires_at)
    values (room.id, actor, p_player, stamp + interval '10 minutes')
    on conflict (lobby, recipient) do update set id = excluded.id, expires_at = excluded.expires_at;
  elsif p_action = 'kick' then
    if p_player is null or p_player = actor then return jsonb_build_object('code', 'invalid_action'); end if;
    delete from arcade_multiplayer.members where player = p_player and lobby = room.id;
    if not found then return jsonb_build_object('code', 'lobby_unavailable'); end if;
    delete from arcade_multiplayer.invites where lobby = room.id and recipient = p_player;
  elsif p_action = 'settings' then
    select count(*) into roster_size from arcade_multiplayer.members where lobby = room.id;
    if p_capacity is null or p_capacity not between 2 and 8 or p_capacity < roster_size then
      return jsonb_build_object('code', 'invalid_settings');
    end if;
    update arcade_multiplayer.lobbies set capacity = p_capacity where id = room.id;
  elsif p_action = 'start_test' then
    select count(*) into roster_size from arcade_multiplayer.members where lobby = room.id;
    if roster_size < 2 or exists (select 1 from arcade_multiplayer.members where lobby = room.id and not ready) then
      return jsonb_build_object('code', 'not_ready');
    end if;
    update arcade_multiplayer.lobbies set state = 'starting', starts_at = stamp + interval '15 seconds' where id = room.id;
  end if;
  return jsonb_build_object('code', 'ok');
end
$$;

revoke all on all functions in schema arcade_multiplayer from public, anon, authenticated;
revoke all on function public.arcade_multiplayer_dashboard(boolean),
  public.arcade_multiplayer_command(text, uuid, uuid, uuid, text, text, integer, boolean)
  from public, anon, authenticated;
grant execute on function public.arcade_multiplayer_dashboard(boolean),
  public.arcade_multiplayer_command(text, uuid, uuid, uuid, text, text, integer, boolean) to authenticated;

notify pgrst, 'reload schema';
commit;
