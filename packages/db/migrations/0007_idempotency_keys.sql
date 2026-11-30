CREATE TABLE "idempotency_keys" (
	"workspace_id" uuid NOT NULL,
	"token_id" uuid NOT NULL,
	"key" text NOT NULL,
	"operation" text NOT NULL,
	"request_hash" text NOT NULL,
	"response" json,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "idempotency_keys_pkey" PRIMARY KEY("token_id","key"),
	CONSTRAINT "idempotency_keys_key_check" CHECK (char_length("idempotency_keys"."key") BETWEEN 8 AND 200)
);
--> statement-breakpoint
-- Moved up by hand: Drizzle wrote it last, but the composite foreign key below needs it.
ALTER TABLE "agent_tokens" ADD CONSTRAINT "agent_tokens_workspace_id_id_key" UNIQUE("workspace_id","id");
--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "public"."workspaces"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_token_fkey" FOREIGN KEY ("workspace_id","token_id") REFERENCES "public"."agent_tokens"("workspace_id","id") ON DELETE cascade ON UPDATE no action;