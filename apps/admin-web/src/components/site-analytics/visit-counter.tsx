"use client";

import { Analytics, type BeforeSendEvent } from "@vercel/analytics/next";
import { visitUrl } from "./visit-url";

const beforeSend = (event: BeforeSendEvent) => ({
  ...event,
  url: visitUrl(event.url),
});

/**
 * The fixed /_vercel paths, rather than the random ones Vercel makes for each
 * build: middleware.ts lets these through without signing in, and can't know
 * the others.
 */
export function VisitCounter() {
  return (
    <Analytics
      beforeSend={beforeSend}
      scriptSrc="/_vercel/insights/script.js"
      viewEndpoint="/_vercel/insights/view"
      eventEndpoint="/_vercel/insights/event"
      sessionEndpoint="/_vercel/insights/session"
    />
  );
}
