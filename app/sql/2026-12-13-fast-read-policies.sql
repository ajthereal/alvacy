-- Applied to Supabase project transformwithst on 2026-12-13 (migration fast_read_policies).
-- Same visibility as can_see_client(), worked out once per query instead of once per row.
-- Checked: every live user saw the same row counts before and after; leader, coach, helper,
-- client, other-team coach and stranger matched can_see_client() exactly.
create or replace function public.visible_client_ids()
returns setof uuid
language sql stable security definer
set search_path to 'public'
as $$
  select c.id from clients c
  where c.main_coach_id = auth.uid()
     or c.user_id = auth.uid()
     or exists (select 1 from client_helpers h where h.client_id = c.id and h.coach_id = auth.uid())
     or exists (select 1 from teams t where t.id = c.team_id and t.leader_id = auth.uid())
     or public.is_admin()
$$;
revoke all on function public.visible_client_ids() from public, anon;
grant execute on function public.visible_client_ids() to authenticated;

alter policy clients_select   on public.clients        using (id in (select public.visible_client_ids()));
alter policy helpers_select   on public.client_helpers using (client_id in (select public.visible_client_ids()));
alter policy reviews_select   on public.reviews        using (client_id in (select public.visible_client_ids()));
alter policy posts_select     on public.posts          using (client_id in (select public.visible_client_ids()));
alter policy photos_select    on public.photos         using (client_id in (select public.visible_client_ids()));
alter policy comments_select  on public.comments       using (client_id in (select public.visible_client_ids()));
alter policy reactions_select on public.reactions      using (client_id in (select public.visible_client_ids()));
alter policy checklist_all    on public.checklist      using (client_id in (select public.visible_client_ids()))
                                                       with check (public.can_see_client(client_id));

create index if not exists comments_client_id_created_at_idx  on public.comments  (client_id, created_at);
create index if not exists reactions_client_id_created_at_idx on public.reactions (client_id, created_at);
create index if not exists photos_post_id_idx      on public.photos    (post_id);
create index if not exists photos_review_id_idx    on public.photos    (review_id);
create index if not exists comments_post_id_idx    on public.comments  (post_id);
create index if not exists comments_review_id_idx  on public.comments  (review_id);
create index if not exists reactions_post_id_idx   on public.reactions (post_id);
create index if not exists reactions_review_id_idx on public.reactions (review_id);
create index if not exists client_helpers_coach_id_idx on public.client_helpers (coach_id);
