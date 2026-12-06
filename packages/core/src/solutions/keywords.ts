// What a keyword search sends to websearch_to_tsquery (step 5.2, learning/fts/learn.md §8).

/**
 * A dash between two letters or digits becomes a space: "connection-pool" then finds text that
 * says "connection pool" as well as "connection-pool" (the parser stores the hyphenated word and
 * its parts, but the query "connection-pool" asks for the hyphenated word itself). A dash after
 * a space ("-staging") is untouched: it still means "without".
 */
export function keywordText(query: string): string {
  return query.replace(/(?<=[\p{L}\p{N}])-(?=[\p{L}\p{N}])/gu, " ");
}
