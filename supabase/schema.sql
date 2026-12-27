-- ============================================================================
--  Omar Yasser Portfolio — Supabase schema
--  ---------------------------------------------------------------------------
--  Run this whole file once in:  Supabase Dashboard → SQL Editor → New query
--  It is safe to run again (tables, functions, triggers, policies, buckets are
--  all created idempotently).
--
--  What it creates
--    1. public.admin_users     — allow-list of accounts that may manage content
--    2. public.projects        — the portfolio projects shown on the public site
--    3. RLS policies           — anyone may read PUBLISHED projects; only admins
--                                (rows in admin_users) may insert / update / delete
--    4. reorder_projects()     — atomic drag-and-drop ordering (portfolio + reels)
--    5. Storage buckets        — "project-videos" and "project-thumbnails"
--                                (public read, admin-only write/delete)
--
--  After running this file:
--    • run supabase/seed.sql to publish the 18 projects that ship with the site
--    • create your admin user (Authentication → Users → Add user) and add the
--      last snippet of this file (section 6) to public.admin_users
-- ============================================================================


-- ----------------------------------------------------------------------------
--  1. Admin allow-list
-- ----------------------------------------------------------------------------
create table if not exists public.admin_users (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  email      text,
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;

-- True only for signed-in users whose id is listed in admin_users.
-- SECURITY DEFINER so policies can call it without recursive RLS checks.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.admin_users a
    where a.user_id = auth.uid()
  );
$$;

revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- An authenticated user may check their own admin row (used by /admin/ after login).
-- Nobody can add themselves to the allow-list through the API: rows are managed
-- only from the SQL editor / dashboard (or the service role key).
drop policy if exists "Admins can read their own admin row" on public.admin_users;
create policy "Admins can read their own admin row"
  on public.admin_users
  for select
  to authenticated
  using (user_id = (select auth.uid()));

-- Signed-in users may query the table, but RLS above only ever returns their own row.
-- anon has no privilege at all, and nobody has INSERT/UPDATE/DELETE through the API.
revoke all on public.admin_users from anon;
grant select on public.admin_users to authenticated;


