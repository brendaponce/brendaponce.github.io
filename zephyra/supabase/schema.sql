-- Run this ONCE in Supabase: Dashboard → SQL Editor → New query → paste → Run.
-- Safe to run again later; it only adds what is missing.
--
-- Model: the website runs in the visitor's browser (GitHub Pages has no server), so the
-- browser talks to Supabase directly with the public publishable key. Security is enforced
-- HERE, by row-level security: everyone can READ photos, only admins can WRITE.

-- ─── 1) Tables ───────────────────────────────────────────────────────────────

create table if not exists public.photos (
  id          uuid primary key,
  title       text        not null default '',
  location    text        not null default '',
  taken_at    timestamptz not null default now(),
  created_at  timestamptz not null default now(),
  width       integer     not null,
  height      integer     not null,
  full_path   text        not null,
  thumb_path  text        not null
);
alter table public.photos add column if not exists location text not null default '';
create index if not exists photos_taken_at_idx on public.photos (taken_at desc, created_at desc);

-- Which page a photo belongs to: 'main' (the home wall) or 'prints' (the /prints page).
-- Every photo that already exists stays on 'main'. The site works before this runs (it treats a
-- missing column as 'main'), but uploading to Prints needs it.
alter table public.photos add column if not exists collection text not null default 'main';
alter table public.photos drop constraint if exists photos_collection_check;
alter table public.photos add constraint photos_collection_check check (collection in ('main', 'prints'));

-- Site settings (social links). One row per setting.
create table if not exists public.settings (
  key    text primary key,
  value  jsonb not null default '{}'::jsonb
);

-- Who is an admin. A row here = that Supabase Auth user may upload/edit/delete.
create table if not exists public.admins (
  user_id     uuid primary key references auth.users (id) on delete cascade,
  created_at  timestamptz not null default now()
);

-- ─── 2) Admin check ──────────────────────────────────────────────────────────

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to anon, authenticated;

-- ─── 2b) API access (table grants) ───────────────────────────────────────────
-- Works whether or not "Grant API access to new tables automatically" was ticked when the
-- project was created. Grants say which tables the browser can reach at all; the policies
-- in step 3 then decide which rows. Visitors (anon) get read-only access.

grant usage on schema public to anon, authenticated;
grant select on public.photos, public.settings to anon, authenticated;
grant insert, update, delete on public.photos, public.settings to authenticated;
grant select on public.admins to authenticated;

-- ─── 3) Row-level security ───────────────────────────────────────────────────

alter table public.photos   enable row level security;
alter table public.settings enable row level security;
alter table public.admins   enable row level security;

drop policy if exists "photos: anyone can view"    on public.photos;
drop policy if exists "photos: admins can insert"  on public.photos;
drop policy if exists "photos: admins can update"  on public.photos;
drop policy if exists "photos: admins can delete"  on public.photos;
create policy "photos: anyone can view"   on public.photos for select using (true);
create policy "photos: admins can insert" on public.photos for insert to authenticated with check (public.is_admin());
create policy "photos: admins can update" on public.photos for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "photos: admins can delete" on public.photos for delete to authenticated using (public.is_admin());

drop policy if exists "settings: anyone can view"   on public.settings;
drop policy if exists "settings: admins can insert" on public.settings;
drop policy if exists "settings: admins can update" on public.settings;
create policy "settings: anyone can view"   on public.settings for select using (true);
create policy "settings: admins can insert" on public.settings for insert to authenticated with check (public.is_admin());
create policy "settings: admins can update" on public.settings for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- A logged-in user can see only their own admins row (lets the site ask "am I an admin?").
-- Nobody can add/remove admins from the website; do it here in the SQL editor (step 5 below).
drop policy if exists "admins: see own row" on public.admins;
create policy "admins: see own row" on public.admins for select to authenticated using (user_id = auth.uid());

-- ─── 4) Photo storage ────────────────────────────────────────────────────────

-- Public bucket: anyone with a photo's link can view it (that is how the wall shows them).
-- Limited to JPEGs up to 15 MB, which is all the site ever uploads.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 15728640, array['image/jpeg'])
on conflict (id) do update
  set public = true, file_size_limit = 15728640, allowed_mime_types = array['image/jpeg'];

drop policy if exists "photos bucket: admins can upload" on storage.objects;
drop policy if exists "photos bucket: admins can change" on storage.objects;
drop policy if exists "photos bucket: admins can delete" on storage.objects;
create policy "photos bucket: admins can upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.is_admin());
create policy "photos bucket: admins can change" on storage.objects for update to authenticated
  using (bucket_id = 'photos' and public.is_admin()) with check (bucket_id = 'photos' and public.is_admin());
create policy "photos bucket: admins can delete" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.is_admin());

-- ─── 4b) Contact messages ────────────────────────────────────────────────────
-- Visitors can SEND a message (insert only); nobody but admins can read, mark or delete them.
-- Length checks are enforced here, so they hold no matter what the browser sends.

create table if not exists public.messages (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  name        text    not null check (char_length(name) between 1 and 100),
  email       text    not null check (char_length(email) between 3 and 200 and email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$'),
  message     text    not null check (char_length(message) between 1 and 5000),
  is_read     boolean not null default false
);
create index if not exists messages_created_idx on public.messages (created_at desc);
alter table public.messages enable row level security;

grant insert on public.messages to anon, authenticated;
grant select, update, delete on public.messages to authenticated;

drop policy if exists "messages: anyone can send"    on public.messages;
drop policy if exists "messages: admins can read"    on public.messages;
drop policy if exists "messages: admins can update"  on public.messages;
drop policy if exists "messages: admins can delete"  on public.messages;
create policy "messages: anyone can send"   on public.messages for insert to anon, authenticated with check (is_read = false);
create policy "messages: admins can read"   on public.messages for select to authenticated using (public.is_admin());
create policy "messages: admins can update" on public.messages for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "messages: admins can delete" on public.messages for delete to authenticated using (public.is_admin());

-- Spam brake: at most 20 messages per hour in total. Slows a flood without needing a server.
create or replace function public.limit_message_rate()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select count(*) from public.messages where created_at > now() - interval '1 hour') >= 20 then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  return new;
end;
$$;
revoke all on function public.limit_message_rate() from public;
drop trigger if exists messages_rate_limit on public.messages;
create trigger messages_rate_limit before insert on public.messages for each row execute function public.limit_message_rate();

-- ─── 5) Make yourself the admin (run AFTER creating your user) ───────────────
-- Dashboard → Authentication → Users → "Add user" → "Create new user" (tick Auto Confirm),
-- then run this with that same email. Run it as its own query.
--
--   insert into public.admins (user_id)
--   select id from auth.users where email = 'you@example.com'
--   on conflict do nothing;
