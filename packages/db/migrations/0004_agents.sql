CREATE TABLE "agents" (
	"id" uuid PRIMARY KEY NOT NULL,
	"workspace_id" uuid NOT NULL,
	"name" text NOT NULL,
	"created_by_user_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "agents_workspace_id_id_key" UNIQUE("workspace_id","id"),
	CONSTRAINT "agents_name_check" CHECK (char_length("agents"."name") BETWEEN 1 AND 100)
);
--> statement-breakpoint
ALTER TABLE "action_items" ALTER COLUMN "created_by_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "incidents" ALTER COLUMN "created_by_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "action_items" ADD COLUMN "created_by_agent_id" uuid;--> statement-breakpoint
ALTER TABLE "incidents" ADD COLUMN "created_by_agent_id" uuid;--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agents" ADD CONSTRAINT "agents_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "agents_workspace_name_key" ON "agents" USING btree ("workspace_id",lower("name"));--> statement-breakpoint
ALTER TABLE "action_items" ADD CONSTRAINT "action_items_created_by_agent_fkey" FOREIGN KEY ("workspace_id","created_by_agent_id") REFERENCES "public"."agents"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_created_by_agent_fkey" FOREIGN KEY ("workspace_id","created_by_agent_id") REFERENCES "public"."agents"("workspace_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "action_items" ADD CONSTRAINT "action_items_one_author" CHECK (num_nonnulls("action_items"."created_by_user_id", "action_items"."created_by_agent_id") = 1);--> statement-breakpoint
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_one_author" CHECK (num_nonnulls("incidents"."created_by_user_id", "incidents"."created_by_agent_id") = 1);