CREATE TYPE "public"."document_kind" AS ENUM('notes');--> statement-breakpoint
CREATE TABLE "documents" (
	"workspace_id" uuid NOT NULL,
	"incident_id" uuid NOT NULL,
	"kind" "document_kind" NOT NULL,
	"state" "bytea" NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "documents_pkey" PRIMARY KEY("workspace_id","incident_id","kind")
);
--> statement-breakpoint
ALTER TABLE "documents" ADD CONSTRAINT "documents_incident_fkey" FOREIGN KEY ("workspace_id","incident_id") REFERENCES "public"."incidents"("workspace_id","id") ON DELETE cascade ON UPDATE no action;