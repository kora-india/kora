---
version: 1
slug: "src-components-auth-auth-shell-tsx"
primary_target: "src/components/auth/auth-shell.tsx"
related_targets:
  ["src/app/(auth)/login/page.tsx", "src/app/(auth)/register/page.tsx"]
---

# Sign-in and sign-up (admin-web)

Scope: apps/admin-web auth shell, shared by /login and /register (same layout; only heading and form differ). Mode: Operate.
Audience: principals, owners and office staff signing in at a desk, often daily; new schools arriving from koraschools.in to sign up.
Constraints: no school names, customer counts or testimonials; claims only from landing-content.ts and the plan catalogue; must fit 1366x768 laptops without scrolling; phones must work.

## Direction contract

THESIS: Signing in follows Kori's route: on a violet field a dotted saffron route climbs past three true things Kora does and arrives at the form. It refuses the stock split screen of gradient panel plus fake customer cards.

OWN-WORLD: Flat Kora violet #7C3AED field, no gradient wash or grid texture; white form side. Saffron #F59E0B dotted route and stop rings with white centres; Kori's hello drawing. Geist throughout: white 44px headline on violet, 18px stop labels; the form keeps the app's standard inputs and violet primary button.

STORY: Staff recognise Kora and sign in within seconds. A new school reads three short truths (WhatsApp receipts, teachers working offline, the free trial) and creates an account.

FIRST VIEWPORT: From 1024px: left half violet, wordmark top-left, headline under it, Kori bottom-left with the route rising through three labelled stops toward the upper right; right half white, form centred at 380px with "Sign in" as the primary action. Below 1024px: a compact violet header with Kori and the headline, stops as a short list, then the form.

FORM: Flight path, position 2 of 7 on the grounded list; seed:a0d32bb4ac718feb.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
