-- ============================================================================
-- Security hardening (2027-01-02) — additive/restrictive only, safe to re-run.
--   1. app_settings: anonymous SELECT limited to known presentation keys
--      (hero_video, showreel_video) instead of USING (true) for every future key.
--   2. Supabase Storage: object LISTING via the API becomes admin-only.
--      Public bucket URLs keep working (public buckets serve /object/public/*
--      without a SELECT policy); this only stops anonymous enumeration of keys.
--   3. Length/format CHECK constraints on projects + testimonials fields.
--   4. reorder_projects: cap the id array (defense against huge payloads).
--   5. submit_contact_message: rate-limit key uses the LAST x-forwarded-for hop
--      (appended by the trusted proxy) instead of the first, client-claimable one.
-- No tables/columns/data are dropped or altered destructively.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. app_settings public-read allow-list
-- ----------------------------------------------------------------------------
drop policy if exists "Public can read app settings" on public.app_settings;
drop policy if exists "Public can read presentation settings" on public.app_settings;
create policy "Public can read presentation settings"
  on public.app_settings for select
  to anon, authenticated
  using (key in ('hero_video', 'showreel_video'));

-- ----------------------------------------------------------------------------
-- 2. Storage: admins only may enumerate objects through the Storage API
-- ----------------------------------------------------------------------------
drop policy if exists "Project media is publicly readable" on storage.objects;
drop policy if exists "Admins can list project media" on storage.objects;
create policy "Admins can list project media"
  on storage.objects for select
  to authenticated
  using (
    bucket_id in ('project-videos', 'project-thumbnails')
    and (select public.is_admin())
  );

-- ----------------------------------------------------------------------------
-- 3. Field length/format constraints (values verified against live data first)
-- ----------------------------------------------------------------------------
do $$
begin
  alter table public.projects
    add constraint projects_description_len
    check (description is null or char_length(description) <= 2000);
exception when duplicate_object then null;
end $$;

do $$
begin
  alter table public.projects
    add constraint projects_video_url_len
    check (video_url is null or char_length(video_url) <= 2048);
exception when duplicate_object then null;
end $$;

do $$
begin
  alter table public.projects
    add constraint projects_thumbnail_url_len
    check (thumbnail_url is null or char_length(thumbnail_url) <= 2048);
exception when duplicate_object then null;
end $$;

do $$
begin
  alter table public.projects
    add constraint projects_poster_url_len
    check (poster_url is null or char_length(poster_url) <= 2048);
exception when duplicate_object then null;
end $$;

do $$
begin
  alter table public.projects
    add constraint projects_duration_label_len
    check (duration_label is null or char_length(duration_label) <= 32);
exception when duplicate_object then null;
end $$;

do $$
begin
  alter table public.projects
    add constraint projects_aspect_ratio_fmt
    check (
      aspect_ratio is null
      or aspect_ratio ~ '^\d{1,3}(\.\d+)?\s*/\s*\d{1,3}(\.\d+)?$'
    );
exception when duplicate_object then null;
end $$;

do $$
begin
  alter table public.projects
    add constraint projects_tags_len
    check (tags is null or cardinality(tags) <= 20);
exception when duplicate_object then null;
end $$;

do $$
begin
  alter table public.testimonials
    add constraint testimonials_image_url_len
    check (image_url is null or char_length(image_url) <= 2048);
exception when duplicate_object then null;
end $$;

-- ----------------------------------------------------------------------------
-- 4. reorder_projects: reject absurd array sizes (same body + one guard)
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

  if array_length(p_ids, 1) > 1000 then
    raise exception 'Too many project ids' using errcode = '22023';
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
-- 5. submit_contact_message: rate-limit on the LAST forwarded hop
--    (identical validation/limits; only v_ip derivation changes)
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
  if v_name ~ '[[:cntrl:]]'
     or v_subject ~ '[[:cntrl:]]'
     or translate(v_message, E'\n\t', '') ~ '[[:cntrl:]]' then
    raise exception 'contact_invalid' using errcode = 'P0001';
  end if;

  -- 3) Rate limiting. The gateway appends the real peer IP as the LAST
  --    x-forwarded-for hop; earlier entries are client-claimable, so key on the last.
  begin
    v_headers := coalesce(current_setting('request.headers', true), '{}')::jsonb;
  exception when others then
    v_headers := '{}'::jsonb;
  end;
  v_ip := btrim(
    (string_to_array(coalesce(v_headers ->> 'x-forwarded-for', ''), ','))[
      cardinality(string_to_array(coalesce(v_headers ->> 'x-forwarded-for', ''), ','))
    ]
  );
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
