-- Applied 24 Dec 2026 as migration lock_client_account_link_and_client_names.
-- Before this, any coach could set clients.user_id to someone else's login and then reset that person's password.

-- 1. Only the account function (service role) may link a login to a client, set consent or the invite token.
revoke insert, update on public.clients from authenticated, anon;
grant insert (id, team_id, main_coach_id, full_name, phone, sex, birth_year, height_cm, start_date, status, plan, notes) on public.clients to authenticated;
grant update (full_name, phone, sex, birth_year, height_cm, start_date, status, plan, notes) on public.clients to authenticated;

-- 2. A coach adds clients for themselves; only the team leader or admin may add one for another coach.
drop policy clients_insert on public.clients;
create policy clients_insert on public.clients for insert to authenticated with check (
  public.is_admin()
  or (team_id = public.my_team() and public.my_role() in ('coach', 'admin')
      and (main_coach_id = auth.uid() or exists (select 1 from public.teams t where t.id = team_id and t.leader_id = auth.uid())))
);

-- 3. Client names and phone numbers: only the people who can already open that client. Coaches still see fellow coaches.
drop policy profiles_select on public.profiles;
create policy profiles_select on public.profiles for select to authenticated using (
  id = auth.uid()
  or public.is_admin()
  or (team_id = public.my_team() and role in ('coach', 'admin'))
  or id in (select c.user_id from public.clients c where c.user_id is not null)
);
