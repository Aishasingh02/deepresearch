-- Quick is the cheapest mode, so new accounts start with it.
ALTER TABLE "User" ALTER COLUMN "defaultMode" SET DEFAULT 'QUICK';
