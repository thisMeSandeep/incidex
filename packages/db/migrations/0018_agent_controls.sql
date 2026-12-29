ALTER TABLE "agent_tokens" ADD COLUMN "label" text;--> statement-breakpoint
ALTER TABLE "agent_tokens" ADD COLUMN "expires_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agents" ADD COLUMN "disabled_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "agent_tokens" ADD CONSTRAINT "agent_tokens_label_check" CHECK (char_length("agent_tokens"."label") BETWEEN 1 AND 60);