-- ----------------------------------------------------------------------------
--  2. Projects
-- ----------------------------------------------------------------------------
create table if not exists public.projects (
  id               text primary key,
  title            text not null check (char_length(title) between 1 and 160),
  description      text not null default '',
  category         text not null check (category in ('commercial', 'social', 'cinematic', 'documentary', 'motion', 'promotional')),
  video_url        text not null,
  thumbnail_url    text,
  poster_url       text,
  orientation      text not null default 'portrait' check (orientation in ('portrait', 'landscape')),
  aspect_ratio     text not null default '9 / 16',
  duration_label   text not null default '00:00',
  duration_seconds numeric(10, 2) not null default 0,
  tags             text[] not null default '{}',
  featured         boolean not null default false,   -- shows a "Featured" badge on the public card
  published        boolean not null default true,    -- only published projects are visible on the public site
  sort_order       integer not null default 0,       -- Selected Work / Motion order (ascending)
  reels_order      integer,                          -- non-null = listed in the Selected Reels carousel (ascending)
  video_path       text,                             -- Storage object path (null for bundled demo media)
  thumbnail_path   text,                             -- Storage object path (null for bundled demo media)
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

create index if not exists projects_published_sort_idx
  on public.projects (published, sort_order, created_at);

create index if not exists projects_reels_idx
  on public.projects (reels_order)
  where reels_order is not null;

alter table public.projects enable row level security;

-- Keep updated_at fresh on every edit.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = public
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists projects_set_updated_at on public.projects;
create trigger projects_set_updated_at
  before update on public.projects
  for each row execute function public.set_updated_at();

-- Table privileges (Supabase grants these by default; explicit for clarity).
grant select on public.projects to anon, authenticated;
grant insert, update, delete on public.projects to authenticated;


-- ----------------------------------------------------------------------------
--  3. Row Level Security — projects
--     • anon + authenticated : SELECT only rows where published = true
--     • authenticated admin  : full read (including drafts) + insert/update/delete
-- ----------------------------------------------------------------------------
drop policy if exists "Published projects are public" on public.projects;
create policy "Published projects are public"
  on public.projects
  for select
  to anon, authenticated
  using (published = true or (select public.is_admin()));

drop policy if exists "Admins can insert projects" on public.projects;
create policy "Admins can insert projects"
  on public.projects
  for insert
  to authenticated
  with check ((select public.is_admin()));

drop policy if exists "Admins can update projects" on public.projects;
create policy "Admins can update projects"
  on public.projects
  for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "Admins can delete projects" on public.projects;
create policy "Admins can delete projects"
  on public.projects
  for delete
  to authenticated
  using ((select public.is_admin()));


-- ----------------------------------------------------------------------------
--  4. Atomic reordering
--     p_mode = 'portfolio' → rewrites sort_order (10, 20, 30, …)
--     p_mode = 'reels'     → rewrites reels_order (1, 2, 3, …)
--     Runs as a single transaction and refuses anyone who is not an admin.
-- ----------------------------------------------------------------------------
create or replace function public.reorder_projects(p_ids text[], p_mode text default 'portfolio')
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  i integer;
begin
  if not public.is_admin() then
    raise exception 'Only admins can reorder projects' using errcode = '42501';
  end if;

  if p_ids is null or coalesce(array_length(p_ids, 1), 0) = 0 then
    return;
  end if;

  if p_mode = 'reels' then
    for i in 1 .. array_length(p_ids, 1) loop
      update public.projects set reels_order = i where id = p_ids[i];
    end loop;
  elsif p_mode = 'portfolio' then
    for i in 1 .. array_length(p_ids, 1) loop
      update public.projects set sort_order = i * 10 where id = p_ids[i];
    end loop;
  else
    raise exception 'Unknown reorder mode: %', p_mode using errcode = '22023';
  end if;
end;
$$;

revoke all on function public.reorder_projects(text[], text) from public;
grant execute on function public.reorder_projects(text[], text) to authenticated;


-- ----------------------------------------------------------------------------
--  5. Storage — videos & thumbnails
--     Public buckets (anyone can play/download through the public URL),
--     but only admins may upload, overwrite or delete objects.
--     file_size_limit is the bucket maximum; the project-wide "Global file size
--     limit" in Storage → Settings still applies (50 MB on the free plan).
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('project-videos', 'project-videos', true, 524288000, array['video/mp4', 'video/webm', 'video/quicktime']),
  ('project-thumbnails', 'project-thumbnails', true, 10485760, array['image/webp', 'image/jpeg', 'image/png', 'image/avif'])
on conflict (id) do update
  set public             = excluded.public,
      file_size_limit    = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Project media is publicly readable" on storage.objects;
create policy "Project media is publicly readable"
  on storage.objects
  for select
  to anon, authenticated
  using (bucket_id in ('project-videos', 'project-thumbnails'));

drop policy if exists "Admins can upload project media" on storage.objects;
create policy "Admins can upload project media"
  on storage.objects
  for insert
  to authenticated
  with check (
    bucket_id in ('project-videos', 'project-thumbnails')
    and (select public.is_admin())
  );

drop policy if exists "Admins can update project media" on storage.objects;
create policy "Admins can update project media"
  on storage.objects
  for update
  to authenticated
  using (
    bucket_id in ('project-videos', 'project-thumbnails')
    and (select public.is_admin())
  )
  with check (
    bucket_id in ('project-videos', 'project-thumbnails')
    and (select public.is_admin())
  );

drop policy if exists "Admins can delete project media" on storage.objects;
create policy "Admins can delete project media"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id in ('project-videos', 'project-thumbnails')
    and (select public.is_admin())
  );


-- ----------------------------------------------------------------------------
--  6. Grant admin access to your own account
--     Create the user first: Authentication → Users → Add user
--     (enter email + password, tick "Auto Confirm User"), then run:
--
--     insert into public.admin_users (user_id, email)
--     select id, email from auth.users where email = 'YOUR_ADMIN_EMAIL'
--     on conflict (user_id) do nothing;
--
--     To revoke access later:
--     delete from public.admin_users where email = 'YOUR_ADMIN_EMAIL';
-- ----------------------------------------------------------------------------
