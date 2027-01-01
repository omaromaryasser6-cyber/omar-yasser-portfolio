-- ============================================================================
--  Omar Yasser Portfolio — Site content: Hero video setting + Client testimonials
--  ---------------------------------------------------------------------------
--  Additive migration. Never drops/truncates existing tables. Safe to re-run.
--
--    1. public.app_settings  — key/value JSON store for admin-managed site content
--                              (first key: 'hero_video' {video_url, poster_url, ...})
--    2. public.testimonials  — real client feedback screenshots managed in Admin
--
--  Public visitors can READ only what the site needs (all app_settings rows are
--  non-secret presentation data; testimonials only when is_visible). Only admins
--  (public.admin_users) can write. The service role bypasses RLS for Edge Functions.
-- ============================================================================

begin;

-- ----------------------------------------------------------------------------
-- 1. app_settings
-- ----------------------------------------------------------------------------
create table if not exists public.app_settings (
  key        text primary key,
  value      jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

alter table public.app_settings enable row level security;

revoke all on public.app_settings from anon;
revoke all on public.app_settings from authenticated;
grant select on public.app_settings to anon;
-- Table privileges are required in addition to the RLS policies below; only
-- public.admin_users can actually write because every write policy checks is_admin().
grant select, insert, update, delete on public.app_settings to authenticated;
grant all on public.app_settings to service_role;

drop policy if exists "Public can read app settings" on public.app_settings;
create policy "Public can read app settings"
  on public.app_settings
  for select
  to anon, authenticated
  using (true);

drop policy if exists "Admins can insert app settings" on public.app_settings;
create policy "Admins can insert app settings"
  on public.app_settings
  for insert
  to authenticated
  with check ((select public.is_admin()));

drop policy if exists "Admins can update app settings" on public.app_settings;
create policy "Admins can update app settings"
  on public.app_settings
  for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "Admins can delete app settings" on public.app_settings;
create policy "Admins can delete app settings"
  on public.app_settings
  for delete
  to authenticated
  using ((select public.is_admin()));

-- Keep updated_at fresh.
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists app_settings_touch_updated_at on public.app_settings;
create trigger app_settings_touch_updated_at
  before update on public.app_settings
  for each row execute function public.touch_updated_at();

-- ----------------------------------------------------------------------------
-- 2. testimonials
-- ----------------------------------------------------------------------------
create table if not exists public.testimonials (
  id              uuid primary key default gen_random_uuid(),
  image_url       text not null,
  image_path      text,
  image_storage   text not null default 'supabase'
                    check (image_storage in ('supabase', 'tigris', 'bundled')),
  caption         text check (caption is null or char_length(caption) <= 280),
  sort_order      integer not null default 0,
  is_visible      boolean not null default true,
  created_at      timestamptz not null default now()
);

create index if not exists testimonials_visible_order_idx
  on public.testimonials (is_visible, sort_order, created_at desc);

alter table public.testimonials enable row level security;

revoke all on public.testimonials from anon;
revoke all on public.testimonials from authenticated;
grant select on public.testimonials to anon, authenticated;
grant insert, update, delete on public.testimonials to authenticated;
grant all on public.testimonials to service_role;

-- Visitors see visible testimonials; admins see every row (including hidden).
drop policy if exists "Public can read visible testimonials" on public.testimonials;
create policy "Public can read visible testimonials"
  on public.testimonials
  for select
  to anon, authenticated
  using (is_visible = true or (select public.is_admin()));

drop policy if exists "Admins can insert testimonials" on public.testimonials;
create policy "Admins can insert testimonials"
  on public.testimonials
  for insert
  to authenticated
  with check ((select public.is_admin()));

drop policy if exists "Admins can update testimonials" on public.testimonials;
create policy "Admins can update testimonials"
  on public.testimonials
  for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "Admins can delete testimonials" on public.testimonials;
create policy "Admins can delete testimonials"
  on public.testimonials
  for delete
  to authenticated
  using ((select public.is_admin()));

-- Realtime updates for the public section / future admin live refresh.
do $$
begin
  alter publication supabase_realtime add table public.testimonials;
exception
  when duplicate_object then null;
  when undefined_object then null;
end
$$;

commit;
