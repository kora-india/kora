"use client";

import { useSearchParams, usePathname } from "next/navigation";
import { useState, useEffect, useCallback, useRef } from "react";

/**
 * Manages URL query parameter synchronization for tabs.
 *
 * @param options.paramKey Name of the query parameter (defaults to "tab")
 * @param options.validTabs Array of allowed tab values
 * @param options.defaultTab Default fallback tab when query param is absent or invalid
 */
export function useQueryTab<T extends string>({
  paramKey = "tab",
  validTabs,
  defaultTab,
}: {
  paramKey?: string;
  validTabs: readonly T[] | T[];
  defaultTab: T;
}): [T, (newTab: T) => void] {
  const searchParams = useSearchParams();
  const pathname = usePathname();

  const getValidTab = useCallback((): T => {
    const raw = searchParams.get(paramKey);
    if (raw && (validTabs as T[]).includes(raw as T)) {
      return raw as T;
    }
    return defaultTab;
  }, [searchParams, paramKey, validTabs, defaultTab]);

  const [activeTab, setActiveTabState] = useState<T>(getValidTab);

  // Sync state if URL changes externally or via browser back/forward
  useEffect(() => {
    const tabFromUrl = getValidTab();
    if (tabFromUrl !== activeTab) {
      setActiveTabState(tabFromUrl);
    }
  }, [getValidTab, activeTab]);

  const setActiveTab = useCallback(
    (newTab: T) => {
      setActiveTabState(newTab);
      try {
        const params = new URLSearchParams(
          typeof window !== "undefined"
            ? window.location.search
            : searchParams.toString(),
        );
        params.set(paramKey, newTab);
        const query = params.toString();
        const newUrl = query ? `${pathname}?${query}` : pathname;
        if (typeof window !== "undefined") {
          window.history.replaceState(null, "", newUrl);
        }
      } catch {
        // Fallback for SSR or non-browser environments
      }
    },
    [pathname, paramKey, searchParams],
  );

  return [activeTab, setActiveTab];
}

/**
 * Manages an individual filter synced with the URL query parameters.
 *
 * @param key The query parameter key (e.g. "classId", "status", "q")
 * @param defaultValue Fallback value when query param is missing or cleared
 */
export function useQueryState<T extends string = string>(
  key: string,
  defaultValue: string = "",
): [T, (valOrFn: T | ((prev: T) => T)) => void] {
  const searchParams = useSearchParams();
  const pathname = usePathname();

  const urlValue = (searchParams.get(key) ?? defaultValue) as T;
  const [state, setState] = useState<T>(urlValue);
  // The current value, for functional updates made outside React's updater.
  const stateRef = useRef(state);

  // Follow the URL only when the URL itself changes (back/forward, links).
  // Comparing it with state on every state change undid a value just set
  // here while Next.js was still applying the new URL; with an effect that
  // sets another filter (the marks tab's subject) the two flipped back and
  // forth until React stopped with "Maximum update depth exceeded".
  // The router's copy can also lag behind quick writes (typing in a search
  // box), so the value is read from the address bar itself, which
  // replaceState updates at once: a late echo of "V" can't undo "Vik".
  useEffect(() => {
    const current = (new URLSearchParams(window.location.search).get(key) ??
      defaultValue) as T;
    stateRef.current = current;
    setState(current);
  }, [urlValue, key, defaultValue]);

  const setQueryState = useCallback(
    (newValOrFn: T | ((prev: T) => T)) => {
      const newVal =
        typeof newValOrFn === "function"
          ? (newValOrFn as (p: T) => T)(stateRef.current)
          : newValOrFn;
      stateRef.current = newVal;
      setState(newVal);
      // Not inside a state updater: Next.js turns replaceState into a router
      // update, which must not happen while React is rendering.
      try {
        const params = new URLSearchParams(
          typeof window !== "undefined"
            ? window.location.search
            : searchParams.toString(),
        );
        if (!newVal || newVal === defaultValue) {
          params.delete(key);
        } else {
          params.set(key, newVal);
        }
        const query = params.toString();
        const newUrl = query ? `${pathname}?${query}` : pathname;
        // Each replaceState is a Next.js router action, and one can cancel
        // a server action already in flight: write only real changes.
        if (
          typeof window !== "undefined" &&
          newUrl !== window.location.pathname + window.location.search
        ) {
          window.history.replaceState(null, "", newUrl);
        }
      } catch {
        // Fallback for SSR or non-browser environments
      }
    },
    [pathname, key, defaultValue, searchParams],
  );

  return [state, setQueryState];
}

/**
 * Helper hook for batch updating multiple URL query parameters at once.
 */
export function useQueryParams() {
  const searchParams = useSearchParams();
  const pathname = usePathname();

  const getParam = useCallback(
    (key: string, defaultValue: string = "") => {
      const p = searchParams.get(key);
      return p !== null && p !== undefined ? p : defaultValue;
    },
    [searchParams],
  );

  const setParams = useCallback(
    (updates: Record<string, string | null | undefined>) => {
      try {
        const params = new URLSearchParams(
          typeof window !== "undefined"
            ? window.location.search
            : searchParams.toString(),
        );
        for (const [key, value] of Object.entries(updates)) {
          if (value === null || value === undefined || value === "") {
            params.delete(key);
          } else {
            params.set(key, value);
          }
        }
        const query = params.toString();
        const newUrl = query ? `${pathname}?${query}` : pathname;
        if (typeof window !== "undefined") {
          window.history.replaceState(null, "", newUrl);
        }
      } catch {
        // Fallback for SSR or non-browser environments
      }
    },
    [pathname, searchParams],
  );

  return { getParam, setParams, searchParams };
}
