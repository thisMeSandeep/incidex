CREATE TYPE "public"."finding_confidence" AS ENUM('low', 'medium', 'high');--> statement-breakpoint
CREATE TYPE "public"."finding_kind" AS ENUM('hypothesis', 'root_cause');--> statement-breakpoint
CREATE TYPE "public"."timeline_event_type" AS ENUM('detection', 'action', 'finding', 'communication');--> statement-breakpoint
CREATE TABLE "findings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"incident_id" uuid NOT NULL,
	"kind" "finding_kind" NOT NULL,
	"statement" text NOT NULL,
	"confidence" "finding_confidence" NOT NULL,
	"evidence" text DEFAULT '' NOT NULL,
	"created_by_user_id" uuid,
	"created_by_agent_id" uuid,
	"updated_by_user_id" uuid,
	"updated_by_agent_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "findings_one_author" CHECK (num_nonnulls("findings"."created_by_user_id", "findings"."created_by_agent_id") = 1),
	CONSTRAINT "findings_one_editor" CHECK (num_nonnulls("findings"."updated_by_user_id", "findings"."updated_by_agent_id") <= 1),
	CONSTRAINT "findings_statement_check" CHECK (char_length("findings"."statement") BETWEEN 1 AND 1000),
	CONSTRAINT "findings_evidence_check" CHECK (char_length("findings"."evidence") <= 20000)
);
--> statement-breakpoint
CREATE TABLE "timeline_events" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"incident_id" uuid NOT NULL,
	"occurred_at" timestamp with time zone NOT NULL,
	"event_type" timeline_event_type NOT NULL,
	"body" text NOT NULL,
	"created_by_user_id" uuid,
	"created_by_agent_id" uuid,
	"updated_by_user_id" uuid,
	"updated_by_agent_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "timeline_events_one_author" CHECK (num_nonnulls("timeline_events"."created_by_user_id", "timeline_events"."created_by_agent_id") = 1),
	CONSTRAINT "timeline_events_one_editor" CHECK (num_nonnulls("timeline_events"."updated_by_user_id", "timeline_events"."updated_by_agent_id") <= 1),
	CONSTRAINT "timeline_events_body_check" CHECK (char_length("timeline_events"."body") BETWEEN 1 AND 5000)
);
--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_incident_fkey" FOREIGN KEY ("workspace_id","incident_id") REFERENCES "public"."incidents"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_created_by_agent_fkey" FOREIGN KEY ("workspace_id","created_by_agent_id") REFERENCES "public"."agents"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "findings" ADD CONSTRAINT "findings_updated_by_agent_fkey" FOREIGN KEY ("workspace_id","updated_by_agent_id") REFERENCES "public"."agents"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timeline_events" ADD CONSTRAINT "timeline_events_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timeline_events" ADD CONSTRAINT "timeline_events_updated_by_user_id_users_id_fk" FOREIGN KEY ("updated_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timeline_events" ADD CONSTRAINT "timeline_events_incident_fkey" FOREIGN KEY ("workspace_id","incident_id") REFERENCES "public"."incidents"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timeline_events" ADD CONSTRAINT "timeline_events_created_by_agent_fkey" FOREIGN KEY ("workspace_id","created_by_agent_id") REFERENCES "public"."agents"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "timeline_events" ADD CONSTRAINT "timeline_events_updated_by_agent_fkey" FOREIGN KEY ("workspace_id","updated_by_agent_id") REFERENCES "public"."agents"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "findings_incident_idx" ON "findings" USING btree ("workspace_id","incident_id","created_at");--> statement-breakpoint
CREATE INDEX "timeline_events_incident_idx" ON "timeline_events" USING btree ("workspace_id","incident_id","occurred_at","id");