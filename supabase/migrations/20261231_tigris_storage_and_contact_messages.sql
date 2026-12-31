-- ============================================================================
--  Omar Yasser Portfolio — Tigris storage metadata + contact messages
--  ---------------------------------------------------------------------------
--  Additive migration. It never drops or truncates an existing table and never
--  touches existing project rows / Storage objects beyond classifying media that
--  is clearly bundled with the static site.
--
--  Run once in:  Supabase Dashboard → SQL Editor → New query  (or psql)
--  Safe to run again (idempotent).
--
--  What it adds
--    1. projects.video_storage / projects.thumbnail_storage
--         'supabase' | 'tigris' | 'bundled'   (default 'supabase')
--    2. public.storage_migrations — audit + rollback data for legacy media that
--       is copied from Supabase Storage to Tigris (old files are never deleted)
--    3. public.contact_messages + RLS (admin-only read/update/delete; visitors
--       can only call the SECURITY DEFINER RPC submit_contact_message)
--    4. submit_contact_message() — validation, honeypot, timing, rate limit
--    5. Realtime publication for contact_messages (when the publication exists)
-- ============================================================================

begin;

-- The tigris-api Edge Function runs server-side with the service-role key and
-- checks admin membership in public.admin_users, reads/updates projects and
-- records storage_migrations. Grant it the privileges it needs (RLS does not
-- replace table privileges). Additive; no data is changed.
grant select on public.admin_users to service_role;
grant select, insert, update, delete on public.projects to service_role;

-- ----------------------------------------------------------------------------
--  1. Storage provider columns on projects
-- ----------------------------------------------------------------------------
alter table public.projects
  add column if not exists video_storage text not null default 'supabase',
  add column if not exists thumbnail_storage text not null default 'supabase';

alter table public.projects drop constraint if exists projects_video_storage_check;
alter table public.projects
  add constraint projects_video_storage_check
  check (video_storage in ('supabase', 'tigris', 'bundled'));

alter table public.projects drop constraint if exists projects_thumbnail_storage_check;
alter table public.projects
  add constraint projects_thumbnail_storage_check
  check (thumbnail_storage in ('supabase', 'tigris', 'bundled'));

-- Classify media that is bundled with the static site (no Storage path and no
-- Supabase Storage URL). This only labels existing rows; URLs are untouched.
update public.projects
   set video_storage = 'bundled'
 where video_storage = 'supabase'
   and video_path is null
   and (video_url is null or video_url not like '%/storage/v1/object/%');

update public.projects
   set thumbnail_storage = 'bundled'
 where thumbnail_storage = 'supabase'
   and thumbnail_path is null
   and (thumbnail_url is null or thumbnail_url not like '%/storage/v1/object/%');


-- ----------------------------------------------------------------------------
--  2. storage_migrations — safe legacy → Tigris migration records / rollback
-- ----------------------------------------------------------------------------
create table if not exists public.storage_migrations (
  id              uuid primary key default gen_random_uuid(),
  project_id      text not null references public.projects (id) on delete cascade,
  kind            text not null check (kind in ('video', 'thumbnail')),
  source_provider text not null default 'supabase' check (source_provider in ('supabase')),
  source_bucket   text not null,
  source_path     text not null,
  source_url      text not null,
  source_poster_url text,
  tigris_key      text not null,
  tigris_url      text not null,
  bytes           bigint not null default 0 check (bytes >= 0),
  status          text not null default 'copied' check (status in ('copied', 'reverted')),
  created_at      timestamptz not null default now(),
  reverted_at     timestamptz
);

-- Added after the first draft: the thumbnail migration also replaces poster_url and
-- must be able to restore its original value on rollback.
alter table public.storage_migrations add column if not exists source_poster_url text;

create index if not exists storage_migrations_project_idx
  on public.storage_migrations (project_id, kind, created_at desc);

alter table public.storage_migrations enable row level security;

