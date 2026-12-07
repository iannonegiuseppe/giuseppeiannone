"use client";

import { useCallback, useRef } from "react";

// Contact form hardening pass — shared by ContactForm.tsx and
// LibriForm.tsx, both of which post to the same /api/contact and both of
// which now need a token from /api/contact-token (see formToken.ts's own
// comment for what it encodes). Fetched on the visitor's FIRST FOCUS
// inside the form (primeToken, wired to the <form>'s bubbling onFocus),
// not on mount: ContactBlock renders this form at the foot of nearly
// every page, /api/contact-token is force-dynamic (uncacheable by design),
// so fetching on mount cost one function invocation per page view of
// every page, for a form almost nobody fills — a real share of the Fluid
// Active CPU that got the Hobby team paused on 1 Dec 2026. The 3-second
// "too fast" floor now counts from first focus instead of from render,
// which no human filling name, contact and message gets under. getToken()
// covers the rare case someone submits before that fetch resolves,
// refreshToken() is what a caller reaches for after the server reports
// the current one expired — never a NEW hook state a re-render could
// race, just a ref holding whatever the latest fetch returned.
export function useFormToken() {
  const tokenRef = useRef<string | null>(null);
  const pendingRef = useRef<Promise<string> | null>(null);

  const fetchToken = useCallback((): Promise<string> => {
    if (pendingRef.current) return pendingRef.current;
    const promise = fetch("/api/contact-token")
      .then((res) => {
        if (!res.ok) throw new Error(`contact-token request failed: ${res.status}`);
        return res.json();
      })
      .then((data: { token: string }) => {
        tokenRef.current = data.token;
        return data.token;
      })
      .finally(() => {
        pendingRef.current = null;
      });
    pendingRef.current = promise;
    return promise;
  }, []);

  // Errors here are not fatal — a submit-time call to getToken() below
  // will simply try again; nothing needs to surface to the visitor just
  // because the first-focus prefetch itself failed once. Idempotent: every
  // later focus inside the form is a no-op once a token is held or pending.
  const primeToken = useCallback((): void => {
    if (tokenRef.current || pendingRef.current) return;
    fetchToken().catch(() => undefined);
  }, [fetchToken]);

  const getToken = useCallback((): Promise<string> => {
    if (tokenRef.current) return Promise.resolve(tokenRef.current);
    return fetchToken();
  }, [fetchToken]);

  const refreshToken = useCallback((): Promise<string> => {
    tokenRef.current = null;
    return fetchToken();
  }, [fetchToken]);

  return { getToken, refreshToken, primeToken };
}
