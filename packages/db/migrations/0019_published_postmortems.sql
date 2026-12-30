CREATE TABLE "published_postmortems" (
	"workspace_id" uuid NOT NULL,
	"incident_id" uuid NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"state" "bytea" NOT NULL,
	"title" text NOT NULL,
	"text" text NOT NULL,
	"published_by_user_id" uuid NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	"search" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', "published_postmortems"."title"), 'A') || setweight(to_tsvector('english', "published_postmortems"."text"), 'C')) STORED,
	"embedding" vector(1024),
	"embedding_model" text,
	CONSTRAINT "published_postmortems_pkey" PRIMARY KEY("workspace_id","incident_id"),
	CONSTRAINT "published_postmortems_text_check" CHECK (char_length("published_postmortems"."text") BETWEEN 1 AND 300000),
	CONSTRAINT "published_postmortems_embedding_check" CHECK (("published_postmortems"."embedding" IS NULL) = ("published_postmortems"."embedding_model" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "published_postmortems" ADD CONSTRAINT "published_postmortems_published_by_user_id_users_id_fk" FOREIGN KEY ("published_by_user_id") REFERENCES "public"."users"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "published_postmortems" ADD CONSTRAINT "published_postmortems_incident_fkey" FOREIGN KEY ("workspace_id","incident_id") REFERENCES "public"."incidents"("workspace_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "published_postmortems_embedding_idx" ON "published_postmortems" USING hnsw ("embedding" vector_cosine_ops);--> statement-breakpoint
CREATE INDEX "published_postmortems_search_idx" ON "published_postmortems" USING gin ("search");