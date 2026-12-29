# CLAUDE.md — Scorched Again Project Standards

This file is auto-loaded by every Claude Code session and worktree agent. Follow all rules here without exception.

---

## Workflow

### Ticket-first
Always create a GitHub issue before writing any code. Even small tweaks get a ticket. If the work maps to an existing open issue, reference it instead of creating a duplicate.

**Ticket title format:** Include the UI area(s) being changed using standard vocabulary (see UI Vocabulary section). This makes tickets searchable by area. Examples:
- `fix: Bottom Bar — separator height inconsistent`
- `feat: Tinker Tools — add fog-of-war density slider`
- `fix: Armoury — ESC does not close dialog`
- `fix: Lobby, Advanced Settings — ESC handling`

**Idea tickets:** Use the prefix `Idea:` for feature ideas that are not yet ready for implementation. Format: `Idea: <description>` (no area prefix required).
- **Never make code changes on an `Idea:` ticket.** If asked to work on one, ask the user to first convert it to a `feat:`, `fix:`, or `refactor:` ticket.
- Idea tickets are open-ended notes — they may be vague, speculative, or incomplete. That is intentional.

**Discussion tickets:** Use the prefix `Disc:` for topics that require a decision or conversation before work can begin. Format: `Disc: <description>` (no area prefix required).
- **Never make code changes on a `Disc:` ticket.** Raise the discussion with the user first.
- Once the discussion is resolved, convert to a `feat:`, `fix:`, or `refactor:` ticket before implementing.

When closing a ticket, post the commit SHA(s) as a comment before closing:
```
gh issue comment <N> --repo Bitmugger/scorched-again --body "Implemented in commit <SHA>."
gh issue close <N> --repo Bitmugger/scorched-again
```

### Worktrees
All code changes happen in a git worktree — never edit directly on main. Use the `/merge-worktree` skill when finished.

### Cache busting
After any change to JS or CSS files, increment `?v=N` in `index.html`:
- The `style.css?v=N` link tag
- All entries in the `<script type="importmap">` block
- The `<script type="module" src="game.js?v=N">` tag

All three must stay in sync. Commit the version bump separately: `chore: bump cache versions for #<ticket>`.

### Push reminder
After committing, check `git log origin/main..HEAD --oneline`. If more than 20 commits ahead, remind the user to push to GitHub.

---

## Code Rules

### Use Edit, not Write
When modifying an existing file, always use the **Edit tool** (targeted replacement). Never use the **Write tool** (full file rewrite) on an existing file — it silently overwrites fixes that landed on main after your branch was created.

### No dual exports — silent SyntaxError killer
Never export a function both inline (`export function foo()`) AND in the bottom `export { }` block. This is a SyntaxError that crashes the entire ES module graph silently — `window.addEventListener('load', init)` never fires, the page appears blank/broken with no console error.

Rule: pick one export style per function and never use both.

After adding any new export, grep for `export function <name>` AND check whether it also appears in the bottom `export { }` block.

### Canadian English spelling
The codebase uses **Canadian/British English spelling** throughout — not US English. Use these spellings in all code, comments, UI strings, tickets, and documentation:

- `colour` not `color`
- `grey` not `gray`
- `Armoury` not `Armory`
- `centre` not `center`
- `defence` not `defense`
- `cancelled` not `canceled`
- `analyse` not `analyze`

When in doubt, use the Canadian/British form. No locale-switching infrastructure — one spelling, consistently applied.

### Metric units only
All values displayed to the user must be in metric units (m, km/h, m/s²). Never expose pixels, internal scaling factors, or engine units in the UI, HUD, help text, tooltips, or documentation.

---

## UI & Design Standards

### Target screen size
- **Design target:** 1920 × 1080 px
- **Minimum supported:** 1366 × 768 px

All UI decisions (font sizes, dialog dimensions, element spacing, icon sizes) must look correct at both sizes. If the user asks for something that would be too small to read or use at 1366 × 768, or that would overflow/clip at 1920 × 1080, **warn them before proceeding**.

### Target audience
Men aged 50+, often needing reading glasses. Always favour **larger** fonts, icons, and UI elements. When in doubt, go bigger. Never shrink something to save space at the cost of readability.

### Standard button — `.game-btn`

All lobby action buttons and dialog footer buttons must use the `.game-btn` CSS class. This is the standard interactive button for the game — sized for readability and consistent feel.

