"use client";

import { useEffect, useState } from "react";
import type { Place } from "@/lib/types";

const cache = new Map<string, Place[]>();

/** Debounced /api/autosuggest lookup; only fetches while `enabled` (the destination panel is open). */
export function useSuggestions(query: string, enabled: boolean, locale = "fr") {
  const text = query.trim().toLowerCase();
  // Suggestions are named in the page's language: one cache entry per language.
  const key = `${locale}:${text}`;
  const [state, setState] = useState<{ key: string; places: Place[] } | null>(null);

  useEffect(() => {
    if (!enabled || cache.has(key)) return;
    const ctrl = new AbortController();
    const t = setTimeout(async () => {
      try {
        const res = await fetch(`/api/autosuggest?q=${encodeURIComponent(text)}${locale === "fr" ? "" : `&lang=${locale}`}`, { signal: ctrl.signal });
        if (!res.ok) return;
        const { places } = (await res.json()) as { places: Place[] };
        cache.set(key, places);
        setState({ key, places });
      } catch {
        // Aborted or offline: keep the previous suggestions.
      }
    }, text ? 120 : 0);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [key, text, locale, enabled]);

  const places = cache.get(key) ?? (state?.key === key ? state.places : undefined);
  return { places: places ?? [], loading: enabled && places === undefined, forQuery: text };
}
