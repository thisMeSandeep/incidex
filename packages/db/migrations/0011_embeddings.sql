-- Step 5.3: pgvector (in the pgvector/pgvector image everywhere: docker-compose.yml, CI and
-- production). Written by hand: Drizzle does not create extensions.
CREATE EXTENSION IF NOT EXISTS vector;
--> statement-breakpoint
ALTER TABLE "incidents" ADD COLUMN "embedding" vector(1024);--> statement-breakpoint
ALTER TABLE "incidents" ADD COLUMN "embedding_model" text;--> statement-breakpoint
ALTER TABLE "solutions" ADD COLUMN "embedding" vector(1024);--> statement-breakpoint
ALTER TABLE "solutions" ADD COLUMN "embedding_model" text;--> statement-breakpoint
ALTER TABLE "incidents" ADD CONSTRAINT "incidents_embedding_check" CHECK (("incidents"."embedding" IS NULL) = ("incidents"."embedding_model" IS NULL));--> statement-breakpoint
ALTER TABLE "solutions" ADD CONSTRAINT "solutions_embedding_check" CHECK (("solutions"."embedding" IS NULL) = ("solutions"."embedding_model" IS NULL));