# 0051. One token file, a stylesheet per component, and shared primitives

## Status

accepted

## Date

2026-12-26

## Context

The review UI had one stylesheet of 1,673 lines. Which rule belonged to which component was a
matter of searching for class names, and two people working on two pages edited the same file.

It also had only one look: a light palette whose primary button, links, secondary text, status
pills and focus ring were all under the contrast WCAG AA asks for (white on the primary button was
2.62 to 1, the focus ring 1.40), and no width breakpoint, so on a phone the review page left 70px
for the comparison and cut Approve and Deny off. Buttons, notices, search boxes and empty states
were written out by hand on each page.

## Decision

- **Tokens.** `apps/web/src/styles/tokens.css` holds every colour, font size, spacing step and
  shadow. No other stylesheet writes a colour. `base.css` beside it holds the elements and the few
  classes every page uses.
- **Themes.** A colour is one declaration, `light-dark(<light>, <dark>)`. `color-scheme` picks the
  side: the system's by default, or the one chosen in the user menu, which sets `data-theme` on
  `<html>`. `apps/web/public/theme.js` applies a stored choice before the first paint. It is a
  file, not an inline script, so that a content security policy can forbid inline scripts.
- **A stylesheet per component.** It sits next to the component, which imports it last, after the
  components it uses. A feature's rules therefore come after those of the primitives it adjusts.
- **Three breakpoints**, in width and downwards: phone (640px), tablet (1024px), narrow (1280px).
  The phone one is also `isPhone()` in `components/breakpoints.ts`, for what CSS cannot choose.
  A width says how much fits, not what points at it, so the size of a shared control asks for
  `(width < 640px), (pointer: coarse)`: a tablet, and a phone on its side, are touched too.
- **Bars that stay on screen.** What gets focus stops clear of them through `scroll-margin`
  (`base.css`). A page with a bar of its own sets `--stuck-top` or `--stuck-bottom` around its content
  and no margin inside the bar. `scroll-padding` on the page would be shorter, but the page then jumps
  each time a control in a stuck bar gets focus.
- **High contrast.** Windows replaces every colour there, so `base.css` marks what is pressed or
  current with the system's highlight, by its `aria-pressed`, `aria-checked` or `aria-current`. A
  state that only a class says is not seen.
- **The web font waits, not the page.** `index.html` only preloads its stylesheet, and
  `app/webfont.ts` applies it, so a network that blocks the font's host still shows the page at once.
- **Primitives.** Buttons, icon buttons, dialogs, drawers, menus, selects, search boxes, empty states,
  banners, copy buttons, keys and tooltips come from `components/`. A page does not write its own.
  An icon button cannot be made without a label. What explains a control is its `tooltip`, which the
  keyboard shows too, not a `title`; that is for text that is cut off. A busy button keeps focus: it is
  `aria-disabled`, not `disabled`. A dialog is the browser's own modal `<dialog>`, and the page's shortcuts are off
  while one is open.
- **Titles.** Every page renders `<PageTitle>`, most specific part first.

## Consequences

- A theme or contrast change is made in one file, and `scripts/web-styles.test.mjs` fails when a
  text, button, focus or status pair drops under WCAG AA in either theme, when another stylesheet
  writes a colour, when one uses a property that nothing sets, or when a shared control is sized for
  fingers on a phone only.
- `light-dark()` needs a 2024 browser. Vite rewrites it for older ones.
- Captures keep a white backdrop and a neutral frame in both themes, so a transparent web capture
  looks the same to every reviewer.
- jsdom has no modal dialogs and no layout. `src/test/setup.ts` stands in for opening and closing
  one; that focus stays inside and is not covered, that a phone never scrolls sideways and that no theme flashes are
  checked in `e2e/review.spec.ts`.

## Alternatives considered

- **Two blocks of tokens**, one under `prefers-color-scheme` and one under `data-theme`: the dark
  palette would be written twice.
- **CSS modules or a CSS-in-JS library**: they isolate class names, which has not been a problem
  here, and cost a rename of every class (the tests and the Playwright suites use some) or a
  dependency.
- **A component library**: the UI needs about a dozen small pieces, and the browser now has the
  hard one, the modal dialog.
