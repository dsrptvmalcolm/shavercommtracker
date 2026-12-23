-- Limits on point requests that hold however a row is written. The app's forms already refuse all of these.

alter table public.point_requests
  add constraint point_requests_note_length check (char_length(note) <= 5000),
  add constraint point_requests_link_length check (char_length(link) <= 5000),
  add constraint point_requests_reason_length check (char_length(decline_reason) <= 5000),
  -- No user or password before the site name: https://facebook.com@evil.com opens evil.com
  add constraint point_requests_link_site check (link ~* '^https?://[^/?#\\@\s]+([/?#\\]|$)');