```css
.game-btn { padding: 10px 28px; font-size: 1.05em; }
```

It inherits the base `button` rule (gold text, dark background, border, border-radius). Do **not** override `padding` or `font-size` on individual lobby or dialog buttons — just add the class.

**Use `.game-btn` on:**
- All Lobby footer buttons (Help, Load, Advanced Settings, Start Game)
- All dialog footer buttons (Done, Save Preset, Next Battle, Reset to Defaults, etc.)

**Do NOT use `.game-btn` on:**
- HUD controls (fire button, angle/power controls, weapon selector)
- Tab buttons (use the tab-specific CSS class instead)
- Inline content buttons (Buy/Sell in Armoury rows, Activate in Equipment rows, small icon buttons like ↺ or …)
- Dev menu buttons

When adding any new button to a Lobby footer or dialog footer, the first question is always: does it have `.game-btn`? If not, add it.

### Font tiers
Four named tiers — always refer to these by name in code comments and tickets:

| Name | Size | Style | Usage |
|---|---|---|---|
| **Big Font** | 2em | bold · gold | Wind speed, Health, Angle, Power readouts; dialog battle-name and subtitle lines |
| **Medium Font** | 1.3em | normal | Weapon name button, in-game secondary labels |
| **Normal Font** | 1.0em | normal | Body text, dialog content, standard labels |
| **Small Font** | 0.75em | normal · muted | Control labels, secondary/tertiary HUD text |

"Big Font" also refers specifically to the wind speed readout style (gold/amber colour). Dialog subtitles use Big Font in a different colour (white or light blue, not gold).

### Tooltips
All hover tooltips use:
- **1500 ms delay** before appearing
- **150 ms fade-in** (opacity 0 → 1)
- **150 ms fade-out** on leave, no delay

CSS pattern:
```css
.el::after        { opacity: 0; transition: opacity 0.15s; }
.el:hover::after  { opacity: 1; transition: opacity 0.15s 1.5s; }
```

JS pattern: `setTimeout(() => showTip(), 1500)` — clear on mouseleave with no delay.

