-- Coach's own tracking ("Me"), who can see what, separate teams, profile photos, sane number limits.
-- NOT applied yet (24 Dec 2026): waits for AJ to confirm. Apply as migration coach_tracking_and_privacy BEFORE the functions and the new app go live.

-- 1. A coach's own record is a clients row they own. Private unless they share it with their team leader.
alter table public.clients
  add column is_self boolean not null default false,
  add column share_with_leader boolean not null default false,
  add constraint clients_self_owner check (not is_self or (user_id is not null and user_id = main_coach_id));
grant update (share_with_leader) on public.clients to authenticated;

create function public.start_my_tracking(p_mode text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me public.profiles; cid uuid;
begin
  select * into me from public.profiles where id = auth.uid();
  if me.id is null or me.role not in ('coach', 'admin') or me.team_id is null then
    raise exception 'Only a coach in a team can start their own tracking.';
  end if;
  if p_mode not in ('program', 'lifestyle', 'free') then raise exception 'Choose one of the three options.'; end if;
  select id into cid from public.clients where user_id = me.id;
  if cid is not null then return cid; end if;
  insert into public.clients (team_id, main_coach_id, user_id, full_name, phone, start_date, status, plan, invite_token, consent_at, is_self)
  values (me.team_id, me.id, me.id, me.full_name, me.phone, (now() at time zone 'Asia/Jakarta')::date,
          case when p_mode = 'program' then 'active' else 'lifestyle' end,
          jsonb_build_object('mode', p_mode, 'duo', false, 'reset', false, 'omega', p_mode = 'lifestyle', 'cold_water', p_mode = 'program', 'remind', false),
          null, now(), true)
  returning id into cid;
  return cid;
end $$;
revoke all on function public.start_my_tracking(text) from public, anon;
grant execute on function public.start_my_tracking(text) to authenticated;

-- 2. Two levels of access.
--    private: the person, their coach, helpers, and the team leader (never the leader for a coach's own record).
--    visible: private, plus the team leader for a coach's own record that is shared. Used for meals and numbers only.
--    The admin role alone no longer opens other teams' clients; AJ sees his own team as its leader.
create function public.private_client_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select c.id from public.clients c
  where c.main_coach_id = auth.uid()
     or c.user_id = auth.uid()
     or exists (select 1 from public.client_helpers h where h.client_id = c.id and h.coach_id = auth.uid())
     or (not c.is_self and exists (select 1 from public.teams t where t.id = c.team_id and t.leader_id = auth.uid()))
$$;
revoke all on function public.private_client_ids() from public, anon;
grant execute on function public.private_client_ids() to authenticated;

create or replace function public.visible_client_ids() returns setof uuid
language sql stable security definer set search_path = public as $$
  select public.private_client_ids()
  union
  select c.id from public.clients c join public.teams t on t.id = c.team_id
  where c.is_self and c.share_with_leader and t.leader_id = auth.uid()
$$;

create or replace function public.can_coach_client(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.clients c where c.id = cid and (
    c.main_coach_id = auth.uid()
    or exists (select 1 from public.client_helpers h where h.client_id = c.id and h.coach_id = auth.uid())
    or (not c.is_self and exists (select 1 from public.teams t where t.id = c.team_id and t.leader_id = auth.uid()))))
$$;

create or replace function public.can_see_client(cid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select cid in (select public.visible_client_ids())
$$;

create or replace function public.clients_without_push() returns setof uuid
language sql stable security definer set search_path = public as $$
  select c.id from public.clients c
  where not c.is_self and public.can_coach_client(c.id)
    and not exists (select 1 from public.push_subscriptions p where p.user_id = c.user_id)
$$;

-- 3. Clients: add only inside your own team; a coach's own record can only be deleted by that coach.
drop policy clients_insert on public.clients;
create policy clients_insert on public.clients for insert to authenticated with check (
  team_id = public.my_team() and public.my_role() in ('coach', 'admin')
  and (main_coach_id = auth.uid() or exists (select 1 from public.teams t where t.id = team_id and t.leader_id = auth.uid()))
);
drop policy clients_delete on public.clients;
create policy clients_delete on public.clients for delete to authenticated using (
  main_coach_id = auth.uid()
  or (not is_self and exists (select 1 from public.teams t where t.id = team_id and t.leader_id = auth.uid()))
);

-- 4. Admin sees coaches of every team (to run separate teams), not their clients.
drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid()
  or (role in ('coach', 'admin') and (team_id = public.my_team() or public.is_admin()))
  or id in (select c.user_id from public.clients c where c.user_id is not null)
);

-- 5. Daily ticks and every photo that is not a meal stay at the private level.
drop policy checklist_all on public.checklist;
create policy checklist_all on public.checklist for all to authenticated
  using (client_id in (select public.private_client_ids()))
  with check (client_id in (select public.private_client_ids()));

drop policy posts_insert on public.posts;
create policy posts_insert on public.posts for insert to authenticated
  with check (author_id = auth.uid() and client_id in (select public.private_client_ids()));

drop policy photos_select on public.photos;
create policy photos_select on public.photos for select to authenticated using (
  client_id in (select public.private_client_ids())
  or (kind = 'meal' and client_id in (select public.visible_client_ids()))
);
drop policy photos_insert on public.photos;
create policy photos_insert on public.photos for insert to authenticated
  with check (client_id in (select public.private_client_ids()));

create index if not exists photos_path_idx on public.photos (path);
create function public.can_open_photo(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select split_part(p_path, '/', 1) in (select x::text from public.private_client_ids() x)
      or exists (select 1 from public.photos p where p.path = p_path and p.kind = 'meal'
                 and p.client_id in (select public.visible_client_ids()))
$$;
create function public.can_write_photo(p_path text) returns boolean
language sql stable security definer set search_path = public as $$
  select split_part(p_path, '/', 1) in (select x::text from public.private_client_ids() x)
$$;
revoke all on function public.can_open_photo(text), public.can_write_photo(text) from public, anon;
grant execute on function public.can_open_photo(text), public.can_write_photo(text) to authenticated;

drop policy photos_obj_select on storage.objects;
create policy photos_obj_select on storage.objects for select to authenticated
  using (bucket_id = 'photos' and public.can_open_photo(name));
drop policy photos_obj_insert on storage.objects;
create policy photos_obj_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.can_write_photo(name));
drop policy photos_obj_delete on storage.objects;
create policy photos_obj_delete on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.can_write_photo(name));

-- 6. Profile photos: private bucket, <user id>/<file>.jpg, seen by whoever can see that profile.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('avatars', 'avatars', false, 524288, array['image/jpeg']);
create policy avatars_select on storage.objects for select to authenticated
  using (bucket_id = 'avatars' and exists (select 1 from public.profiles p where p.id::text = split_part(name, '/', 1)));
create policy avatars_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'avatars' and split_part(name, '/', 1) = auth.uid()::text);
create policy avatars_delete on storage.objects for delete to authenticated
  using (bucket_id = 'avatars' and split_part(name, '/', 1) = auth.uid()::text);

-- 7. Last line of defence against typos such as 720 kg.
alter table public.reviews
  add constraint reviews_sane_numbers check (
    (weight is null or weight between 20 and 350) and (body_fat is null or body_fat between 2 and 75)
    and (visceral is null or visceral between 0 and 60) and (bmi is null or bmi between 8 and 90)
    and (bmr is null or bmr between 400 and 6000) and (body_age is null or body_age between 5 and 120)
    and (muscle is null or muscle between 3 and 75)
    and (waist_p5 is null or waist_p5 between 20 and 250) and (navel is null or navel between 20 and 250)
    and (hips_m5 is null or hips_m5 between 20 and 250) and (hips_m10 is null or hips_m10 between 20 and 250)
    and (arm is null or arm between 8 and 100) and (thigh is null or thigh between 15 and 150) and (calf is null or calf between 10 and 100)
  );
