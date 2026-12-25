"use client";

import { filtersHref, readFilters } from "@/lib/incident-filters";
import { useUrlView } from "@/lib/use-url-view";

/** What the incident list shows. */
export const useView = () => useUrlView(readFilters, filtersHref);
