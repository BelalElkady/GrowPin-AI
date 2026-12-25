# A sharper look: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Steps use checkbox (`- [ ]`) syntax.

**Goal:** Give GrowPin the look in the spec without changing what it does.

**Architecture:** Fonts and tokens in `globals.css`; shared pieces in `src/components/ui`; then the auth screen, the app
shell and the landing page. New CSS utilities `num`, `eyebrow`, `grid-paper`, `panel` and `panel-title` carry the look.

**Tech Stack:** Next.js (App Router), Tailwind 4, next-intl, next/font.

**Spec:** `docs/superpowers/specs/2026-12-25-sharper-look-design.md`

## Global Constraints

- `en` and `ar`, dark and light; logical CSS sides only (`tests/unit/logical-css.test.ts`).
- Every new message exists in both languages (`tests/unit/messages.test.ts`).
- Landing copy is not edited. Existing `data-testid`s and element ids stay.
- Tests run in GitHub Actions, not on the owner's computer; types and lint may run locally.

## Review Focus

- Arabic words on an English page use the Arabic font, not Arial's (order of the font list).
- An always-dark panel in the light theme shows its yellow logo and light text.
- The show-password button does not submit the form and is reachable by keyboard.
- No sideways scrolling at 375 px with the large headlines, in either language.
- Long Arabic and English titles wrap inside their page header.

### Task 1: Fonts, tokens and shared pieces

**Files:** `src/app/globals.css`, `src/app/[locale]/layout.tsx`, `src/components/ui/*`, `src/components/reports/origin-tag.tsx`

- [ ] Test in `e2e/look.spec.ts`: on `/en/sign-in`, `#email` is 36 px tall and `h1` uses "Bricolage Grotesque"; on
      `/ar/sign-in`, `h1` does not start with it.
- [ ] Add the fonts, `--radius: 0.5rem`, the utilities, and restyle input, select, textarea, button, badge, table.

### Task 2: Auth screen

**Files:** create `src/components/auth/auth-panel.tsx`, `src/components/auth/password-input.tsx`; modify the `(auth)`
layout, the three auth forms, `messages/*.json` (`auth.panel.*`, `auth.showPassword`, `auth.hidePassword`).

**Produces:** `AuthPanel()` (client, reads the path), `PasswordInput(props: React.ComponentProps<"input">)`.

- [ ] Tests in `e2e/look.spec.ts`: the panel shows at 1280 px and not at 375 px; the button turns `#password` into text
      and back without submitting; in the light theme the panel's logo is `rgb(245, 239, 66)`.
- [ ] Build it. `e2e/brand-assets.spec.ts` clicks the first of the two logos.

### Task 3: App shell and pages

**Files:** `page-header.tsx`, `sidebar.tsx`, every page with a hand-made `h1`, hand-made cards; `messages/*.json` (`eyebrow.*`).

**Produces:** `PageHeader({ eyebrow?, title, description?, actions?, titleTestId? })`.

- [ ] Test: after creating an agency, the home page's current menu link has the marker and the header has its label.
- [ ] Build it; replace hand-made page titles with `PageHeader`; headed cards use `panel` and `panel-title`.

### Task 4: Landing page

**Files:** `src/app/[locale]/page.tsx`, `src/components/landing/*`

- [ ] Existing `e2e/landing.spec.ts` and `e2e/brand-assets.spec.ts` keep passing (three graphics, the first at the end side).
- [ ] Build it from the existing messages only.

### Task 5: Check it by eye

- [ ] Screenshots of auth, landing and app pages in both languages and themes, at 1440 and 375 px; fix what looks wrong.
- [ ] `npm run lint`, `npm run typecheck`; push; the branch's Actions run is green.