drop policy if exists "Admins can read storage migrations" on public.storage_migrations;
create policy "Admins can read storage migrations"
  on public.storage_migrations
  for select
  to authenticated
  using ((select public.is_admin()));

drop policy if exists "Admins can insert storage migrations" on public.storage_migrations;
create policy "Admins can insert storage migrations"
  on public.storage_migrations
  for insert
  to authenticated
  with check ((select public.is_admin()));

drop policy if exists "Admins can update storage migrations" on public.storage_migrations;
create policy "Admins can update storage migrations"
  on public.storage_migrations
  for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "Admins can delete storage migrations" on public.storage_migrations;
create policy "Admins can delete storage migrations"
  on public.storage_migrations
  for delete
  to authenticated
  using ((select public.is_admin()));

revoke all on public.storage_migrations from anon;
grant select, insert, update, delete on public.storage_migrations to authenticated;
grant all on public.storage_migrations to service_role;


-- ----------------------------------------------------------------------------
--  3. contact_messages — visitor messages (private)
-- ----------------------------------------------------------------------------
create table if not exists public.contact_messages (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  email      text check (
               email is null
               or (char_length(email) <= 160 and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$')
             ),
  subject    text check (subject is null or char_length(subject) <= 140),
  message    text not null check (char_length(btrim(message)) between 10 and 4000),
  created_at timestamptz not null default now(),
  is_read    boolean not null default false,
  -- Salted hash of the submitter IP, used only for rate limiting. Never returned by the API.
  ip_hash    text
);

create index if not exists contact_messages_created_idx
  on public.contact_messages (created_at desc);

create index if not exists contact_messages_unread_idx
  on public.contact_messages (is_read, created_at desc);

create index if not exists contact_messages_rate_idx
  on public.contact_messages (ip_hash, created_at desc);

alter table public.contact_messages enable row level security;

-- Visitors (anon) get NO table privileges at all. They can only execute the
-- SECURITY DEFINER function below, which inserts a single validated row.
revoke all on public.contact_messages from anon;
revoke all on public.contact_messages from authenticated;
grant select, update, delete on public.contact_messages to authenticated;
grant all on public.contact_messages to service_role;

drop policy if exists "Admins can read contact messages" on public.contact_messages;
create policy "Admins can read contact messages"
  on public.contact_messages
  for select
  to authenticated
  using ((select public.is_admin()));

drop policy if exists "Admins can update contact messages" on public.contact_messages;
create policy "Admins can update contact messages"
  on public.contact_messages
  for update
  to authenticated
  using ((select public.is_admin()))
  with check ((select public.is_admin()));

drop policy if exists "Admins can delete contact messages" on public.contact_messages;
create policy "Admins can delete contact messages"
  on public.contact_messages
  for delete
  to authenticated
  using ((select public.is_admin()));

-- Make sure there is no stray INSERT policy for visitors.
drop policy if exists "Visitors can insert contact messages" on public.contact_messages;
drop policy if exists "Anyone can insert contact messages" on public.contact_messages;


-- ----------------------------------------------------------------------------
--  4. submit_contact_message() — the ONLY public write path
--
--  Protections:
--    • honeypot field must stay empty        (bots fill every input)
--    • form must take at least 1 second      (p_elapsed_ms)
--    • max 1 message / 15 s and 5 / 10 min   (per salted IP hash)
--    • duplicate text within 2 minutes is rejected
--    • strict length / email / newline validation
--  Raises SQLSTATE P0001 with a stable machine code as the message:
--    contact_spam | contact_rate_limited | contact_invalid
-- ----------------------------------------------------------------------------
create or replace function public.submit_contact_message(
  p_name       text,
  p_email      text default null,
  p_subject    text default null,
  p_message    text default null,
  p_honeypot   text default null,
  p_elapsed_ms integer default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_name     text := btrim(coalesce(p_name, ''));
  v_email    text := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_subject  text := nullif(btrim(coalesce(p_subject, '')), '');
  v_message  text := btrim(coalesce(p_message, ''));
  v_headers  jsonb;
  v_ip       text;
  v_ip_hash  text;
  v_count    integer;
  v_row      public.contact_messages;
begin
  -- 1) Bot checks first (cheap, no data written).
  if length(btrim(coalesce(p_honeypot, ''))) > 0
     or p_elapsed_ms is null
     or p_elapsed_ms < 1000
     or p_elapsed_ms > 86400000 then
    raise exception 'contact_spam' using errcode = 'P0001';
  end if;

  -- 2) Field validation.
  if char_length(v_name) < 1 or char_length(v_name) > 80 then
    raise exception 'contact_invalid' using errcode = 'P0001';
  end if;
  if v_email is not null and (
       char_length(v_email) > 160
       or v_email !~ '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'
     ) then
    raise exception 'contact_invalid' using errcode = 'P0001';
  end if;
  if v_subject is not null and char_length(v_subject) > 140 then
    raise exception 'contact_invalid' using errcode = 'P0001';
  end if;
  if char_length(v_message) < 10 or char_length(v_message) > 4000 then
    raise exception 'contact_invalid' using errcode = 'P0001';
  end if;
  -- No control characters other than newline / tab inside the message body.
  if v_name ~ '[[:cntrl:]]'
     or v_subject ~ '[[:cntrl:]]'
     or translate(v_message, E'\n\t', '') ~ '[[:cntrl:]]' then
    raise exception 'contact_invalid' using errcode = 'P0001';
  end if;

  -- 3) Rate limiting keyed on a salted hash of the first forwarded IP.
  begin
    v_headers := coalesce(current_setting('request.headers', true), '{}')::jsonb;
  exception when others then
    v_headers := '{}'::jsonb;
  end;
  v_ip := btrim(split_part(coalesce(v_headers ->> 'x-forwarded-for', ''), ',', 1));
  if v_ip = '' then
    v_ip := coalesce(nullif(v_headers ->> 'cf-connecting-ip', ''), 'unknown');
  end if;
  v_ip_hash := md5('omar-yasser-contact:' || v_ip);

  select count(*) into v_count
    from public.contact_messages
   where ip_hash = v_ip_hash
     and created_at > now() - interval '10 minutes';
  if v_count >= 5 then
    raise exception 'contact_rate_limited' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.contact_messages
     where ip_hash = v_ip_hash
       and created_at > now() - interval '15 seconds'
  ) then
    raise exception 'contact_rate_limited' using errcode = 'P0001';
  end if;

  if exists (
    select 1 from public.contact_messages
     where ip_hash = v_ip_hash
       and name = v_name
       and message = v_message
       and created_at > now() - interval '2 minutes'
  ) then
    raise exception 'contact_rate_limited' using errcode = 'P0001';
  end if;

  -- 4) Insert the validated message. is_read is always false for new messages.
  insert into public.contact_messages (name, email, subject, message, ip_hash)
  values (v_name, v_email, v_subject, v_message, v_ip_hash)
  returning * into v_row;

  return jsonb_build_object(
    'id', v_row.id,
    'created_at', v_row.created_at
  );
end;
$$;

revoke all on function public.submit_contact_message(text, text, text, text, text, integer) from public;
grant execute on function public.submit_contact_message(text, text, text, text, text, integer) to anon, authenticated;
grant execute on function public.submit_contact_message(text, text, text, text, text, integer) to service_role;


-- ----------------------------------------------------------------------------
--  5. Realtime — let the admin dashboard receive INSERT/UPDATE/DELETE events.
--     Realtime still enforces the RLS SELECT policy above, so visitors never
--     receive message payloads.
-- ----------------------------------------------------------------------------
alter table public.contact_messages replica identity full;

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    if not exists (
      select 1
        from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'contact_messages'
    ) then
      alter publication supabase_realtime add table public.contact_messages;
    end if;
  end if;
end;
$$;

commit;
