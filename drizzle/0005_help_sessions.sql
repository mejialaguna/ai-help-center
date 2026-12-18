CREATE TABLE "help_session_turns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"session_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"question" text,
	"answer" text NOT NULL,
	"cited_paragraphs" jsonb NOT NULL,
	"status" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "help_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"slug" text NOT NULL,
	"user_id" uuid,
	"visitor_id" uuid,
	"title" text NOT NULL,
	"name" text,
	"section" text NOT NULL,
	"source_kind" text NOT NULL,
	"source_url" text,
	"paragraphs" jsonb NOT NULL,
	"kept_chars" integer NOT NULL,
	"total_chars" integer NOT NULL,
	"page_cut" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "help_session_turns" ADD CONSTRAINT "help_session_turns_session_id_help_sessions_id_fk" FOREIGN KEY ("session_id") REFERENCES "public"."help_sessions"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "help_sessions" ADD CONSTRAINT "help_sessions_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "help_session_turns_session_idx" ON "help_session_turns" USING btree ("session_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "help_sessions_slug_idx" ON "help_sessions" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "help_sessions_user_idx" ON "help_sessions" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE INDEX "help_sessions_visitor_idx" ON "help_sessions" USING btree ("visitor_id","created_at");--> statement-breakpoint
CREATE INDEX "help_sessions_expires_idx" ON "help_sessions" USING btree ("expires_at");