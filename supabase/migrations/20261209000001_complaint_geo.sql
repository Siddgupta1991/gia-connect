-- Exact GPS spot shared by the member when raising a complaint (optional).
-- Shape: {"lat": number, "lng": number, "accuracyM": number | null}. Written only by the api function.
alter table public.complaints add column geo jsonb;

alter table public.complaints add constraint complaints_geo_shape check (
  geo is null or (
    jsonb_typeof(geo -> 'lat') = 'number'
    and jsonb_typeof(geo -> 'lng') = 'number'
    and (geo ->> 'lat')::double precision between -90 and 90
    and (geo ->> 'lng')::double precision between -180 and 180
  )
);
