-- Runs on the AWS database after sync_stage.* tables have been loaded from Minimalist.
-- psql -v apply=0|1 -f catalog-sync.sql. Everything happens in one transaction; apply=0 rolls back.
\set ON_ERROR_STOP on
begin;
create or replace function pg_temp.pkcols(t text) returns text[] language sql as $$
  select array_agg(a.attname order by array_position(i.indkey::int2[], a.attnum))
  from pg_index i join pg_attribute a on a.attrelid=i.indrelid and a.attnum = any(i.indkey)
  where i.indrelid = format('public.%I', t)::regclass and i.indisprimary $$;

create temp table report(tbl text, ins int, upd int, same int, del int, skipped int, note text);

create or replace function pg_temp.sync_table(t text, filt text default null, del_guard text default null, do_delete boolean default true) returns void language plpgsql as $$
declare
  pk text[] := pg_temp.pkcols(t);
  cols text; setlist text; pkjoin text; pcols text; scols text;
  n_ins int; n_upd int; n_same int; n_del int := 0; n_skip int := 0; n_stage int; n_pub int;
  guard text := coalesce(filt, 'true');
begin
  select string_agg(format('%I', c.column_name), ',' order by c.ordinal_position) into cols
    from information_schema.columns c
    where c.table_schema='public' and c.table_name=t
      and exists (select 1 from information_schema.columns s where s.table_schema='sync_stage' and s.table_name=t and s.column_name=c.column_name);
  select string_agg(format('%I = s.%I', c.column_name, c.column_name), ', ') into setlist
    from information_schema.columns c
    where c.table_schema='public' and c.table_name=t and c.column_name <> all(pk)
      and exists (select 1 from information_schema.columns s where s.table_schema='sync_stage' and s.table_name=t and s.column_name=c.column_name);
  select string_agg(format('p.%I = s.%I', k, k), ' and ') into pkjoin from unnest(pk) k;
  select string_agg(format('p.%I', c.column_name), ',' order by c.ordinal_position),
         string_agg(format('s.%I', c.column_name), ',' order by c.ordinal_position)
    into pcols, scols
    from information_schema.columns c
    where c.table_schema='public' and c.table_name=t and c.column_name <> all(pk)
      and exists (select 1 from information_schema.columns s where s.table_schema='sync_stage' and s.table_name=t and s.column_name=c.column_name);

  execute format('select count(*) from sync_stage.%I', t) into n_stage;
  -- rows we refuse to touch (a LISTING on AWS with the same id)
  if t = 'Find' then
    execute 'select count(*) from sync_stage."Find" s join public."Find" p on p.id=s.id where p.kind <> ''FIND''' into n_skip;
    execute 'delete from sync_stage."Find" s using public."Find" p where p.id=s.id and p.kind <> ''FIND''';
  end if;

  execute format('select count(*) from sync_stage.%I s where not exists (select 1 from public.%I p where %s)', t, t, pkjoin) into n_ins;
  if pcols is null then
    n_upd := 0;
  else
    execute format('select count(*) from sync_stage.%I s join public.%I p on %s where row(%s) is distinct from row(%s)', t, t, pkjoin, pcols, scols) into n_upd;
  end if;
  execute format('select count(*) from sync_stage.%I s join public.%I p on %s', t, t, pkjoin) into n_same;
  n_same := n_same - n_upd;

  execute format('insert into public.%I (%s) select %s from sync_stage.%I s where not exists (select 1 from public.%I p where %s)', t, cols, (select string_agg(format('s.%I', c.column_name), ',' order by c.ordinal_position) from information_schema.columns c where c.table_schema='public' and c.table_name=t and exists (select 1 from information_schema.columns s where s.table_schema='sync_stage' and s.table_name=t and s.column_name=c.column_name)), t, t, pkjoin);
  if pcols is not null then
    execute format('update public.%I p set %s from sync_stage.%I s where %s and row(%s) is distinct from row(%s)', t, setlist, t, pkjoin, pcols, scols);
  end if;

  insert into report values (t, n_ins, n_upd, n_same, 0, n_skip, null);
end $$;

create or replace function pg_temp.delete_absent(t text, base_filter text, guard text) returns void language plpgsql as $$
declare pk text[] := pg_temp.pkcols(t); pkjoin text; n_del int; n_skip int;
begin
  select string_agg(format('p.%I = s.%I', k, k), ' and ') into pkjoin from unnest(pk) k;
  execute format('select count(*) from public.%I p where %s and not exists (select 1 from sync_stage.%I s where %s) and (%s)', t, base_filter, t, pkjoin, guard) into n_del;
  execute format('select count(*) from public.%I p where %s and not exists (select 1 from sync_stage.%I s where %s) and not (%s)', t, base_filter, t, pkjoin, guard) into n_skip;
  execute format('delete from public.%I p where %s and not exists (select 1 from sync_stage.%I s where %s) and (%s)', t, base_filter, t, pkjoin, guard);
  update report set del = n_del, skipped = skipped + n_skip where tbl = t;
