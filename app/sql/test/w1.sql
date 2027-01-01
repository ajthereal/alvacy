\set ON_ERROR_STOP 0
-- Lucky (not team leader) tries to put Lala under herself: refused
begin; select set_config('test.uid','00000000-0000-0000-0000-000000000002',true); set local role authenticated;
insert into coach_uplines values ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002'); commit;
-- AJ (team leader) tries to put Lala under Jevon (other team): refused
begin; select set_config('test.uid','00000000-0000-0000-0000-000000000001',true); set local role authenticated;
insert into coach_uplines values ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000005'); commit;
-- AJ puts Lala under Lucky: allowed
begin; select set_config('test.uid','00000000-0000-0000-0000-000000000001',true); set local role authenticated;
insert into coach_uplines values ('00000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000002'); commit;
