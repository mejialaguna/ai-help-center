CREATE TABLE "upload_parts" (
	"user_id" uuid NOT NULL,
	"upload_id" uuid NOT NULL,
	"part" integer NOT NULL,
	"data" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "upload_parts_user_id_upload_id_part_pk" PRIMARY KEY("user_id","upload_id","part")
);
--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "upload_capped" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "upload_max_bytes" integer;--> statement-breakpoint
ALTER TABLE "users" ADD COLUMN "upload_max_chars" integer;--> statement-breakpoint
ALTER TABLE "upload_parts" ADD CONSTRAINT "upload_parts_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "upload_parts_created_idx" ON "upload_parts" USING btree ("created_at");