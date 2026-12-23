CREATE TYPE "public"."postmortem_section" AS ENUM('summary', 'impact', 'timelineHighlights', 'rootCauses', 'wentWell', 'wentPoorly', 'actionItems');--> statement-breakpoint
CREATE TYPE "public"."postmortem_suggestion_status" AS ENUM('pending', 'accepted', 'dismissed');--> statement-breakpoint
CREATE TABLE "postmortem_suggestions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"incident_id" uuid NOT NULL,
	"section" "postmortem_section" NOT NULL,
	"text" text NOT NULL,
	"status" "postmortem_suggestion_status" DEFAULT 'pending' NOT NULL,
	"decided_by_user_id" uuid,
	"decided_at" timestamp with time zone,
	"created_by_user_id" uuid,
	"created_by_agent_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "postmortem_suggestions_one_author" CHECK (num_nonnulls("postmortem_suggestions"."created_by_user_id", "postmortem_suggestions"."created_by_agent_id") = 1),
	CONSTRAINT "postmortem_suggestions_text_check" CHECK (char_length("postmortem_suggestions"."text") BETWEEN 1 AND 5000),
	CONSTRAINT "postmortem_suggestions_decided_check" CHECK (CASE WHEN "postmortem_suggestions"."status" = 'pending' THEN num_nonnulls("postmortem_suggestions"."decided_by_user_id", "postmortem_suggestions"."decided_at") = 0 ELSE num_nonnulls("postmortem_suggestions"."decided_by_user_id", "postmortem_suggestions"."decided_at") = 2 END)
);
--> statement-breakpoint
ALTER TABLE "postmortem_suggestions" ADD CONSTRAINT "postmortem_suggestions_decided_by_user_id_users_id_fk" FOREIGN KEY ("decided_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "postmortem_suggestions" ADD CONSTRAINT "postmortem_suggestions_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "postmortem_suggestions" ADD CONSTRAINT "postmortem_suggestions_incident_fkey" FOREIGN KEY ("workspace_id","incident_id") REFERENCES "public"."incidents"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "postmortem_suggestions" ADD CONSTRAINT "postmortem_suggestions_created_by_agent_fkey" FOREIGN KEY ("workspace_id","created_by_agent_id") REFERENCES "public"."agents"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "postmortem_suggestions_incident_idx" ON "postmortem_suggestions" USING btree ("workspace_id","incident_id","created_at");