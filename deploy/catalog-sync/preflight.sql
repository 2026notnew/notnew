\set ON_ERROR_STOP on
\echo == BEFORE (AWS): published / pending queue / catalog
select 'AWS published' k, count(*) from public."Find" where kind='FIND' and status='APPROVED' and availability='AVAILABLE' and "hasPhoto"
union all select 'AWS pending queue (QUEUED)', count(*) from public."QueueItem" where status='QUEUED'
union all select 'AWS Find FIND', count(*) from public."Find" where kind='FIND'
union all select 'AWS Find LISTING', count(*) from public."Find" where kind<>'FIND'
union all select 'Minimalist published (staged)', count(*) from sync_stage."Find" where status='APPROVED' and availability='AVAILABLE' and "hasPhoto"
union all select 'Minimalist pending queue (staged)', count(*) from sync_stage."QueueItem" where status='QUEUED'
union all select 'Minimalist Find FIND (staged)', count(*) from sync_stage."Find";
\echo == AWS-published but NOT published on Minimalist
select count(*) as n from public."Find" f where f.kind='FIND' and f.status='APPROVED' and f.availability='AVAILABLE' and f."hasPhoto"
  and not exists (select 1 from sync_stage."Find" s where s.id=f.id and s.status='APPROVED' and s.availability='AVAILABLE' and s."hasPhoto");
select f.id, left(f.title,70) as title, f.status, (select s.status||'/'||s.availability from sync_stage."Find" s where s.id=f.id) as minimalist_state
from public."Find" f where f.kind='FIND' and f.status='APPROVED' and f.availability='AVAILABLE' and f."hasPhoto"
  and not exists (select 1 from sync_stage."Find" s where s.id=f.id and s.status='APPROVED' and s.availability='AVAILABLE' and s."hasPhoto")
order by f."updatedAt" desc limit 10;
\echo == ModerationLog rows on AWS (total, newest)
select count(*), max("createdAt") from public."ModerationLog";
