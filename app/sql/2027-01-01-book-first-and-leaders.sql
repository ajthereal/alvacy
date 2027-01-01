-- NOT APPLIED YET. Written 1 Jan 2027 for the book-first version of the Transform app (version 7).
-- Run it once at go-live, before the new app files are published, as migration book_first_and_leaders.
--
-- Safety: this file only ADDS. It creates one new table, new functions and new policies. It does not drop,
-- rename or change any existing table, column, function or policy. Postgres joins policies of the same kind
-- with OR, so a new policy can only let more of the right people in; everything that works today keeps
-- working exactly as it does. Every new policy is limited to a leader's own coaches inside the same team,
-- so separate teams still never see each other.
--
-- What it adds:
--   1. coach_uplines: who a coach reports to (their leader). A leader can have leaders under them.
--   2. A leader sees the clients of every coach under them: numbers, meals, comments, and the book page photos.
--      Body photos (front, back, left, right, modest, Omron screens) stay with the client and their coach,
--      unless the coach records in Setup that the client agreed to share them (clients.plan.photos_leader).
--   3. A leader can type or scan the book for a coach who works on paper: reviews, book photos, client details.
--   4. can_log_client(): used by the ai edge function to read a book page for such a leader.
-- The book number, page and "paper only" switch live in clients.plan (jsonb), which coaches can already
-- change, so they need nothing here. A photo of a book page is a photos row with kind 'book'.

-- 1. Who reports to whom -----------------------------------------------------------------------------------
create table if not exists public.coach_uplines (
  coach_id   uuid primary key references public.profiles(id) on delete cascade,
  leader_id  uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint coach_uplines_not_self check (coach_id <> leader_id)
);
create index if not exists coach_uplines_leader_id_idx on public.coach_uplines (leader_id);
alter table public.coach_uplines enable row level security;

-- both people must be coaches (or the admin) of one team; the team leader or the admin sets it
create or replace function public.same_team_coaches(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles pa join public.profiles pb on pb.team_id = pa.team_id
                 where pa.id = a and pb.id = b and pa.team_id is not null
                   and pa.role in ('coach', 'admin') and pb.role in ('coach', 'admin'))
