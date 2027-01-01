-- local stand-in for Supabase: roles, auth.uid(), storage.objects, and the live public schema and policies (1 Jan 2027)
create role anon nologin; create role authenticated nologin;
create schema auth; create schema storage;
create table auth.users (id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('test.uid', true), '')::uuid $$;
grant usage on schema auth, storage, public to authenticated, anon;
grant execute on function auth.uid() to authenticated, anon;
create table storage.buckets (id text primary key, name text, public boolean, file_size_limit int, allowed_mime_types text[]);
create table storage.objects (id serial primary key, bucket_id text, name text);
alter table storage.objects enable row level security;
grant select, insert, delete on storage.objects to authenticated;
grant usage on sequence storage.objects_id_seq to authenticated;

create table public.teams (id uuid primary key default gen_random_uuid(), name text, leader_id uuid, join_code text unique, created_at timestamptz default now());
create table public.profiles (id uuid primary key references auth.users(id) on delete cascade, full_name text, role text check (role in ('admin','coach','client')), team_id uuid references teams(id), phone text, avatar_path text, created_at timestamptz default now());
alter table teams add constraint teams_leader_fk foreign key (leader_id) references profiles(id) on delete set null;
create table public.clients (id uuid primary key default gen_random_uuid(), team_id uuid references teams(id), main_coach_id uuid references profiles(id), user_id uuid unique references profiles(id) on delete set null, full_name text, phone text, email text, sex text, birth_year int, height_cm numeric, start_date date, status text default 'active' check (status in ('active','lifestyle','paused','done')), plan jsonb default '{}', invite_token text unique, consent_at timestamptz, notes text, created_at timestamptz default now(), is_self boolean not null default false, share_with_leader boolean not null default false);
create table public.client_helpers (client_id uuid references clients(id) on delete cascade, coach_id uuid references profiles(id) on delete cascade, primary key (client_id, coach_id));
create table public.reviews (id uuid primary key default gen_random_uuid(), client_id uuid references clients(id) on delete cascade, kind text check (kind in ('kickstart','day7','review','close','checkin','self')), status text check (status in ('planned','done')), review_date date, weight numeric, body_fat numeric, visceral numeric, bmi numeric, bmr numeric, body_age numeric, muscle numeric, antioxidant numeric, waist_p5 numeric, navel numeric, hips_m5 numeric, hips_m10 numeric, arm numeric, thigh numeric, calf numeric, note text, created_by uuid references profiles(id), created_at timestamptz default now(), updated_at timestamptz);
create table public.posts (id uuid primary key default gen_random_uuid(), client_id uuid references clients(id) on delete cascade, author_id uuid references profiles(id), kind text, slot text, photo_path text, caption text, plate jsonb, created_at timestamptz default now());
create table public.photos (id uuid primary key default gen_random_uuid(), client_id uuid references clients(id) on delete cascade, review_id uuid references reviews(id) on delete cascade, post_id uuid references posts(id) on delete cascade, kind text, path text, created_by uuid, created_at timestamptz default now());
create table public.comments (id uuid primary key default gen_random_uuid(), client_id uuid references clients(id) on delete cascade, post_id uuid, review_id uuid, author_id uuid references profiles(id), body text, created_at timestamptz default now());
create table public.reactions (id uuid primary key default gen_random_uuid(), client_id uuid references clients(id) on delete cascade, post_id uuid, review_id uuid, author_id uuid references profiles(id), kind text, created_at timestamptz default now());
create table public.checklist (client_id uuid references clients(id) on delete cascade, day date, item text, done boolean, primary key (client_id, day, item));
do $$ declare t text; begin foreach t in array array['teams','profiles','clients','client_helpers','reviews','posts','photos','comments','reactions','checklist'] loop
  execute format('alter table public.%I enable row level security', t);
  execute format('grant select, insert, update, delete on public.%I to authenticated', t);
end loop; end $$;
revoke insert, update on public.clients from authenticated, anon;
grant insert (id, team_id, main_coach_id, full_name, phone, sex, birth_year, height_cm, start_date, status, plan, notes) on public.clients to authenticated;
grant update (full_name, phone, sex, birth_year, height_cm, start_date, status, plan, notes) on public.clients to authenticated;

create function public.is_admin() returns boolean language sql stable security definer set search_path to 'public' as $$ select exists (select 1 from profiles where id = auth.uid() and role = 'admin') $$;
create function public.my_role() returns text language sql stable security definer set search_path to 'public' as $$ select role from profiles where id = auth.uid() $$;
create function public.my_team() returns uuid language sql stable security definer set search_path to 'public' as $$ select team_id from profiles where id = auth.uid() $$;
create function public.can_coach_client(cid uuid) returns boolean language sql stable security definer set search_path to 'public' as $$
  select exists (select 1 from public.clients c where c.id = cid and (c.main_coach_id = auth.uid()
    or exists (select 1 from public.client_helpers h where h.client_id = c.id and h.coach_id = auth.uid())
    or (not c.is_self and exists (select 1 from public.teams t where t.id = c.team_id and t.leader_id = auth.uid())))) $$;
create function public.private_client_ids() returns setof uuid language sql stable security definer set search_path to 'public' as $$
  select c.id from public.clients c where c.main_coach_id = auth.uid() or c.user_id = auth.uid()
     or exists (select 1 from public.client_helpers h where h.client_id = c.id and h.coach_id = auth.uid())
     or (not c.is_self and exists (select 1 from public.teams t where t.id = c.team_id and t.leader_id = auth.uid())) $$;
