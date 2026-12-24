# Brand Assets Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put GrowPin's own logo, icons and graphics on the website.

**Architecture:** Shape data copied from the supplied SVGs lives in one file; small components draw it in the current text colour, so themes need no second file. Icons use Next.js file conventions in `src/app`.

**Tech Stack:** Next.js 16, Tailwind 4, next-intl, Playwright. No new dependencies.

**Spec:** `docs/superpowers/specs/2026-12-24-brand-assets-design.md`

## Global Constraints

- The logo is the gp symbol plus "GrowPin", never "AGENCY."; its accessible name is `common.appName`.
- Dark: yellow symbol, white name. Light: all black. Theme tokens do not change.
- The symbol and graphics are never mirrored; in Arabic, graphics move to the opposite side.
- Graphics are `aria-hidden`, `pointer-events-none`, and cause no sideways scroll.
- No GrowPin branding on `/r/[token]`, `/a/[token]` or PDFs.
- Tab icon stays `src/app/icon.ico`, not `favicon.ico`: Next.js adds a `favicon` to every page, including the client ones.

## Review Focus

- Phone width (375 px), either language: no sideways scroll on the home or sign-in page.
- Light mode: the symbol is dark, not yellow on white.
- Collapsed sidebar in Arabic: the symbol is inside the visible strip.
- Shared link: no `apple-touch-icon` from GrowPin.
- Clicks on the hero, closing band and sign-in form are not caught by a graphic.

---

### Task 1: Logo

**Files:** create `src/components/brand/growpin-shapes.ts`, `src/components/brand/growpin-logo.tsx`; modify `landing-nav.tsx`, `landing-sections.tsx` (footer), `privacy/page.tsx`, `(auth)/layout.tsx`, `sidebar.tsx`; test `e2e/brand-assets.spec.ts`.

**Interfaces:** produces `MARK`, `WORDMARK`, `ARROW`, `CHEVRONS`: `{ viewBox: string; paths: string[] }`, and `GrowPinLogo({ className?, nameClassName? })`, with `data-testid="growpin-logo"` and `growpin-mark` on the symbol.

- [ ] Write failing tests: the logo is visible with the name "GrowPin" on `/`, `/privacy`, `/sign-in`, `/sign-up` in `en` and `ar`; symbol colour is `rgb(245, 239, 66)` in dark and `rgb(17, 17, 17)` in light; the collapsed sidebar contains the whole symbol in both languages; the phone top bar shows it.
- [ ] Implement, replacing each yellow square and text name.

### Task 2: Icons

**Files:** replace `src/app/icon.ico` (16, 32, 48 px); create `src/app/apple-icon.png` (180 px); modify `e2e/share.spec.ts`, `e2e/approvals.spec.ts`.

- [ ] Tests: `/en` links both icons and both return 200; shared and approval pages have no `link[rel="apple-touch-icon"]`.
- [ ] Draw the symbol in `#F5EF42` on a `#0E0F10` tile. The home-screen icon is a full square; the phone rounds it.

### Task 3: Graphics

**Files:** create `src/components/brand/growpin-graphics.tsx`; modify `src/app/[locale]/page.tsx`, `landing-sections.tsx`, `(auth)/layout.tsx`.

**Interfaces:** `OutlineArrow`, `OutlineMark`, `SolidMark`, `RisingArrows`, each `({ className? })`. Outlines use `vector-effect: non-scaling-stroke`, because the supplied 1-2 unit strokes vanish at page size.

- [ ] Tests: no sideways scroll at 375 px and 1280 px in both languages on `/` and `/sign-in`; every graphic is `aria-hidden` and has `pointer-events: none`; the outlined arrow's centre is right of the middle in English and left in Arabic.
- [ ] Place them as the spec says, then check by eye in both themes, both languages, phone and desktop.

### Task 4: Verify

- [ ] `npm run check`, `npx supabase test db`, `npm run e2e` all pass; then commit.
