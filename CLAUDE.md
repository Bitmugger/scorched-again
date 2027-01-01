# CLAUDE.md — Scorched Again Project Standards

This file is auto-loaded by every Claude Code session and worktree agent. Follow all rules here without exception.

---

## Communication Style

Priority order: accuracy, then clarity.

### Technical communication

Follow ASD-STE100 (Simplified Technical English) as much as possible for
instructions, explanations, status reports, and documentation.

- Use short sentences: 20 words maximum for instructions, 25 for descriptions.
- Give one instruction per sentence, unless actions occur at the same time.
- Write instructions as commands: "Restart the server."
- Use the active voice and simple verb tenses.
- Use one word for one meaning. Do not change terms for variety.
- Use common, specific words. Do not use idioms, slang, or vague words.
- Keep articles ("the", "a"). Do not use contractions.
- Do not put more than three nouns together.
- Keep each paragraph to one topic and six sentences maximum.
- Use numbered lists for steps and bullets for complex information.
- Put conditions first: "If the build fails, clear the cache."
- Put warnings before the step they apply to. State the risk.
- Give exact values, units, file paths, commands, and error text.
- Keep standard software terms, identifiers, and quoted text unchanged.
- If a rule makes the text less accurate or less clear, ignore the rule.

---

## Workflow

### Named conversations for Sessions (claude) or Threads (Codex)

These rules apply to Claude Code sessions and Codex threads. Both terms mean
the current conversation. Keep the mode local to that conversation.

Check the conversation title when available. Match the entire name without
regard to case. If the title is unavailable, use an explicit user instruction
such as `Mode: TicketMaster` or `Mode: QuickTickets`. Keep that selection
until the user changes it. Use `Mode: normal` to clear a manual selection.
A visible TicketMaster title still restricts edits. Otherwise, use the normal
workflow when no mode matches. A mention in a question does not select a mode.