end $$;

-- user rows: insert-if-missing only
create temp table user_report as select 0::int as inserted;
with ins as (
  insert into public."User" select * from sync_stage."User" on conflict do nothing returning 1
) update user_report set inserted = (select count(*) from ins);

select pg_temp.sync_table('Category');
select pg_temp.sync_table('CategoryModel');
select pg_temp.sync_table('Theme');
select pg_temp.sync_table('CategoryRedirect');
select pg_temp.sync_table('ShopPlace');
select pg_temp.sync_table('GeoCache');
select pg_temp.sync_table('FxRate');
select pg_temp.sync_table('SourceHealth');
select pg_temp.sync_table('Find');
select pg_temp.sync_table('FindCategory');
select pg_temp.sync_table('FindPrice');
select pg_temp.sync_table('FindRevision');
select pg_temp.sync_table('FindMove');
select pg_temp.sync_table('QueueItem');
select pg_temp.sync_table('CategoryLog');
select pg_temp.sync_table('ModerationLog');

-- deletions, children first. A row is deleted only if nothing AWS-only depends on it.
select pg_temp.delete_absent('ModerationLog','true','true');
select pg_temp.delete_absent('CategoryLog','true','true');
select pg_temp.delete_absent('QueueItem','true','true');
select pg_temp.delete_absent('FindMove','true','true');
select pg_temp.delete_absent('FindRevision','true','true');
select pg_temp.delete_absent('FindPrice','true','true');
select pg_temp.delete_absent('FindCategory','true','true');
select pg_temp.delete_absent('Find', 'p.kind = ''FIND''',
  'not exists (select 1 from public."Comment" x where x."findId"=p.id) and not exists (select 1 from public."Vote" x where x."findId"=p.id) and not exists (select 1 from public."Flag" x where x."findId"=p.id) and not exists (select 1 from public."SavedFind" x where x."findId"=p.id) and not exists (select 1 from public."Conversation" x where x."findId"=p.id) and not exists (select 1 from public."AlertSent" x where x."findId"=p.id) and not exists (select 1 from public."UserCategorySuggestion" x where x."findId"=p.id)');
select pg_temp.delete_absent('SourceHealth','true','true');
select pg_temp.delete_absent('FxRate','true','true');
select pg_temp.delete_absent('GeoCache','true','true');
select pg_temp.delete_absent('ShopPlace','true','true');
select pg_temp.delete_absent('CategoryRedirect','true','true');
select pg_temp.delete_absent('Theme','true','true');
select pg_temp.delete_absent('CategoryModel','true','true');
select pg_temp.delete_absent('Category','true',
  'not exists (select 1 from public."Find" x where x.category=p.key) and not exists (select 1 from public."QueueItem" x where x.category=p.key) and not exists (select 1 from public."SavedSearch" x where x.category=p.key) and not exists (select 1 from public."FavoriteCategory" x where x."categoryKey"=p.key) and not exists (select 1 from public."MutedCategory" x where x."categoryKey"=p.key)');

\echo == REPORT (table, insert, update, unchanged, delete, skipped)
select tbl, ins, upd, same, del, skipped from report order by array_position(array['Category','CategoryModel','Theme','CategoryRedirect','ShopPlace','GeoCache','FxRate','SourceHealth','Find','FindCategory','FindPrice','FindRevision','FindMove','QueueItem','CategoryLog','ModerationLog'], tbl);
select 'User insert-if-missing' as what, inserted from user_report;

\echo == ORPHANS
select 'Find.category missing' k, count(*) from public."Find" f where not exists (select 1 from public."Category" c where c.key=f.category)
union all select 'FindCategory no find', count(*) from public."FindCategory" x where not exists (select 1 from public."Find" f where f.id=x."findId")
union all select 'FindCategory no category', count(*) from public."FindCategory" x where not exists (select 1 from public."Category" c where c.key=x."categoryKey")
union all select 'Comment no find', count(*) from public."Comment" x where not exists (select 1 from public."Find" f where f.id=x."findId")
union all select 'Vote no find', count(*) from public."Vote" x where not exists (select 1 from public."Find" f where f.id=x."findId")
union all select 'SavedFind no find', count(*) from public."SavedFind" x where not exists (select 1 from public."Find" f where f.id=x."findId");

\echo == COUNTS AFTER (published = FIND, APPROVED, AVAILABLE, hasPhoto)
select 'published' k, count(*) from public."Find" where kind='FIND' and status='APPROVED' and availability='AVAILABLE' and "hasPhoto"
union all select 'pending queue', count(*) from public."QueueItem" where status='QUEUED'
union all select 'Find FIND', count(*) from public."Find" where kind='FIND'
union all select 'Category', count(*) from public."Category";

\if :apply
  \echo == COMMIT
  commit;
\else
  \echo == DRY RUN: ROLLBACK
  rollback;
\endif
