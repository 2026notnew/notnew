-- psql -At -v marker='2027-01-01 21:08:17' -v strict=0|1 ; prints: pubdrift|modlog_aws_only
select
 (select count(*) from public."Find" f where f.kind='FIND' and f.status='APPROVED' and f.availability='AVAILABLE' and f."hasPhoto"
   and not exists (select 1 from sync_stage."Find" s where s.id=f.id and s.status='APPROVED' and s.availability='AVAILABLE' and s."hasPhoto")
   and not exists (select 1 from sync_stage."Find" s where s.id=f.id and s.availability<>'AVAILABLE')),
 (select count(*) from public."ModerationLog" m where m."createdAt" > :'marker'::timestamp
   and (:strict = 1 or not exists (select 1 from sync_stage."ModerationLog" s where s.id=m.id)));
