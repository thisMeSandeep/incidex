-- Hand-written (Drizzle does not manage functions): joins tags for the generated search column.
-- array_to_string is only STABLE, because turning some element types into text depends on
-- settings (timestamptz and the time zone); a generated column needs IMMUTABLE. For text[] the
-- result depends on nothing but the input, so declaring this IMMUTABLE is true.
CREATE FUNCTION solutions_tags_text(tags text[]) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  RETURN array_to_string(tags, ' ');
--> statement-breakpoint
ALTER TABLE "solutions" ADD COLUMN "search" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('english', "solutions"."title"), 'A') || setweight(to_tsvector('english', solutions_tags_text("solutions"."tags")), 'A') || setweight(to_tsvector('english', "solutions"."symptoms"), 'B') || setweight(to_tsvector('english', "solutions"."root_cause"), 'C') || setweight(to_tsvector('english', "solutions"."fix"), 'D')) STORED;--> statement-breakpoint
CREATE INDEX "solutions_search_idx" ON "solutions" USING gin ("search");