create function public.visible_client_ids() returns setof uuid language sql stable security definer set search_path to 'public' as $$
  select public.private_client_ids() union select c.id from public.clients c join public.teams t on t.id = c.team_id
  where c.is_self and c.share_with_leader and t.leader_id = auth.uid() $$;
create function public.can_see_client(cid uuid) returns boolean language sql stable security definer set search_path to 'public' as $$ select cid in (select public.visible_client_ids()) $$;
create function public.can_open_photo(p_path text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select split_part(p_path, '/', 1) in (select x::text from public.private_client_ids() x)
      or exists (select 1 from public.photos p where p.path = p_path and p.kind = 'meal' and p.client_id in (select public.visible_client_ids())) $$;
create function public.can_write_photo(p_path text) returns boolean language sql stable security definer set search_path to 'public' as $$
  select split_part(p_path, '/', 1) in (select x::text from public.private_client_ids() x) $$;

create policy checklist_all on public.checklist for all to authenticated using (client_id in (select private_client_ids())) with check (client_id in (select private_client_ids()));
create policy helpers_select on public.client_helpers for select to authenticated using (client_id in (select visible_client_ids()));
create policy helpers_write on public.client_helpers for all to authenticated using (can_coach_client(client_id)) with check (can_coach_client(client_id));
create policy clients_delete on public.clients for delete to authenticated using ((main_coach_id = auth.uid()) or ((not is_self) and exists (select 1 from teams t where t.id = clients.team_id and t.leader_id = auth.uid())));
create policy clients_insert on public.clients for insert to authenticated with check ((team_id = my_team()) and (my_role() in ('coach','admin')) and ((main_coach_id = auth.uid()) or exists (select 1 from teams t where t.id = clients.team_id and t.leader_id = auth.uid())));
create policy clients_select on public.clients for select to authenticated using (id in (select visible_client_ids()));
create policy clients_select_direct on public.clients for select to authenticated using ((main_coach_id = auth.uid()) or (user_id = auth.uid()));
create policy clients_update on public.clients for update to authenticated using (can_coach_client(id)) with check (can_coach_client(id));
create policy comments_delete on public.comments for delete to authenticated using (author_id = auth.uid());
create policy comments_insert on public.comments for insert to authenticated with check (can_see_client(client_id) and author_id = auth.uid());
create policy comments_select on public.comments for select to authenticated using (client_id in (select visible_client_ids()));
create policy photos_obj_delete on storage.objects for delete to authenticated using (bucket_id = 'photos' and can_write_photo(name));
create policy photos_obj_insert on storage.objects for insert to authenticated with check (bucket_id = 'photos' and can_write_photo(name));
create policy photos_obj_select on storage.objects for select to authenticated using (bucket_id = 'photos' and can_open_photo(name));
create policy photos_delete on public.photos for delete to authenticated using ((created_by = auth.uid()) or can_coach_client(client_id));
create policy photos_insert on public.photos for insert to authenticated with check (client_id in (select private_client_ids()));
create policy photos_select on public.photos for select to authenticated using ((client_id in (select private_client_ids())) or ((kind = 'meal') and (client_id in (select visible_client_ids()))));
create policy posts_delete on public.posts for delete to authenticated using ((author_id = auth.uid()) or can_coach_client(client_id));
create policy posts_insert on public.posts for insert to authenticated with check ((author_id = auth.uid()) and (client_id in (select private_client_ids())));
create policy posts_select on public.posts for select to authenticated using (client_id in (select visible_client_ids()));
create policy posts_update on public.posts for update to authenticated using (author_id = auth.uid()) with check (author_id = auth.uid());
create policy profiles_admin on public.profiles for update to authenticated using (is_admin()) with check (is_admin());
create policy profiles_select on public.profiles for select to authenticated using ((id = auth.uid()) or ((role in ('coach','admin')) and ((team_id = my_team()) or is_admin())) or (id in (select c.user_id from clients c where c.user_id is not null)));
create policy profiles_update_self on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy reactions_delete on public.reactions for delete to authenticated using (author_id = auth.uid());
create policy reactions_insert on public.reactions for insert to authenticated with check (can_see_client(client_id) and author_id = auth.uid());
create policy reactions_select on public.reactions for select to authenticated using (client_id in (select visible_client_ids()));
create policy reviews_delete on public.reviews for delete to authenticated using (can_coach_client(client_id) or ((kind = 'self') and (created_by = auth.uid())));
create policy reviews_insert on public.reviews for insert to authenticated with check (can_coach_client(client_id) or ((kind = 'self') and exists (select 1 from clients c where c.id = reviews.client_id and c.user_id = auth.uid())));
create policy reviews_select on public.reviews for select to authenticated using (client_id in (select visible_client_ids()));
create policy reviews_update on public.reviews for update to authenticated using (can_coach_client(client_id) or ((kind = 'self') and (created_by = auth.uid()))) with check (can_coach_client(client_id) or ((kind = 'self') and (created_by = auth.uid())));
create policy teams_admin on public.teams for all to authenticated using (is_admin()) with check (is_admin());
create policy teams_select on public.teams for select to authenticated using ((id = my_team()) or is_admin());
