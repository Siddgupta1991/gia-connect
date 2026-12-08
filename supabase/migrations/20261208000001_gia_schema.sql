-- GIA Connect Stage 2 schema.
-- Clients READ through Row Level Security. Every WRITE goes through the `api` Edge Function,
-- which runs the same tested rules as the app (src/domain) with the service role.

create extension if not exists pgcrypto;

-- ---------- Tables ----------

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  username text not null unique,
  name text not null,
  mobile text not null,
  industry_name text not null,
  plot_no text not null,
  role text not null default 'member' check (role in ('member', 'moderator', 'admin')),
  created_at timestamptz not null default now()
);

create sequence public.complaint_number_seq start 101;

create table public.complaints (
  id uuid primary key default gen_random_uuid(),
  number integer not null unique,
  category text not null check (category in ('road', 'water', 'dead_animal', 'parking', 'other')),
  sub_category text not null,
  location text not null,
  location_key text not null,
  description text not null,
  severity text check (severity in ('low', 'medium', 'high', 'critical')),
  status text not null check (status in ('open', 'in_progress', 'fixed', 'resolved')),
  created_by uuid not null references public.profiles (id),
  participant_ids uuid[] not null default '{}',
  joined_by_ids uuid[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  resolved_at timestamptz,
  resolved_by uuid references public.profiles (id),
  chat_deleted boolean not null default false,
  attachments jsonb not null default '[]'
);
create index complaints_updated_idx on public.complaints (updated_at desc);
create index complaints_location_idx on public.complaints (category, location_key);
create index complaints_participants_idx on public.complaints using gin (participant_ids);
create index complaints_joined_idx on public.complaints using gin (joined_by_ids);

create table public.messages (
  id uuid primary key default gen_random_uuid(),
  complaint_id uuid not null references public.complaints (id) on delete cascade,
  sender_id uuid references public.profiles (id),
  kind text not null check (kind in ('text', 'system')),
  text text not null default '',
  attachments jsonb,
  created_at timestamptz not null default now()
);
create index messages_complaint_idx on public.messages (complaint_id, created_at);

create table public.broadcasts (
  id uuid primary key default gen_random_uuid(),
  sent_by uuid not null references public.profiles (id),
  title text not null,
  body text not null,
  audience text not null check (audience in ('everyone', 'members', 'moderators', 'selected', 'complaint')),
  recipient_ids uuid[] not null default '{}',
  complaint_id uuid references public.complaints (id) on delete set null,
  created_at timestamptz not null default now()
);

create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  to_user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null,
  title text not null,
  body text not null,
  complaint_id uuid references public.complaints (id) on delete cascade,
  broadcast_id uuid references public.broadcasts (id) on delete cascade,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_user_idx on public.notifications (to_user_id, created_at desc);
create index notifications_broadcast_idx on public.notifications (broadcast_id);

-- Which complaint a stored photo or video belongs to, so Storage can apply the visibility rule.
create table public.media_objects (
  path text primary key,
  complaint_id uuid not null references public.complaints (id) on delete cascade,
  message_id uuid references public.messages (id) on delete cascade,
  owner_id uuid not null references public.profiles (id),
  created_at timestamptz not null default now()
);
create index media_objects_complaint_idx on public.media_objects (complaint_id);

create table public.push_tokens (
  token text primary key,
  user_id uuid not null references public.profiles (id) on delete cascade,
  platform text not null,
  updated_at timestamptz not null default now()
);
create index push_tokens_user_idx on public.push_tokens (user_id);

-- ---------- Rule helpers (mirror src/domain/visibility.ts) ----------

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

create or replace function public.can_view_complaint(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() or exists (
    select 1 from public.complaints c
    where c.id = cid
      and (c.created_by = auth.uid() or auth.uid() = any (c.participant_ids) or auth.uid() = any (c.joined_by_ids))
  );
$$;

create or replace function public.next_complaint_number() returns integer
language sql security definer set search_path = public as $$
  select nextval('public.complaint_number_seq')::integer;
$$;
revoke execute on function public.next_complaint_number() from public, anon, authenticated;

create or replace function public.set_next_complaint_number(n integer) returns void
language sql security definer set search_path = public as $$
  select setval('public.complaint_number_seq', n, false);
$$;
revoke execute on function public.set_next_complaint_number(integer) from public, anon, authenticated;

-- ---------- Row Level Security: read only for clients ----------

alter table public.profiles enable row level security;
alter table public.complaints enable row level security;
alter table public.messages enable row level security;
alter table public.broadcasts enable row level security;
alter table public.notifications enable row level security;
alter table public.media_objects enable row level security;
alter table public.push_tokens enable row level security;

create policy "signed in users see people" on public.profiles
  for select to authenticated using (true);

create policy "visible complaints" on public.complaints
  for select to authenticated
  using (public.is_admin() or created_by = auth.uid() or auth.uid() = any (participant_ids) or auth.uid() = any (joined_by_ids));

create policy "messages of visible complaints" on public.messages
  for select to authenticated using (public.can_view_complaint(complaint_id));

create policy "admin sees broadcasts" on public.broadcasts
  for select to authenticated using (public.is_admin());

create policy "own notifications, admin sees all" on public.notifications
  for select to authenticated using (to_user_id = auth.uid() or public.is_admin());

create policy "media of visible complaints" on public.media_objects
  for select to authenticated using (public.can_view_complaint(complaint_id));

create policy "own push tokens" on public.push_tokens
  for select to authenticated using (user_id = auth.uid());

-- No insert, update or delete policies: those go through the api function (service role).

-- ---------- Storage: private bucket for photos and videos ----------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('media', 'media', false, 52428800, array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif', 'video/mp4', 'video/quicktime', 'video/3gpp', 'video/webm'])
on conflict (id) do nothing;

-- Uploads go to uploads/<user id>/<file>. People may only upload into their own folder.
create policy "upload own media" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = 'uploads' and (storage.foldername(name))[2] = auth.uid()::text);

-- People may delete their own uploads (used when a send fails after uploading).
create policy "delete own uploads" on storage.objects
  for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = 'uploads' and (storage.foldername(name))[2] = auth.uid()::text);

-- A file can be read by its uploader, or by anyone who can see the complaint it is attached to.
create policy "read visible media" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'media' and (
      (storage.foldername(name))[2] = auth.uid()::text
      or exists (select 1 from public.media_objects m where m.path = name and public.can_view_complaint(m.complaint_id))
    )
  );

-- ---------- Realtime: screens refresh when these change ----------

alter table public.complaints replica identity full;
alter table public.messages replica identity full;
alter table public.notifications replica identity full;
alter publication supabase_realtime add table public.complaints, public.messages, public.notifications;
