"use client";

import { useSyncExternalStore } from "react";

const noop = () => () => {};

/**
 * False in the server HTML and until React has hydrated the page, then true. Forms that submit through JavaScript
 * (sign-in, double authentification) stay disabled until then: a native submit before hydration must never happen.
 */
export function useHydrated(): boolean {
  return useSyncExternalStore(
    noop,
    () => true,
    () => false,
  );
}
