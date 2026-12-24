"use client";

import { useSyncExternalStore } from "react";
import { COLLAPSED, SIDEBAR_KEY } from "@/lib/sidebar-script";

const listeners = new Set<() => void>();

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const isCollapsed = () =>
  document.documentElement.dataset.sidebar === COLLAPSED;

/** Changes the page at once, so what this shows can be focused in the same event. */
export function setSidebarCollapsed(collapsed: boolean) {
  const { dataset } = document.documentElement;
  if (collapsed) dataset.sidebar = COLLAPSED;
  else delete dataset.sidebar;
  try {
    if (collapsed) localStorage.setItem(SIDEBAR_KEY, COLLAPSED);
    else localStorage.removeItem(SIDEBAR_KEY);
  } catch {
    // Storage is blocked or full: it still holds until the next reload.
  }
  for (const listener of listeners) listener();
}

/**
 * Whether the sidebar shows only icons: a choice for this browser, like the theme. For labels and
 * tooltips; the look follows the attribute itself, which is right before React starts.
 */
export const useSidebarCollapsed = () =>
  useSyncExternalStore(subscribe, isCollapsed, () => false);
