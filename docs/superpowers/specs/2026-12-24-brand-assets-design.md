# GrowPin brand assets on the website

Status: approved in conversation, 2026-12-24.

## Intent

Replace the placeholder branding (a yellow square, the word "GrowPin" and the default Next.js tab icon) with GrowPin's own logo and graphics.

Source files: the `gp-GraphicElements` folder supplied by the owner. Only the SVGs are used.

## Decisions

- **Logo:** the gp symbol plus "GrowPin", without the "AGENCY." line of the supplied logos, because the product is sold to agencies. (Owner's decision.)
- **Colours:** yellow symbol and white name in dark mode; all black in light mode. The theme tokens do not change.
- **Where the logo goes:** home page header and footer, privacy page, sign-in and sign-up, app sidebar (only the symbol when collapsed), phone top bar.
- **Icons:** yellow symbol on a near-black tile, for the browser tab and the phone home screen.
- **Graphics:**
  - Home page opening: large outlined arrow, faint, behind the headline and report preview.
  - Yellow closing band: cropped gp symbol in black at low strength, running off the edge.
  - Sign-in and sign-up: outlined gp symbol, faint, in the background.
  - "How it works": the three rising arrows once, as a small accent above the title.
- **Arabic:** the symbol is never mirrored; the logo starts at the reading side, so the name sits to its left. Background graphics move to the opposite side but are not flipped.

## Constraints

- Shared reports (`/r/[token]`), approval pages (`/a/[token]`) and PDFs gain no GrowPin branding. The two link pages already set their own tab icon (the agency's logo, or none); the new phone home-screen icon must not reach them either.
- Graphics are decorative: hidden from screen readers, never clickable, never causing sideways scroll, and never reducing text legibility.
- The logo's accessible name stays "GrowPin".

## Non-goals

- No GrowPin graphics on working screens beyond the logo.
- No new colours, fonts, copy or page sections. No changes to emails.

## Approaches

1. **Inline SVG components coloured by the current text colour (chosen).** One copy of each shape follows the theme with no flash or extra request. Costs a few KB of markup.
2. **Image files in `public/`.** Simple, but needs a file per colour and theme switching for each.
3. **CSS masks.** Recolourable, but harder to test and to read.

The owner left the how to the builder; approach 1 is the builder's call.

## Testing

- End-to-end: the logo shows on each listed page in English and Arabic; no sideways scroll on a phone; client-facing pages contain no GrowPin logo and do not use the GrowPin icon.
- By eye: dark and light, English and Arabic, phone and desktop.