$$;
create or replace function public.can_set_upline(p_coach uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin()
      or exists (select 1 from public.profiles p join public.teams t on t.id = p.team_id
                 where p.id = p_coach and t.leader_id = auth.uid())
$$;
revoke all on function public.same_team_coaches(uuid, uuid), public.can_set_upline(uuid) from public, anon;
grant execute on function public.same_team_coaches(uuid, uuid), public.can_set_upline(uuid) to authenticated;

create policy coach_uplines_select on public.coach_uplines for select to authenticated
  using (public.same_team_coaches(coach_id, auth.uid()));
create policy coach_uplines_insert on public.coach_uplines for insert to authenticated
  with check (public.can_set_upline(coach_id) and public.same_team_coaches(coach_id, leader_id));
create policy coach_uplines_update on public.coach_uplines for update to authenticated
  using (public.can_set_upline(coach_id))
  with check (public.can_set_upline(coach_id) and public.same_team_coaches(coach_id, leader_id));
create policy coach_uplines_delete on public.coach_uplines for delete to authenticated
  using (public.can_set_upline(coach_id));
grant select, insert, update, delete on public.coach_uplines to authenticated;

-- 2. Coaches under me, at every level, in my own team only ------------------------------------------------
create or replace function public.downline_coach_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  with recursive d(id, depth) as (
    select u.coach_id, 1 from public.coach_uplines u
    where u.leader_id = auth.uid() and public.same_team_coaches(u.coach_id, auth.uid())
    union
    select u.coach_id, d.depth + 1 from public.coach_uplines u join d on u.leader_id = d.id
    where d.depth < 12 and public.same_team_coaches(u.coach_id, auth.uid())
  )
  select distinct id from d where id <> auth.uid()
$$;
-- their clients (never a coach's own record, never another team's client)
create or replace function public.downline_client_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select c.id from public.clients c
  where not c.is_self
    and c.main_coach_id in (select public.downline_coach_ids())
    and c.team_id = (select p.team_id from public.profiles p where p.id = auth.uid())
$$;
-- clients whose coach recorded that the client agreed to show body photos to the leaders above
create or replace function public.leader_photo_client_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select c.id from public.clients c
  where c.id in (select public.downline_client_ids()) and coalesce((c.plan ->> 'photos_leader')::boolean, false)
$$;
create or replace function public.can_log_client(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.can_coach_client(cid) or cid in (select public.downline_client_ids())
$$;
revoke all on function public.downline_coach_ids(), public.downline_client_ids(), public.leader_photo_client_ids(), public.can_log_client(uuid) from public, anon;
grant execute on function public.downline_coach_ids(), public.downline_client_ids(), public.leader_photo_client_ids(), public.can_log_client(uuid) to authenticated;

-- 3. New policies (added next to the existing ones, which stay as they are) --------------------------------
create policy clients_select_downline   on public.clients        for select to authenticated using (id in (select public.downline_client_ids()));
create policy clients_update_downline   on public.clients        for update to authenticated
  using (id in (select public.downline_client_ids())) with check (id in (select public.downline_client_ids()));
create policy helpers_select_downline   on public.client_helpers for select to authenticated using (client_id in (select public.downline_client_ids()));
create policy reviews_select_downline   on public.reviews        for select to authenticated using (client_id in (select public.downline_client_ids()));
create policy reviews_insert_downline   on public.reviews        for insert to authenticated
  with check (kind <> 'self' and created_by = auth.uid() and client_id in (select public.downline_client_ids()));
create policy reviews_update_downline   on public.reviews        for update to authenticated
  using (kind <> 'self' and client_id in (select public.downline_client_ids()))
  with check (kind <> 'self' and client_id in (select public.downline_client_ids()));
create policy posts_select_downline     on public.posts          for select to authenticated using (client_id in (select public.downline_client_ids()));
create policy comments_select_downline  on public.comments       for select to authenticated using (client_id in (select public.downline_client_ids()));
create policy comments_insert_downline  on public.comments       for insert to authenticated
  with check (author_id = auth.uid() and client_id in (select public.downline_client_ids()));
create policy reactions_select_downline on public.reactions      for select to authenticated using (client_id in (select public.downline_client_ids()));
create policy reactions_insert_downline on public.reactions      for insert to authenticated
  with check (author_id = auth.uid() and client_id in (select public.downline_client_ids()));
create policy photos_select_downline    on public.photos         for select to authenticated using (
  (kind in ('meal', 'book') and client_id in (select public.downline_client_ids()))
  or client_id in (select public.leader_photo_client_ids())
);
create policy photos_insert_downline    on public.photos         for insert to authenticated
  with check (kind = 'book' and created_by = auth.uid() and client_id in (select public.downline_client_ids()));

-- storage: the same rules for the files in the photos bucket (<client id>/<file>.jpg)
create or replace function public.can_open_downline_photo(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select split_part(p_path, '/', 1) in (select x::text from public.leader_photo_client_ids() x)
      or exists (select 1 from public.photos p where p.path = p_path and p.kind in ('meal', 'book')
                 and p.client_id in (select public.downline_client_ids()))
$$;
create or replace function public.can_write_downline_photo(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select split_part(p_path, '/', 1) in (select x::text from public.downline_client_ids() x)
$$;
revoke all on function public.can_open_downline_photo(text), public.can_write_downline_photo(text) from public, anon;
grant execute on function public.can_open_downline_photo(text), public.can_write_downline_photo(text) to authenticated;
create policy photos_obj_select_downline on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.can_open_downline_photo(name));
create policy photos_obj_insert_downline on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.can_write_downline_photo(name));

-- Check after running (as AJ, then as a test coach): the row counts each person sees in clients, reviews,
-- posts and photos are the same as before, as long as nobody has a leader set in coach_uplines yet.
