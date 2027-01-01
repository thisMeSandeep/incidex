/** The cookie with the slug of the workspace this browser showed last. */
export const LAST_WORKSPACE = "last-workspace";

/**
 * Written by the sidebar once a workspace is on the screen: on the server, a link that is only
 * fetched ahead would count as a visit. It says where /home goes, and gives no access.
 */
export function rememberWorkspace(slug: string) {
  // biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is missing in older browsers
  document.cookie = `${LAST_WORKSPACE}=${slug}; path=/; max-age=31536000; samesite=lax`;
}

/**
 * The one used last, if this person is (still) in it: the browser may be shared, and people
 * leave and are removed. Otherwise the first.
 */
export function workspaceToOpen<T extends { slug: string }>(
  mine: T[],
  last: string | undefined,
): T | undefined {
  return mine.find((w) => w.slug === last) ?? mine[0];
}
