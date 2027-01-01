-- people: 1 AJ (admin, leads team A), 2 Lucky (coach A), 3 Lala (coach A, under Lucky), 4 Rina (client of Lala), 5 Jevon (leads team B), 6 Sinta client of Jevon, 7 Tono coach A not under Lucky
insert into auth.users select ('00000000-0000-0000-0000-00000000000'||i)::uuid from generate_series(1,7) i;
insert into teams (id, name, join_code) values ('aaaaaaaa-0000-0000-0000-000000000001','A','a1'),('bbbbbbbb-0000-0000-0000-000000000002','B','b1');
insert into profiles (id, full_name, role, team_id) values
 ('00000000-0000-0000-0000-000000000001','AJ','admin','aaaaaaaa-0000-0000-0000-000000000001'),
 ('00000000-0000-0000-0000-000000000002','Lucky','coach','aaaaaaaa-0000-0000-0000-000000000001'),
 ('00000000-0000-0000-0000-000000000003','Lala','coach','aaaaaaaa-0000-0000-0000-000000000001'),
 ('00000000-0000-0000-0000-000000000004','Rina','client','aaaaaaaa-0000-0000-0000-000000000001'),
 ('00000000-0000-0000-0000-000000000005','Jevon','coach','bbbbbbbb-0000-0000-0000-000000000002'),
 ('00000000-0000-0000-0000-000000000006','Sinta','client','bbbbbbbb-0000-0000-0000-000000000002'),
 ('00000000-0000-0000-0000-000000000007','Tono','coach','aaaaaaaa-0000-0000-0000-000000000001');
update teams set leader_id='00000000-0000-0000-0000-000000000001' where name='A';
update teams set leader_id='00000000-0000-0000-0000-000000000005' where name='B';
insert into clients (id, team_id, main_coach_id, user_id, full_name, start_date, plan) values
 ('cccccccc-0000-0000-0000-000000000001','aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000004','Rina','2026-12-01','{}'),
 ('cccccccc-0000-0000-0000-000000000002','aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003',null,'Paper Pak','2026-12-01','{"paper":true}'),
 ('cccccccc-0000-0000-0000-000000000003','bbbbbbbb-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000005','00000000-0000-0000-0000-000000000006','Sinta','2026-12-01','{}'),
 ('cccccccc-0000-0000-0000-000000000004','aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000007',null,'Tono client','2026-12-01','{}');
insert into clients (id, team_id, main_coach_id, user_id, full_name, start_date, is_self) values ('cccccccc-0000-0000-0000-000000000005','aaaaaaaa-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000003','Lala self','2026-12-01',true);
insert into reviews (client_id, kind, status, review_date, weight) select id, 'kickstart','done','2026-12-01', 80 from clients;
insert into photos (client_id, kind, path) select id, k, id::text||'/'||k||'.jpg' from clients, unnest(array['meal','front','book']) k;
insert into storage.objects (bucket_id, name) select 'photos', path from photos;
insert into posts (client_id, author_id, kind) select id, user_id, 'meal' from clients where user_id is not null;
