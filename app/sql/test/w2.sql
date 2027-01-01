\set L '00000000-0000-0000-0000-000000000002'
\echo 1 review for paper client (expect ok)
begin; select set_config('test.uid',:'L',true) \g /dev/null
set local role authenticated; insert into reviews (client_id, kind, status, review_date, weight, created_by) values ('cccccccc-0000-0000-0000-000000000002','review','done','2026-12-08',79,:'L'); commit;
\echo 2 self review (expect refused)
begin; select set_config('test.uid',:'L',true) \g /dev/null
set local role authenticated; insert into reviews (client_id, kind, status, review_date, created_by) values ('cccccccc-0000-0000-0000-000000000002','self','done','2026-12-08',:'L'); commit;
\echo 3 review for Tono client (expect refused)
begin; select set_config('test.uid',:'L',true) \g /dev/null
set local role authenticated; insert into reviews (client_id, kind, status, review_date, created_by) values ('cccccccc-0000-0000-0000-000000000004','review','done','2026-12-08',:'L'); commit;
\echo 4 book photo row + file (expect ok), front photo row (expect refused)
begin; select set_config('test.uid',:'L',true) \g /dev/null
set local role authenticated; insert into photos (client_id, kind, path, created_by) values ('cccccccc-0000-0000-0000-000000000002','book','cccccccc-0000-0000-0000-000000000002/b2.jpg',:'L'); insert into storage.objects (bucket_id, name) values ('photos','cccccccc-0000-0000-0000-000000000002/b2.jpg'); commit;
begin; select set_config('test.uid',:'L',true) \g /dev/null
set local role authenticated; insert into photos (client_id, kind, path, created_by) values ('cccccccc-0000-0000-0000-000000000002','front','x',:'L'); commit;
\echo 5 update plan of paper client (expect 1 row)
begin; select set_config('test.uid',:'L',true) \g /dev/null
set local role authenticated; with u as (update clients set plan = plan || '{"book_no":"3"}' where id='cccccccc-0000-0000-0000-000000000002' returning 1) select count(*) from u; commit;
\echo 6 coach Lala records photo consent; Lucky now sees body photos of Paper Pak
begin; select set_config('test.uid','00000000-0000-0000-0000-000000000003',true) \g /dev/null
set local role authenticated; update clients set plan = plan || '{"photos_leader":true}' where id='cccccccc-0000-0000-0000-000000000002'; commit;
begin; select set_config('test.uid',:'L',true) \g /dev/null
set local role authenticated; select string_agg(kind, ',' order by kind) photos, (select count(*) from storage.objects) objects, (select public.can_log_client('cccccccc-0000-0000-0000-000000000002')) can_log, (select public.can_log_client('cccccccc-0000-0000-0000-000000000003')) can_log_other_team from photos; commit;