**Placement:** Tooltips appear **above and slightly to the right** of the triggering element. Standard offsets: `bottom: calc(100% + 6px)` (above), `left: 12px` (shifted right from the element's left edge). Never below, never centred directly above.

CSS pattern for `::after` tooltips:
```css
.el { position: relative; }
.el::after {
  content: attr(data-tip);
  position: absolute;
  bottom: calc(100% + 6px);
  left: 12px;
  white-space: nowrap;
  /* colour, padding, border-radius as per existing tooltip style */
}
```

For JS-driven tooltips, position the tooltip element using `getBoundingClientRect()` on the trigger, then set `top` to `rect.top - tipHeight - 6` and `left` to `rect.left + 12`.

### Dialog design
All dialogs (game and dev) follow this structure:

- **Modal**: dark semi-transparent full-screen backdrop, dialog centred on top
- **Layout**: header (title) | scrollable content | footer
- **ESC** always closes
- **Button placement**: Help on the **lower left**; Done / Apply / Close / Start on the **lower right**
- **Button alignment**: Buttons in a footer must be aligned to the **left** or **right** edge. Never use `justify-content: space-between`, `space-around`, `space-evenly`, or any other even-distribution layout unless explicitly requested. Left-aligned buttons flush left; right-aligned buttons flush right; mixed footers use a flex row with left group and right group, never distributed spacing.
- **Button label**: **"Done"** is the preferred label for the button that finishes and closes a dialog. Use action verbs only when the button does something distinct (e.g. "Save Preset", "Next Battle"). Never use "Close", "OK", "Choose", or "Apply & Close" — these all become "Done".
- Opening a dialog must **not** close the parent menu that triggered it
- Dialog size must **not** change when switching tabs, filtering, or expanding sections — use a fixed size with internal scrolling

**Simple dialogs** (confirmation prompts and single-action panels) are exempt from the header/content/footer structure — they may use a minimal layout. ESC and button placement rules still apply.

### Label + control layout

Every form control (dropdown, text input, checkbox, slider, number field) must have its label **immediately adjacent** to the control — never on the opposite side of a wide container:

- **Horizontal arrangement**: label on the left, control directly to its right, the pair left-aligned together as a unit. Do not stretch the label to fill available width with the control pushed to the far right.
- **Vertical arrangement**: label above the control, both sharing the same left edge.

Avoid full-width label/control pairs that use `justify-content: space-between` to push the control to the far right of the row. That layout makes controls hard to scan and breaks at different dialog sizes.

### Dialog scrolling rules

These are hard rules — no exceptions:

- **No whole-dialog scroll** — the dialog element itself must never scroll. Only the content area between header and footer may scroll.
- **No horizontal scrolling** — ever. Neither the dialog nor the content area. If content is too wide, fix the layout.
- **Avoid vertical content scrolling** — it is acceptable as a last resort, but strongly prefer choosing a larger standard dialog size so the content fits without scrolling. Never reach for `overflow-y: auto` as a first solution — first ask whether a taller size exists.

The correct CSS structure:
```css
.dialog {
  display: flex;
  flex-direction: column;
  width: var(--dlg-w-*);
  height: var(--dlg-h-*);
  overflow: hidden;          /* dialog itself never scrolls */
}
.dialog header  { flex-shrink: 0; }
.dialog .content { flex: 1; overflow-y: auto; overflow-x: hidden; }
.dialog footer  { flex-shrink: 0; }
```

### Dialog sizes
Every dialog is built to exactly one of five fixed sizes. Never deviate or size to content. If content overflows, choose the next larger standard size before resorting to scrolling.

| Size | Dimensions | CSS vars | Use for |
|---|---|---|---|
| **Small** | 420 × 280 px | `--dlg-w-sm` / `--dlg-h-sm` | Confirmation prompts, single-input dialogs |
| **Medium** | 580 × 480 px | `--dlg-w-md` / `--dlg-h-md` | Standard dialogs, simple forms, most settings panels |
| **Medium-Tall** | 800 × 620 px | `--dlg-w-mdt` / `--dlg-h-mdt` | Settings panels with more content, moderate lists |
| **Large** | 880 × 620 px | `--dlg-w-lg` / `--dlg-h-lg` | Wider content at medium height |
| **Large-Tall** | 880 × 760 px | `--dlg-w-lt` / `--dlg-h-lt` | Armoury, Help, Advanced Settings, Equipment Screen |
| **XL** | 1080 × 760 px | `--dlg-w-xl` / `--dlg-h-xl` | Scoreboard, multi-tab complex dialogs |

Define all ten values as CSS custom properties on `:root` so every dialog references them by name and they can never drift out of sync. Never hardcode pixel dimensions inside a dialog's own CSS.

### Parachutes
Parachutes (`hasParachute: true`) deploy **on descent only** — never while an entity has upward vertical velocity. This is a universal rule for all equipment, projectiles, loot boxes, and tanks.

---

## UI Vocabulary

Use these terms in all code comments, tickets, and communications:

| Term | Refers to |
|---|---|
| **Lobby** | Starting configuration screen |
| **Battle Screen** | Full screen during a battle |
| **Battlefield** | Main canvas — terrain, tanks, projectiles, effects |
| **Top Bar** | Top HUD stripe — battle name, roster, round counter |
| **Bottom Bar** | Bottom HUD stripe — angle, power, weapon selector, fire |
| **HUD** | Top Bar + Bottom Bar together |
| **Armoury** | Shop/purchase dialog — British spelling, always |
| **Equipment Screen** | In-battle equipment activation dialog |
| **Scoreboard** | Scores/stats dialog |
| **Help** | Help reference dialog |
| **Dev Mode** | The `?dev` URL flag that unlocks developer features |
| **Dev Menu** | Developer tools dialog (available in Dev Mode) |
| **Tinker Tools** | Dev-mode tab in Advanced Settings — terrain pad, apocalypse, random health, parachute sliders |
| **Tank Context Menu** | Dev-mode right-click / context menu on a tank during battle |
| **Demo** | Mini animated weapon/equipment preview in Armoury or Help |
| **Issue Monitor** | CLI tool at `tools/scorched-tickets.py` — live terminal view of GitHub issues; all changes go through tickets |

---

## Recurring Regression Watch

These fixes have been overwritten multiple times. Any agent touching these files must check these are still intact after rebase:

- **MIRV split** — primary trail must stop at apex, sub-warheads arc from split point. Mark with `// FIX #346`.
- **Plane spawn timer** — planes must not respawn faster than the configured interval. Related: #254, #273.

If you find either of these broken, do not silently fix it — reopen the relevant ticket and note the regression before fixing.
