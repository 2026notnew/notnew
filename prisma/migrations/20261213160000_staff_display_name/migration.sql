-- Customers see the system account as "NotNew Staff", not "notnew-bot".
-- Data only: the account is found by its fixed clerkId, which stays.
UPDATE "User" SET "username" = 'NotNew Staff' WHERE "clerkId" = 'system_ingest';
UPDATE "FindRevision" SET "editorName" = replace("editorName", 'notnew-bot', 'NotNew Staff')
WHERE "editorName" LIKE '%notnew-bot%';
