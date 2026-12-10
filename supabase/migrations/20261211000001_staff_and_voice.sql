-- 1.5.0: sub-admins created by the admin, and voice notes.

-- Sub-admins and admins created by the admin may have no GIA membership number.
-- Only real numbers must be unique.
drop index if exists public.profile_private_membership_key;
create unique index profile_private_membership_key
  on public.profile_private (regexp_replace(upper(membership_no), '[^A-Z0-9]', '', 'g'))
  where regexp_replace(upper(membership_no), '[^A-Z0-9]', '', 'g') <> '';

-- Voice notes: m4a from phones, webm from browsers.
update storage.buckets
set allowed_mime_types = array[
  'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
  'video/mp4', 'video/quicktime', 'video/3gpp', 'video/webm',
  'audio/mp4', 'audio/webm', 'audio/aac', 'audio/mpeg'
]
where id = 'media';
