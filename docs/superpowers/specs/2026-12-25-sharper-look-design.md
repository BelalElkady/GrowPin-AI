# A sharper look: sign-in, dashboard and landing page

**Status:** approved by the owner on 2026-12-25 ("sounds right, keep my landing page text and run with it").

## Why

The owner likes the look of a sister product (growpinpro.replit.app) and wants GrowPin to look like it: fonts,
text boxes, layout. Not its colours, and not its words, which describe a different product.

## Goals

- English headings in Bricolage Grotesque, text in Instrument Sans, figures and small labels in JetBrains Mono.
  Arabic stays in IBM Plex Sans Arabic; the new fonts have no Arabic letters.
- Text boxes 36 px tall, small corners (6 px), thin border, faint shadow. Dropdowns, buttons and badges match.
  Buttons are pills only on the landing page.
- Cards that have a heading get a title bar with a line under it.
- Page titles are larger, with a small label above them.
- Sign-in and sign-up: a dark panel with a grid, a three-line headline (last line yellow) and four tiles naming what
  GrowPin does; beside it, a form card with Google first when it is on, "or", the fields, and a button that shows the
  password. On a phone only the card shows. The two password-reset pages use the same screen.
- The side menu still opens on hover; the current page gets a yellow marker.
- Landing page: the owner's sections and text, unchanged and in the same order, with very large headlines, small
  labels above sections, numbered columns, one dark full-width section, a yellow closing banner and a large footer.

## Not goals

- No colour changes, no new landing claims, no invented scores, quotes or prices.
- No behaviour changes beyond the show-password button. No client brand colour changes on reports.

## Constraints

- Works in English and Arabic (mirrored), dark and light. Only logical CSS sides.
- Spaced-out capitals break joined Arabic letters: in Arabic, labels have no letter spacing.
- Yellow text is unreadable on white: labels are a dark gold in the light theme.
- Fonts are served from the site itself (the security policy allows no other font host).

## Approaches

1. **Change the shared pieces and the theme, then the pages that need new layout (chosen).** Every page picks the look
   up at once and stays consistent.
2. Restyle page by page. More control, but pages drift apart and many are missed.
3. Copy the other site's code. It is a different stack, and its text and colours are unwanted.

## Left to the builder

Spacing, exact headline sizes per screen width, and which hand-made cards take the title bar.
