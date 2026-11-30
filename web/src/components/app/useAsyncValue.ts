"use client";

import { useEffect, useState } from "react";

/** Runs `fn` whenever `key` changes and returns its result for that key: null while pending, on failure, or when `key` is null. */
export function useAsyncValue<T>(key: string | null, fn: () => Promise<T>): T | null {
  const [res, setRes] = useState<{ key: string; val: T } | null>(null);
  useEffect(() => {
    if (!key) return;
    let live = true;
    fn().then(
      (val) => {
        if (live) setRes({ key, val });
      },
      () => undefined,
    );
    return () => {
      live = false;
    };
    // `fn` is derived from `key`; re-running on `key` alone is the point.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return key && res?.key === key ? res.val : null;
}
