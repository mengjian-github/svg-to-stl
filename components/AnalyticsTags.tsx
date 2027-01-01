"use client";

import { useEffect } from "react";
import siteConfig from "@/lib/site-config.json";

type AnalyticsTags = {
  ga4?: string;
  gtm?: string;
  clarity?: string;
  cloudflare?: string;
  plausible?: { src?: string; domain?: string };
};

/**
 * Loads the owner's analytics tags on the production build only, once per
 * page. Renders nothing: in a useEffect the vendors' bootstrap runs as
 * ordinary code (never script text) and each tag's script element is appended
 * to the head with document.createElement. Preview and dev builds stay clean.
 */
export default function AnalyticsTags() {
  useEffect(() => {
    if (process.env.NEXT_PUBLIC_BUILD_ENV !== "production") return;
    // Tags are injected only once the document has finished loading and the
    // main thread is idle. A slow or unreachable vendor host can then never
    // hold up the page's load event or a first paint.
    let cancelled = false;
    const start = () => {
    if (cancelled) return;
    const w = window as typeof window & {
      __shipsiteAnalyticsTags?: boolean;
      dataLayer?: unknown[];
      gtag?: (...args: unknown[]) => void;
      clarity?: ((...args: unknown[]) => void) & { q?: unknown[] };
    };
    // The layout renders this once, but an old tab or a re-mounted tree must
    // never append the same tag twice.
    if (w.__shipsiteAnalyticsTags) return;
    w.__shipsiteAnalyticsTags = true;

    const tags = siteConfig.analyticsTags as AnalyticsTags | undefined;
    if (!tags) return;
    const head = document.head;

    if (typeof tags.ga4 === "string" && tags.ga4) {
      w.dataLayer = w.dataLayer || [];
      w.gtag = function gtag() { (w.dataLayer as unknown[]).push(arguments); };
      w.gtag("js", new Date());
      w.gtag("config", tags.ga4);
      const el = document.createElement("script");
      el.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(tags.ga4)}`;
      el.async = true;
      head.appendChild(el);
    }

    if (typeof tags.gtm === "string" && tags.gtm) {
      w.dataLayer = w.dataLayer || [];
      w.dataLayer.push({ "gtm.start": Date.now(), event: "gtm.js" });
      const el = document.createElement("script");
      el.src = `https://www.googletagmanager.com/gtm.js?id=${encodeURIComponent(tags.gtm)}`;
      el.async = true;
      head.appendChild(el);
    }

    if (typeof tags.clarity === "string" && tags.clarity) {
      if (!w.clarity) {
        const clarity = function clarity(this: unknown, ...args: unknown[]) {
          const q = (clarity as ((...a: unknown[]) => void) & { q?: unknown[] }).q;
          (clarity as ((...a: unknown[]) => void) & { q?: unknown[] }).q = q || [];
          (clarity as ((...a: unknown[]) => void) & { q?: unknown[] }).q!.push(args);
        } as ((...args: unknown[]) => void) & { q?: unknown[] };
        w.clarity = clarity;
      }
      const el = document.createElement("script");
      el.src = `https://www.clarity.ms/tag/${encodeURIComponent(tags.clarity)}`;
      el.async = true;
      head.appendChild(el);
    }

    if (typeof tags.cloudflare === "string" && tags.cloudflare) {
      const el = document.createElement("script");
      el.src = "https://static.cloudflareinsights.com/beacon.min.js";
      el.defer = true;
      el.setAttribute("data-cf-beacon", JSON.stringify({ token: tags.cloudflare }));
      head.appendChild(el);
    }

    const src = tags.plausible?.src;
    if (typeof src === "string" && src) {
      try {
        if (new URL(src).protocol === "https:") {
          const el = document.createElement("script");
          el.src = src;
          el.defer = true;
          if (typeof tags.plausible?.domain === "string" && tags.plausible.domain) {
            el.setAttribute("data-domain", tags.plausible.domain);
          }
          head.appendChild(el);
        }
      } catch {
        // An invalid address is skipped, never broken into the page.
      }
    }
    };
    const schedule = () => {
      if (cancelled) return;
      const idle = (window as typeof window & {
        requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      }).requestIdleCallback;
      if (typeof idle === "function") idle(start, { timeout: 2000 });
      else window.setTimeout(start, 1);
    };
    if (document.readyState === "complete") {
      window.setTimeout(schedule, 0);
    } else {
      window.addEventListener("load", schedule, { once: true });
    }
    return () => {
      cancelled = true;
      window.removeEventListener("load", schedule);
    };
  }, []);

  return null;
}
