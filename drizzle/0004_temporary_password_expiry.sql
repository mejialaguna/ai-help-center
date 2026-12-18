ALTER TABLE "users" ADD COLUMN "temporary_password_expires_at" timestamp with time zone;--> statement-breakpoint
-- Temporary passwords issued before this change get the same 7 days, from now.
UPDATE "users" SET "temporary_password_expires_at" = now() + interval '7 days' WHERE "must_change_password" = true;
