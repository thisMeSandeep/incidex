CREATE TYPE "public"."audit_kind" AS ENUM('tool', 'resource', 'prompt');--> statement-breakpoint
CREATE TYPE "public"."audit_outcome" AS ENUM('ok', 'replayed', 'error', 'limited');--> statement-breakpoint
CREATE TABLE "audit_log" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"agent_name" text NOT NULL,
	"token_id" uuid NOT NULL,
	"incident_id" uuid,
	"kind" "audit_kind" NOT NULL,
	"name" text NOT NULL,
	"input" json NOT NULL,
	"outcome" "audit_outcome" NOT NULL,
	"error" text,
	"duration_ms" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_agent_fkey" FOREIGN KEY ("workspace_id","agent_id") REFERENCES "public"."agents"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "audit_log_workspace_idx" ON "audit_log" USING btree ("workspace_id","id");--> statement-breakpoint
CREATE INDEX "audit_log_agent_idx" ON "audit_log" USING btree ("workspace_id","agent_id","id");--> statement-breakpoint
CREATE INDEX "audit_log_name_idx" ON "audit_log" USING btree ("workspace_id","name","id");--> statement-breakpoint
-- Written by hand: Drizzle has no triggers. The log is append-only for every connection, our own
-- code included. Deleting a workspace may take its entries along: by then its row is gone.
CREATE FUNCTION "audit_log_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' AND NOT EXISTS (SELECT 1 FROM workspaces WHERE id = OLD.workspace_id) THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'audit_log is append-only';
END;
$$;--> statement-breakpoint
CREATE TRIGGER "audit_log_append_only" BEFORE UPDATE OR DELETE ON "audit_log" FOR EACH ROW EXECUTE FUNCTION "audit_log_append_only"();
