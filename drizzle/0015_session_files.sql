CREATE TABLE "help_session_files" (
	"session_id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"type" text NOT NULL,
	"bytes" integer NOT NULL,
	"data" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "help_session_files" ADD CONSTRAINT "help_session_files_session_id_help_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."help_sessions"("id") ON DELETE cascade ON UPDATE no action;