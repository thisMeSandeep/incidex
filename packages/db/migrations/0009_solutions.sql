CREATE TABLE "solutions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"incident_id" uuid,
	"title" text NOT NULL,
	"symptoms" text NOT NULL,
	"root_cause" text DEFAULT '' NOT NULL,
	"fix" text NOT NULL,
	"link" text DEFAULT '' NOT NULL,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"usage_count" integer DEFAULT 0 NOT NULL,
	"created_by_user_id" uuid,
	"created_by_agent_id" uuid,
	"updated_by_user_id" uuid,
	"updated_by_agent_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "solutions_one_author" CHECK (num_nonnulls("solutions"."created_by_user_id", "solutions"."created_by_agent_id") = 1),
	CONSTRAINT "solutions_one_editor" CHECK (num_nonnulls("solutions"."updated_by_user_id", "solutions"."updated_by_agent_id") <= 1),
	CONSTRAINT "solutions_title_check" CHECK (char_length("solutions"."title") BETWEEN 1 AND 200),
	CONSTRAINT "solutions_text_check" CHECK (char_length("solutions"."symptoms") BETWEEN 1 AND 10000 AND char_length("solutions"."root_cause") <= 10000 AND char_length("solutions"."fix") BETWEEN 1 AND 10000),
	CONSTRAINT "solutions_link_check" CHECK ("solutions"."link" = '' OR (char_length("solutions"."link") <= 2000 AND "solutions"."link" ~* '^https?://')),
	CONSTRAINT "solutions_tags_check" CHECK (cardinality("solutions"."tags") <= 10),
	CONSTRAINT "solutions_usage_count_check" CHECK ("solutions"."usage_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "solutions" ADD CONSTRAINT "solutions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solutions" ADD CONSTRAINT "solutions_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solutions" ADD CONSTRAINT "solutions_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
-- Hand-edited: SET NULL lists only incident_id. Drizzle cannot express this, and a plain SET NULL
-- on a composite key would also null workspace_id (NOT NULL), so deleting an incident would fail.
ALTER TABLE "solutions" ADD CONSTRAINT "solutions_incident_fkey" FOREIGN KEY ("workspace_id","incident_id") REFERENCES "public"."incidents"("workspace_id","id") ON DELETE SET NULL ("incident_id") ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solutions" ADD CONSTRAINT "solutions_created_by_agent_fkey" FOREIGN KEY ("workspace_id","created_by_agent_id") REFERENCES "public"."agents"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solutions" ADD CONSTRAINT "solutions_updated_by_agent_fkey" FOREIGN KEY ("workspace_id","updated_by_agent_id") REFERENCES "public"."agents"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "solutions_list_idx" ON "solutions" USING btree ("workspace_id","id" DESC NULLS FIRST);--> statement-breakpoint
CREATE INDEX "solutions_incident_idx" ON "solutions" USING btree ("workspace_id","incident_id");