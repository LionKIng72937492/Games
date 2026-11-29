begin;

-- Keep existing rows. Abort the transaction if their names collide.
lock table public.profiles in share row exclusive mode;
do $$
begin
  if exists (
    select 1
    from public.profiles
    where username is not null
    group by lower(username collate "C")
    having count(*) > 1
  ) then
    raise exception 'Profile mit gleichem Benutzernamen gefunden. Siehe SETUP.md.';
  end if;
end
$$;

create unique index if not exists arcade_profiles_username_ci_idx
  on public.profiles (lower(username collate "C"));

alter table public.profiles enable row level security;
alter table public.profiles alter column created_at set default now();

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass and conname = 'arcade_profiles_username_format'
  ) then
    alter table public.profiles add constraint arcade_profiles_username_format
      check (username is not null and (username collate "C") ~ '^[A-Za-z0-9_]{3,20}$') not valid;
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass and conname = 'arcade_profiles_avatar_catalog'
  ) then
    alter table public.profiles add constraint arcade_profiles_avatar_catalog
      check (avatar_url is null or avatar_url in (
        'shared/accounts/avatars/pilot.png',
        'shared/accounts/avatars/bot.png',
        'shared/accounts/avatars/invader.png',
        'shared/accounts/avatars/phoenix.png',
        'shared/accounts/avatars/phantom.png',
        'shared/accounts/avatars/nova.png'
      )) not valid;
  end if;
end
$$;

-- Recreate only this migration's policies. Existing policies are preserved.
drop policy if exists arcade_profiles_read on public.profiles;
create policy arcade_profiles_read on public.profiles
  for select to authenticated using ((select auth.uid()) is not null);

drop policy if exists arcade_profiles_read_signed_in on public.profiles;
create policy arcade_profiles_read_signed_in on public.profiles as restrictive
  for select to authenticated using ((select auth.uid()) is not null);

drop policy if exists arcade_profiles_insert on public.profiles;
create policy arcade_profiles_insert on public.profiles
  for insert to authenticated with check ((select auth.uid()) = id);

drop policy if exists arcade_profiles_insert_owner on public.profiles;
create policy arcade_profiles_insert_owner on public.profiles as restrictive
  for insert to authenticated with check ((select auth.uid()) = id);

drop policy if exists arcade_profiles_update on public.profiles;
create policy arcade_profiles_update on public.profiles
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

drop policy if exists arcade_profiles_update_owner on public.profiles;
create policy arcade_profiles_update_owner on public.profiles as restrictive
  for update to authenticated using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- Browser clients can read public profile fields and write only profile values.
revoke all privileges on public.profiles from public, anon, authenticated;
revoke all privileges (id, username, avatar_url, created_at)
  on public.profiles from public, anon, authenticated;
grant select (id, username, avatar_url, created_at) on public.profiles to authenticated;
grant insert (id, username, avatar_url), update (username, avatar_url)
  on public.profiles to authenticated;

commit;