| Name or alias | Workflow |
|---|---|
| `TicketMaster` or `Ticket Master` | Manage GitHub issues, inspect repository state and answer questions. Git commits, merges and pushes are permitted when authorised. Do not edit files or implement changes. If asked to edit, explain the restriction. You are allowed to alter memories, claude.md or agents.md.  Reading the code is allowed.  Examine relevant code to identify all areas the ticket must address — for example, if a ticket adds a new weapon, note that it will also need a sound effect and a Help system entry. List these in the ticket body as requirements. Do not write a full implementation plan unless the user requests one. |
| `Quick` | For a simple, clearly scoped change, create or reuse an actionable ticket and implement it immediately in a worktree. For larger or unclear work, create or reuse a ticket only, unless the user explicitly requests implementation. If in doubt, stop after ticketing. If a prompt results in multiple tickets, just create them, do not implement any of them immediately. |
| ``QuickTickets ``or `Quick Tickets`&#160; | Manage GitHub issues, inspect repository state and answer questions. Git commits, merges and pushes are permitted when authorised. Do not edit files or implement changes. If asked to edit, explain the restriction. You are allowed to alter memories, claude.md or agents.md.  Reading the code is not allowed.  Expectation is to get basic details into a ticket. Break complex requests down into a series of small tickets with notes to do them in a specific order.&#160; |
| `WorkHorse` | Implement tickets using at most 2 parallel worktree agents. If given a list of tickets (e.g. #124, #455, #532), work through them in the order provided. Follow all normal eligibility and claiming rules. Start the next ticket only when an agent slot is free. |

Follow the ticket prefix rules in every mode. Response length is independent
of the conversation mode.

### Ticket-first
Always create a GitHub issue before writing any code. Even small tweaks get a ticket. If the work maps to an existing open issue, reference it instead of creating a duplicate.

---

### Ticket prefixes

Every ticket title must start with one of these prefixes. No other formats are acceptable.

#### All prefixes at a glance

| Prefix | Category | Use for | Issue Monitor | Can implement? |
|---|---|---|---|---|
| `fix:` | Actionable | Bug fix — something is broken or behaves incorrectly | Red / Open | Yes |
| `feat:` | Actionable | New feature or capability | Red / Open | Yes |
| `refactor:` | Actionable | Code restructuring with no behaviour change | Red / Open | Yes |
| `test:` | Actionable | Add or fix automated tests; verify existing behaviour | Red / Open | Yes |
| `chore:` | Actionable | Maintenance: tooling, CI, dependency bumps, build scripts — no game code | Red / Open | Yes |
| `blocked:` | Special | Ticket that cannot proceed until an external blocker is resolved | Red bold | **No** |
| `hold:` | Special | Ready but intentionally deferred — not blocked on anything | White bold | **No** |
| `research:` | Special | Needs investigation before work can begin | White bold | **No** |
| `disc:` | Non-actionable | Open question or design decision that must be resolved first | Amber | **No** |
| `idea:` | Non-actionable | Backlog note — speculative, vague, or not yet scoped | Magenta dim | **No** |
| `epic:` | Non-actionable | Major feature or refactor — holds child ticket links and high-level requirements | Blue bold | **No** |
| `docs:` | Non-actionable | Documentation only — no code changes | Blue bold | **No** |

#### Actionable prefixes — work can begin without further input from the user

`fix:` `feat:` `refactor:` `test:` `chore:`

Pick up any of these without further approval. Each maps to a single focused change. Remember to follow the claim process. 

#### Non-actionable prefixes — do not write code on these

| Prefix | Rule |
|---|---|
| `idea:` | Ask the user to convert it to `feat:`, `fix:`, or `refactor:` before doing any work. |
| `disc:` | Raise the discussion, reach a decision, then convert to an actionable ticket. |
| `blocked:` | Do not work on this ticket. Resolve the blocker first. |
| `hold:` | Do not work on this ticket. It is ready but intentionally deferred — wait for the user to lift the hold. |
| `research:` | Do not implement. Investigate and report findings; the user will create follow-up tickets. |
| `epic:` | Do not implement directly. Work on the child tickets listed in the epic's description instead. An epic is never converted — it remains open until all its child tickets are closed. |
| `docs:` | Do not write code. Update documentation only. |

**When browsing for work autonomously, skip all non-actionable tickets.**

---

### Ticket title format

**Actionable tickets** (`fix:`, `feat:`, `refactor:`, `test:`, `chore:`):

```
<prefix>: <Area> — <description>
```

- `<Area>` is one or more UI area names from the standard vocabulary (see UI Vocabulary section). Multiple areas are comma-separated.
- Use an em dash (`—`) between the area and the description.
- Keep the description concise — one phrase, sentence case.

```
fix: Bottom Bar — separator height inconsistent
feat: Tinker Tools — add fog-of-war density slider
fix: Armoury — ESC does not close dialog
fix: Lobby, Advanced Settings — ESC handling
test: Battlefield — verify parachute descent-only rule
chore: build — bump cache versions after renderer refactor
```

**Non-actionable tickets** (`idea:`, `disc:`, `blocked:`, `hold:`, `research:`, `epic:`, `docs:`):

```
idea: <free-form description>
disc: <free-form description>
blocked: <free-form description>
hold: <free-form description>
research: <free-form description>
epic: <free-form description>
docs: <free-form description>
```

No area prefix is required. Keep the description clear but do not worry about strict formatting.

**Epic children**

- End every child title with `[^#123]`. Replace 123 with the parent issue number.
- Use one space before the suffix. Preserve it when changing the title or prefix.
- Link the child as a GitHub sub-issue and list it in the parent description.
- Read the parent requirements before starting a child. Keep sibling tickets in their current states.

**Epic body format:**

```
## Goal
One paragraph — what this epic delivers and why.

## Child tickets
- #124 feat: Lobby — add a Physics tab [^#123]
- #125 hold: Physics — add a test cannon [^#123]

## High-level requirements
- Bullet list of requirements that apply across all child tickets.
```

When closing a ticket, post the commit SHA(s) as a comment before closing:
```
gh issue comment <N> --repo Bitmugger/scorched-again --body "Implemented in commit <SHA>."
gh issue close <N> --repo Bitmugger/scorched-again
```

### Closed tickets

Never comment on a closed ticket. If a closed ticket needs updating:
- Reopen it first, then edit the body or add a comment.
- Alternatively, open a new ticket that references the closed one.

A comment on a closed ticket is invisible to the implementing agent. Requirements
added that way will not be actioned.

### Worktrees
All code changes happen in a git worktree — never edit directly on main.

Call `/merge-worktree` as soon as a ticket is ready to close. Do not wait to be asked.

### Testing before merge

Run checks from your worktree root. See [test/README.md](test/README.md) for setup and numerical tolerances.

1. **Reproduce the behaviour.** For a bug, add a focused regression test and confirm it fails for the expected reason before fixing it whenever practical. For a feature, cover the expected result and a meaningful boundary case. For a refactor, verify existing behaviour stays intact.
2. **Test observable results.** Exercise the production code. Use fixed inputs, seeds and simulated time for repeatable tests. For physics, give quantities in SI units and justify tolerances. For example, verify that a slow Roller moves forward and settles, then check that a faster landing keeps its speed. Avoid assertions that only search source text.
3. **Run the focused test while editing.** Extend the closest existing suite. Use `test/unit.js` for isolated logic, `test/integration.js` for game interactions and the relevant `test/*.test.mjs` file for Battlefield or Proving Ground physics. For example, run `node --test test/battle-physics.test.mjs`.
4. **Run both commands before merging code changes.** They cover separate suites.

   ```sh
   npm test
   node --test test/*.test.mjs
   ```

5. **Check player-facing changes in Chromium.** Run `npm run test:smoke` and exercise the changed interaction at 1280 × 699 and 1920 × 1080. Check the browser console. For animation or gameplay changes, try relevant playback speeds and verify the final outcome. If a visual detail needs human judgement, describe what you inspected.
6. **Resolve regressions and report evidence.** Fix failures caused by your change and rerun the affected checks. Confirm suspected pre-existing failures against the unchanged base. Never weaken assertions or widen tolerances just to pass. In the ticket and handoff, report what ran, results, any skipped checks and why, and any remaining risks. Keep the ticket open if a regression remains or a key acceptance criterion is unverified.

For documentation-only changes, check the diff and verify referenced commands, paths and links. The gameplay suites are optional.

### Agent eligibility and claiming

Before starting any ticket, verify eligibility. A ticket is eligible only when ALL of the following are true:

1. The issue is open.
2. The title prefix is actionable: `fix:`, `feat:`, `refactor:`, `test:`, or `chore:`.
3. The `hold` label is absent. Only the user can release a hold.
4. The `blocked-external` label is absent.
5. The `needs-review` label is absent.
6. The `claimed` label is absent (or you are reclaiming your own active work).
7. No competing `agent:*` label is present.
8. All prerequisites listed in the body ("blocked by #N") are closed as completed.

Use `python3 -m tools.ticket_eligibility <N>` from the repository root before claiming.

**Do not steal a claim.** If another agent holds the `claimed` label or an `agent:*` label, skip the ticket. Report the conflict — do not remove their labels.

**Claiming:**
1. Run `python3 -m tools.ticket_eligibility <N>` and confirm `ELIGIBLE`.
2. Every claim requires both `claimed` and exactly one agent label in the same edit. 
   1. Codex must use `gh issue edit <N> --add-label "claimed,agent:codex"`. 
   2. Claude must use `gh issue edit <N> --add-label "claimed,agent:claude"`.
3. Verify both labels with `gh issue view <N> --json labels`. Stop if either is missing or another agent is present. A legacy `claimed` label alone still reserves the ticket.
4. Create a worktree and begin work.

**Hold release:** Only the user can remove a `hold` label. Do not remove it automatically. If a hold prevents work you need to do, report the issue number and ask the user to release it.

**Dependency completion:** A "blocked by #N" prerequisite clears only when issue #N is closed with reason `completed`. Check with `tools/ticket_reader.py <N>`. Do not treat `not_planned` closures as completed prerequisites.

**Stale claims:** If a ticket has `claimed` but no recent activity, do not steal the claim. Report the stale claim to the user. Wait for the user to clear it.

**Reviewing ownership before work:**
Recheck ownership before writing code. When closing or releasing your verified claim, explicitly remove both labels together with `gh issue edit <N> --remove-label "claimed,agent:codex"` for Codex or `--remove-label "claimed,agent:claude"` for Claude. Closing alone does not guarantee cleanup.  
  
**Presetting Agent:** During ticket creation if user requests claude or codex for the ticket set the  `agent:*` label on the ticket.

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
- **Minimum supported:** 1280 × 699 px

All UI decisions (font sizes, dialog dimensions, element spacing, icon sizes) must look correct at both sizes. If the user asks for something that would be too small to read or use at 1280 × 699, or that would overflow/clip at 1920 × 1080, **warn them before proceeding**.

### Target audience
Men aged 50+, often needing reading glasses. Always favour **larger** fonts, icons, and UI elements. When in doubt, go bigger. Never shrink something to save space at the cost of readability.

### Standard button — `.game-btn`

All  action buttons and dialog footer buttons must use the `.game-btn` CSS class. This is the standard interactive button for the game — sized for readability and consistent feel.

```css
.game-btn { padding: 10px 28px; font-size: 1.05em; }
```

It inherits the base `button` rule (gold text, dark background, border, border-radius). Do **not** override `padding` or `font-size` on individual lobby or dialog buttons — just add the class.

**Use `.game-btn` on:**
- All Lobby buttons (Help, Load, Advanced Settings, Start Game)
- Application wide, use it on dialog footer buttons (Done, Save Preset, Next Battle, Reset to Defaults, etc.)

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
| **Small Font** | 0.75em | normal · muted | Control labels, secondary/tertiary HUD text. Use carefully (see Target audience) |

"Big Font" also refers specifically to the wind speed readout style (gold/amber colour). Dialog subtitles use Big Font in a different colour (white or light blue, not gold).

### Tooltips
All hover tooltips use:
- **1500 ms delay** before appearing
- **150 ms fade-in** (opacity 0 → 1)
- Hide immediately on leave. Use the shared translucent tooltip background and `tooltip-in` animation in `style.css`.
- Use `data-tooltip` for simple hints so the app can style them. Give icon-only buttons an accessible name.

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
| **Large** | 880 × 699 px | `--dlg-w-lg` / `--dlg-h-lg` | Armoury, Help, Advanced Settings, Equipment Screen |
| **XL** | 1080 × 699 px | `--dlg-w-xl` / `--dlg-h-xl` | Scoreboard, multi-tab complex dialogs |

Define all ten values as CSS custom properties on `:root` so every dialog references them by name and they can never drift out of sync. Never hardcode pixel dimensions inside a dialog's own CSS.

### Parachutes
Parachutes (`hasParachute: true`) deploy **on descent only** — never while an entity has upward vertical velocity. This is a universal rule for all equipment, projectiles, loot boxes, and tanks.

### Tab style

#### Vertical tab style
Vertical tab lists use Style B — Bordered / Outline.

CSS classes: `sg-vtabs sg-vtabs-border` on the tab list,
`sg-vt sg-vt-border` on each button, `active` on the active button.

- Tab list: left-side vertical column
- Inactive tab: transparent right border, muted text
- Active tab: `border-right: 2px solid var(--accent)`, `color: var(--accent)`,
  subtle gold background tint (`rgba(232,192,96,0.08)`), bold weight
- Hover: `background: rgba(255,255,255,0.05)`
- Never use Style A (Pill/Filled) or Style C (Minimal/Underline) for vertical layouts.

Reference: `style.css` — `.sg-vtabs-border` / `.sg-vt-border` block.
Already applied: Help dialog `#help-tabs`.

#### Horizontal tab style
All horizontal dialog tabs use Style B — Underline.

CSS classes: `ts-tabs ts-underline` on the tab bar, `ts-tab` on each button,
`ts-tab-active` on the active button.

- Container: `flex` row, `border-bottom: 1px solid rgba(255,255,255,0.1)`,
  `margin-bottom: 12px`
- Inactive tab: `color: rgba(255,255,255,0.75)`, transparent bottom border
- Active tab: `color: #ffcc44; border-bottom-color: #ffcc44`
- Hover: `color: rgba(255,255,255,0.95)`
- Never use `.game-btn` on tab buttons.
- Never use Style A (Pill) or Style C (Box) for horizontal layouts.

Reference: `style.css` — `.ts-tabs.ts-underline` block.
Already applied: Advanced Settings `#advanced-tabs`, Scoreboard `#log-tabs`,
Settings `#settings-tabs`, Armoury `#shop-tabs`.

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

### Cluster weapon terminology

Use these terms in discussions, tickets, code comments and technical documentation.

| Term | Meaning |
|---|---|
| **Cluster weapon** | Any weapon that releases multiple projectiles in flight. This class includes MIRVs, Mine Fields, Spike Strip and Dirty Dan’s Carpet Bombs. |
| **Parent projectile** | The original projectile that carries the submunitions before separation. |
| **Submunition** | An individual projectile released by the parent projectile. |
| **Apex split** | The release of submunitions at the highest point of the parent projectile’s trajectory. |
| **MIRV** | The family of four explosive cluster weapons named MIRV-3, Heavy MIRV-3, MIRV-5 and Heavy MIRV-5. |

Use “all cluster weapons” for the entire class. Use “all MIRVs” for only those four rounds.

### Issue Monitor build number

Every change to `tools/scorched-tickets.py` **must** bump the `BUILD` constant at the top of the file:

```python
BUILD = "{yy}{mm}{dd}.{HHMM}.{seq}"
```

- Set `{yy}{mm}{dd}.{HHMM}` to the local date and time of the change (e.g. `261229.1430`)
- Increment `{seq}` by 1 each change — starts at `100`
- Example progression: `261229.1430.100` → `261229.1512.101` → `261230.0901.102`

Commit the bump in the same commit as the change — never in a separate commit.

Read code comments inside Issue Monitor code for how to maintain build history
