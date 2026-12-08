-- Hardening after the Supabase advisors:
-- 1. Move the rule helpers into a schema the API does not expose, so they cannot be called over REST.
-- 2. Wrap auth.uid() in (select ...) so policies evaluate it once per query, not per row.
-- 3. Index the remaining foreign keys.

create schema if not exists private;
grant usage on schema private to authenticated;

create or replace function private.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = (select auth.uid()) and role = 'admin');
$$;

create or replace function private.can_view_complaint(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select private.is_admin() or exists (
    select 1 from public.complaints c
    where c.id = cid
      and (c.created_by = (select auth.uid()) or (select auth.uid()) = any (c.participant_ids) or (select auth.uid()) = any (c.joined_by_ids))
  );
$$;

revoke all on function private.is_admin() from public, anon;
revoke all on function private.can_view_complaint(uuid) from public, anon;
grant execute on function private.is_admin() to authenticated;
grant execute on function private.can_view_complaint(uuid) to authenticated;

drop policy "visible complaints" on public.complaints;
create policy "visible complaints" on public.complaints
  for select to authenticated
  using (
    (select private.is_admin())
    or created_by = (select auth.uid())
    or (select auth.uid()) = any (participant_ids)
    or (select auth.uid()) = any (joined_by_ids)
  );

drop policy "messages of visible complaints" on public.messages;
create policy "messages of visible complaints" on public.messages
  for select to authenticated using (private.can_view_complaint(complaint_id));

drop policy "admin sees broadcasts" on public.broadcasts;
create policy "admin sees broadcasts" on public.broadcasts
  for select to authenticated using ((select private.is_admin()));

drop policy "own notifications, admin sees all" on public.notifications;
create policy "own notifications, admin sees all" on public.notifications
  for select to authenticated using (to_user_id = (select auth.uid()) or (select private.is_admin()));

drop policy "media of visible complaints" on public.media_objects;
create policy "media of visible complaints" on public.media_objects
  for select to authenticated using (private.can_view_complaint(complaint_id));

drop policy "own push tokens" on public.push_tokens;
create policy "own push tokens" on public.push_tokens
  for select to authenticated using (user_id = (select auth.uid()));

drop policy "upload own media" on storage.objects;
create policy "upload own media" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'media' and (storage.foldername(name))[1] = 'uploads' and (storage.foldername(name))[2] = (select auth.uid())::text);

drop policy "delete own uploads" on storage.objects;
create policy "delete own uploads" on storage.objects
  for delete to authenticated
  using (bucket_id = 'media' and (storage.foldername(name))[1] = 'uploads' and (storage.foldername(name))[2] = (select auth.uid())::text);

drop policy "read visible media" on storage.objects;
create policy "read visible media" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'media' and (
      (storage.foldername(name))[2] = (select auth.uid())::text
      or exists (select 1 from public.media_objects m where m.path = name and private.can_view_complaint(m.complaint_id))
    )
  );

drop function public.can_view_complaint(uuid);
drop function public.is_admin();

create index if not exists broadcasts_complaint_idx on public.broadcasts (complaint_id);
create index if not exists broadcasts_sent_by_idx on public.broadcasts (sent_by);
create index if not exists complaints_created_by_idx on public.complaints (created_by);
create index if not exists complaints_resolved_by_idx on public.complaints (resolved_by);
create index if not exists media_objects_message_idx on public.media_objects (message_id);
create index if not exists media_objects_owner_idx on public.media_objects (owner_id);
create index if not exists messages_sender_idx on public.messages (sender_id);
create index if not exists notifications_complaint_idx on public.notifications (complaint_id);
