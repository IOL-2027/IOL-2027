# Registration portal: design system

The rules behind the registration portal (`src/registration`), set in the UX overhaul of 17 December 2026. The public
site keeps its own look (see `src/index.css` and `src/portal/portal.css`); this file is about the portal people work in.

The aim: a long form that feels short. Nothing is cut — every step, notice and sentence stays — but each screen asks
for one thing at a time, says plainly what is next, and looks the same way for the same job everywhere.

## Tokens

All live at the top of `src/registration/registration.css`, on `.reg-page`. Use a token; never a raw value.

| | Tokens | Use |
|---|---|---|
| Type | `--reg-fs-xs` 13 · `sm` 14 · `md` 16 · `lg` 18 · `xl` 22 · `2xl` 28 | Body is `md`. Hints, chips and small print `sm`/`xs`. Step titles `2xl`, card titles `xl`. The big display headlines (38, 46) only on the sign-in and sign-up screens. |
| Weight | 400 · 600 · 700 | 400 text; 600 labels, links, status; 700 headings, buttons, numbers. No 500 or 800. |
| Space | multiples of 4 | 4–8 inside a field, 24 between fields, 16 between cards. |
| Corners | `--reg-radius-xs` 6 · `--reg-radius` 8 · `--reg-radius-lg` 16 · pill · circle | Pills for buttons only. 8 for inputs, choices and boxes inside a card. 16 for cards. 6 for status chips. Circles for step marks. |
| Controls | `--reg-control` 48 · `--reg-control-sm` 36 | 44 minimum on touch screens (`pointer: coarse` or ≤640px). |

## Colour has one job each

- **Orange** (`--reg-accent`): the one main action on a screen. At most one orange button in view.
- **Amber-brown** (`--reg-attn-text`, `--reg-attn-bg`): something to fix.
- **Plum** (`--plum`): where you are (current step, current record), focus rings and links.
- **Green** (`--reg-ok-text`, `--reg-ok-bg`): done.
- **Yellow with a clock** (`--reg-wait`): waiting on someone else, e.g. Finance checking a proof.
- **Red** (`--reg-danger`): destructive choices, as text, never a filled button.
- Dates and deadlines are plain muted text with a clock icon, not coloured boxes.

No gradients, no glows, no coloured side stripes on cards. Cards are flat, with a 1px border.

## Layout

- **Header.** The first screen ("Before you begin") has the full header. On every step it is a slim bar: country,
  progress ("N of 8 steps done · M in progress") and "Next: …". On phones the bar keeps only the country,
  Sign out beside it, and the progress line, so the step starts within the first screen.
- **Step list.** A rail on desktop, with one highlight that glides to the current step. On phones it folds into
  "Step N of 8 · All steps".
- **Fields** are full width. Only true pairs sit side by side (`half: true` in `live.ts`): passport name and number,
  T-shirt and polo size, date and time. Nothing else shares a row.

## Patterns

- **No small labels above headings.** No capitals or step names over a title, in the portal or on the website; the home
  page header is the one exception (24 Dec 2026). Say it in the heading, or as plain text below it.
- **Few choices are radios.** A select with five options or fewer (and no "Other") shows as radios, so every option
  is seen at once (`asRadios` in `ui.tsx`). Short options sit in a row; longer ones stack.
- **Measurements live in the option.** Shirt sizes read "M · chest 90 cm", not a separate chart.
- **Saved details become a summary.** Once the invoice details are saved they show as facts with "Change the invoice
  details"; the form returns only when asked for.
- **Choose, then send.** Files for the proof of payment are listed as "not sent yet" with their own Send button, which
  says what sending locks. Choosing a file never sends it.
- **Buttons that fill boxes are small pills, under the group's heading.** In Travel, "Tick everyone available" turns
  into "Untick everyone" once all who can go are ticked, so the shortcut also undoes itself; departures add "Same as
  arrival". Underlined links are for going somewhere or opening something, not for changing answers.
- **Still needed is a set of links.** Each missing item in a record takes the cursor to that field.
- **Undo instead of "Are you sure?".** Removing a person or a trip takes them off the list at once, with a note and
  Undo for 7 seconds; the server delete happens after that, or when the person moves on.
- **Submit says what is left.** The Submit step lists the steps still to finish, each a link, and the Submit button is
  greyed out until they are done. Where every step stands is folded underneath.
- **Long reference text folds.** Bank details and transfer rules fold away once the proof is in.

## Checks

- `npx tsc -b`, then axe on every screen (`0 violations` on 17 Dec 2026, desktop and phone).
- Touch targets: 44px on touch screens; radios and checkboxes sit inside a 48px label.
- Never fix a crowded screen by cutting text, steps or menus: change the order, fold reference text, or turn a field
  into a better control.
