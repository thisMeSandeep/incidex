-- First: the composite foreign key below needs a unique target (Drizzle wrote it last).
ALTER TABLE "solutions" ADD CONSTRAINT "solutions_workspace_id_id_key" UNIQUE("workspace_id","id");--> statement-breakpoint
CREATE TABLE "solution_uses" (
	"workspace_id" uuid NOT NULL,
	"solution_id" uuid NOT NULL,
	"incident_id" uuid NOT NULL,
	"created_by_user_id" uuid,
	"created_by_agent_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "solution_uses_pkey" PRIMARY KEY("solution_id","incident_id"),
	CONSTRAINT "solution_uses_one_author" CHECK (num_nonnulls("solution_uses"."created_by_user_id", "solution_uses"."created_by_agent_id") = 1)
);
--> statement-breakpoint
ALTER TABLE "solution_uses" ADD CONSTRAINT "solution_uses_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solution_uses" ADD CONSTRAINT "solution_uses_solution_fkey" FOREIGN KEY ("workspace_id","solution_id") REFERENCES "public"."solutions"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solution_uses" ADD CONSTRAINT "solution_uses_incident_fkey" FOREIGN KEY ("workspace_id","incident_id") REFERENCES "public"."incidents"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "solution_uses" ADD CONSTRAINT "solution_uses_created_by_agent_fkey" FOREIGN KEY ("workspace_id","created_by_agent_id") REFERENCES "public"."agents"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "solution_uses_incident_idx" ON "solution_uses" USING btree ("workspace_id","incident_id");
