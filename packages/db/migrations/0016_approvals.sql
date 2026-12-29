CREATE TYPE "public"."approval_action" AS ENUM('resolve_incident', 'reopen_incident');--> statement-breakpoint
CREATE TYPE "public"."approval_status" AS ENUM('pending', 'approved', 'rejected', 'superseded');--> statement-breakpoint
CREATE TABLE "approvals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"incident_id" uuid NOT NULL,
	"action" "approval_action" NOT NULL,
	"reason" text NOT NULL,
	"status" "approval_status" DEFAULT 'pending' NOT NULL,
	"requested_by_agent_id" uuid NOT NULL,
	"decided_by_user_id" uuid,
	"decided_at" timestamp with time zone,
	"decision_note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "approvals_reason_check" CHECK (char_length("approvals"."reason") BETWEEN 1 AND 1000),
	CONSTRAINT "approvals_note_check" CHECK ("approvals"."decision_note" IS NULL OR ("approvals"."status" = 'rejected' AND char_length("approvals"."decision_note") BETWEEN 1 AND 1000)),
	CONSTRAINT "approvals_decided_check" CHECK (("approvals"."status" = 'pending') = ("approvals"."decided_at" IS NULL) AND ("approvals"."status" IN ('approved', 'rejected')) = ("approvals"."decided_by_user_id" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_decided_by_user_id_users_id_fk" FOREIGN KEY ("decided_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_incident_fkey" FOREIGN KEY ("workspace_id","incident_id") REFERENCES "public"."incidents"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "approvals" ADD CONSTRAINT "approvals_requested_by_agent_fkey" FOREIGN KEY ("workspace_id","requested_by_agent_id") REFERENCES "public"."agents"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "approvals_one_pending_key" ON "approvals" USING btree ("workspace_id","incident_id") WHERE "approvals"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "approvals_incident_idx" ON "approvals" USING btree ("workspace_id","incident_id","created_at");--> statement-breakpoint
CREATE INDEX "approvals_decided_idx" ON "approvals" USING btree ("workspace_id","decided_at");