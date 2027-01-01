-- what each person sees, one line per person
create or replace function pg_temp.seen(u text) returns text language plpgsql as $$
declare r text; begin
  perform set_config('test.uid', u, true); set local role authenticated;
  select format('clients=%s reviews=%s posts=%s photos=%s(%s) objects=%s profiles=%s helpers=%s',
    (select count(*) from clients), (select count(*) from reviews), (select count(*) from posts),
    (select count(*) from photos), (select string_agg(kind, ',' order by kind) from photos),
    (select count(*) from storage.objects), (select count(*) from profiles), (select count(*) from client_helpers)) into r;
  reset role; return r; end $$;
select n, pg_temp.seen(u) from (values ('AJ','00000000-0000-0000-0000-000000000001'),('Lucky','00000000-0000-0000-0000-000000000002'),('Lala','00000000-0000-0000-0000-000000000003'),('Rina','00000000-0000-0000-0000-000000000004'),('Jevon','00000000-0000-0000-0000-000000000005'),('Sinta','00000000-0000-0000-0000-000000000006'),('Tono','00000000-0000-0000-0000-000000000007')) v(n,u);
