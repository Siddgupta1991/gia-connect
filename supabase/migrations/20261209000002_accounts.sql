-- Version 1.4.0: approval of members, full profiles, private contact details, account history.
-- Clients still only READ; every write goes through the api function with the service role.

-- ---------- Profiles: public part ----------
-- Visible (to approved people) in the directory and in complaints: name, company, designation, plot, photo, role.

alter table public.profiles alter column username drop not null;
alter table public.profiles
  add column designation text not null default 'owner' check (designation in ('owner', 'manager', 'staff')),
  add column photo_path text,
  add column status text not null default 'pending'
    check (status in ('pending', 'approved', 'rejected', 'suspended', 'deleted')),
  add column must_change_password boolean not null default false,
  add column pending_industry_name text,
  add column pending_membership_no text,
  add column approved_at timestamptz,
  add column approved_by uuid references public.profiles (id);

-- A deleted account keeps an anonymous profile row so old complaints still show "Deleted member".
alter table public.profiles drop constraint profiles_id_fkey;

-- ---------- Profiles: private part ----------
-- Contact details. Seen only by the person, the admin and moderators, and people who share a complaint with them.

create table public.profile_private (
  id uuid primary key references public.profiles (id) on delete cascade,
  email text not null,
  mobile text not null,
  address text not null,
  membership_no text not null
);
create unique index profile_private_email_key on public.profile_private (lower(email));
create unique index profile_private_mobile_key on public.profile_private (mobile);
-- "GIA-77" and "gia 77" are the same number.
create unique index profile_private_membership_key on public.profile_private (regexp_replace(upper(membership_no), '[^A-Z0-9]', '', 'g'));

-- Existing (demo) accounts: approved, with placeholder details that can be edited in the app.
insert into public.profile_private (id, email, mobile, address, membership_no)
select p.id,
       coalesce(u.email, p.username || '@users.gia-connect.app'),
       p.mobile,
       'Govindpura Industrial Area, Bhopal',
       'GIA-DEMO-' || row_number() over (order by p.created_at, p.username)
from public.profiles p
left join auth.users u on u.id = p.id;

update public.profiles set status = 'approved', approved_at = now();
alter table public.profiles drop column mobile;

-- ---------- History of account decisions ----------

create table public.account_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  kind text not null check (kind in (
    'registered', 'approved', 'rejected', 'suspended', 'reactivated', 'role_changed',
    'admin_handover', 'password_reset_by_admin', 'profile_change_requested', 'profile_change_approved',
    'profile_change_rejected', 'deleted'
  )),
  detail text not null default '',
  actor_id uuid references public.profiles (id),
  created_at timestamptz not null default now()
);
create index account_events_user_idx on public.account_events (user_id, created_at desc);
create index account_events_actor_idx on public.account_events (actor_id);
create index profiles_approved_by_idx on public.profiles (approved_by);

-- ---------- Rule helpers ----------

create or replace function private.is_approved() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and status = 'approved');
$$;

create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin' and status = 'approved');
$$;

create or replace function private.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role in ('admin', 'moderator') and status = 'approved'
  );
$$;

create or replace function private.can_view_complaint(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select private.is_admin() or (private.is_approved() and exists (
    select 1 from public.complaints c
    where c.id = cid
      and (c.created_by = (select auth.uid()) or (select auth.uid()) = any (c.participant_ids) or (select auth.uid()) = any (c.joined_by_ids))
  ));
$$;

-- True when the signed in person and `other` are both in at least one complaint.
create or replace function private.shares_complaint(other uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.complaints c
    where (array[c.created_by] || c.participant_ids || c.joined_by_ids) @> array[(select auth.uid()), other]
  );
$$;

revoke all on function private.is_approved() from public, anon;
revoke all on function private.is_staff() from public, anon;
revoke all on function private.shares_complaint(uuid) from public, anon;
grant execute on function private.is_approved() to authenticated;
grant execute on function private.is_staff() to authenticated;
grant execute on function private.shares_complaint(uuid) to authenticated;

-- ---------- Row Level Security ----------

alter table public.profile_private enable row level security;
alter table public.account_events enable row level security;

drop policy "signed in users see people" on public.profiles;
create policy "people visible to approved members" on public.profiles
  for select to authenticated
  using (
    id = (select auth.uid())
    or (select private.is_staff())
    or ((select private.is_approved()) and status in ('approved', 'suspended', 'deleted'))
  );

create policy "contact details for self, staff and complaint partners" on public.profile_private
  for select to authenticated
  using (
    id = (select auth.uid())
    or (select private.is_staff())
    or ((select private.is_approved()) and private.shares_complaint(id))
  );

create policy "admin sees account history" on public.account_events
  for select to authenticated using ((select private.is_admin()));

drop policy "visible complaints" on public.complaints;
create policy "visible complaints" on public.complaints
  for select to authenticated
  using (
    (select private.is_admin())
    or ((select private.is_approved()) and (
      created_by = (select auth.uid())
      or (select auth.uid()) = any (participant_ids)
      or (select auth.uid()) = any (joined_by_ids)
    ))
  );

-- ---------- Storage: all access now goes through the api function ----------
-- Uploads use one-time signed upload links and viewing uses signed links, both issued by the function
-- after it checks the rules. So phones get no direct rights on the bucket.

drop policy "upload own media" on storage.objects;
drop policy "delete own uploads" on storage.objects;
drop policy "read visible media" on storage.objects;

-- Profile updates (approval, edits) refresh open screens.
alter table public.profiles replica identity full;
alter publication supabase_realtime add table public.profiles;

-- ---------- Server-only helpers for the api function ----------

-- Checks a person's password without creating a session (admin handover, deleting an account).
create or replace function public.check_password(uid uuid, pw text)
returns boolean
language sql
security definer
set search_path = ''
as $$
  select coalesce(
    (select u.encrypted_password = extensions.crypt(pw, u.encrypted_password) from auth.users u where u.id = uid),
    false
  );
$$;

-- Signs a person out on every phone (password changed or reset, suspended, rejected).
create or replace function public.revoke_sessions(uid uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from auth.refresh_tokens where user_id = uid::text;
  delete from auth.sessions where user_id = uid;
end;
$$;

revoke all on function public.check_password(uuid, text) from public, anon, authenticated;
revoke all on function public.revoke_sessions(uuid) from public, anon, authenticated;
grant execute on function public.check_password(uuid, text) to service_role;
grant execute on function public.revoke_sessions(uuid) to service_role;
