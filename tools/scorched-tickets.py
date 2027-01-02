#!/usr/bin/env python3
"""
scorched-tickets — live terminal issue monitor for Bitmugger/scorched-again
===========================================================================

Shows GitHub issues (open + closed) and auto-refreshes every 30 seconds.
Automatically sizes the fetch count to fill the terminal window.

LAUNCH
------
  python3 tools/scorched-tickets.py          # auto-size to terminal height
  python3 tools/scorched-tickets.py 40       # override: always fetch 40 rows
  python3 /path/to/scorched-again/tools/scorched-tickets.py   # from anywhere

CONTROLS
--------
  TAB       cycle view mode (also forces immediate refresh):
              Open & Ready  — open issues, excluding idea:, disc:, hold:, research:, epic: tickets
              Open          — all open issues including Ideas
              All           — everything including closed issues
  SPACE     force immediate refresh
  F         enter filter mode — type to filter by title (case-insensitive)
              matching characters highlighted in cyan
              BACKSPACE to delete  |  ENTER to exit (keep filter)  |  ESC to clear and exit
  H         open Help dialog on Controls tab  (auto-refresh paused while open)
              ← → or 1 2  switch tabs  |  ESC or H to close
  Q / X     quit

DISPLAY
-------
  Red       Open    = open issue, not claimed
  Magenta   Claimed = open issue being actively worked on (has "claimed" label)
  Magenta   Idea    = open issue whose title starts with "idea:" (sorted to bottom,
            dimmer than Claimed to distinguish)
  Green     Done    = closed issue
  Cyan      Filter  = characters in a title that match the current filter
  Status bar shows seconds since last fetch and countdown to next auto-refresh.
  When a filter is active, the match count is shown in the status bar.
  A permanent footer shows notices, including when a restart is needed to apply an update.

REQUIREMENTS
------------
  - Python 3.6+  (standard library only — no pip installs needed)
  - gh CLI authenticated: https://cli.github.com  (run `gh auth login` once)

REPO
----
  Hardcoded in REPO constant below. Change it to monitor a different repository.
"""

import argparse
import curses
import json
import os
import re
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone

_DEFAULT_REPO    = "Bitmugger/scorched-again"
_DEFAULT_REFRESH = 30
_DEFAULT_LIMIT   = 100

# ── Build number ──────────────────────────────────────────────────────────────
# Format: {yy}{mm}{dd}.{HHMM}.{seq}
#
#   {yy}{mm}{dd}  — date the change was made (local time), e.g. 261229
#   {HHMM}        — 24-hour time the change was made, e.g. 1430
#   {seq}         — integer starting at 100, incremented by 1 on every
#                   subsequent change to this file regardless of how small
#
# Examples:
#   First build ever:  "261229.1430.100"
#   Next change:       "261229.1512.101"
#   Change next day:   "261230.0901.102"
#
# Rule: bump BUILD on *every* commit that touches this file — even a one-line
# tweak.  The seq keeps builds strictly ordered even when two changes land on
# the same day at the same minute.
#
# Template line to copy when bumping:
#   BUILD = "{yy}{mm}{dd}.{HHMM}.{seq}"   # bump on every change to this file
BUILD = "270101.2300.176"   # bump on every change to this file

# ── Build history ─────────────────────────────────────────────────────────────
# HOW TO ADD AN ENTRY — do this every time you change this file:
#   1. Bump BUILD above to the new build string.
#   2. Prepend one tuple here (newest first):
#        ("YYMMDD.HHMM.SEQ", "YYYY-MM-DD HH:MM", "one line — what changed"),
#   3. The build string must match BUILD exactly.
#   4. Commit both changes together — never separately.
#
# Fields:
#   build       — matches BUILD constant for this commit, e.g. "261229.1822.102"
#   datetime    — "YYYY-MM-DD HH:MM" (local time, same as the build number)
#   description — one short sentence describing the change
#
# The Help › Builds tab reads this list live from disk on each Help open,
# so changes appear without restarting the tool.
BUILD_HISTORY = [
    # ↓ PREPEND NEW ENTRIES HERE — newest first ↓
    ("270101.2300.176", "2027-01-01 23:00", "Issue Monitor: [Closed] tab added after [Open] (#909)"),
    ("270101.2200.175", "2027-01-01 22:00", "Issue Monitor: fix Epic Closer no-target feedback (#901)"),
    ("270101.2100.174", "2027-01-01 21:00", "Issue Monitor: Epic Closer lists unclosed children in status bar (#900)"),
    ("270101.2000.173", "2027-01-01 20:00", "Issue Monitor: [E] Epic Closer — close epics whose children are all done or docs: (#898)"),
    ("270101.1900.172", "2027-01-01 19:00", "Issue Monitor: F picker ENTER triggers immediate fetch/refresh via trigger.set() (#864)"),
    ("270101.1800.171", "2027-01-01 18:00", "Issue Monitor: F picker ENTER with selections now switches to Custom view (#859)"),
    ("270101.1700.170", "2027-01-01 17:00", "Custom filter with Status=Done now fetches closed issues from GitHub (#860)"),
    ("270101.1600.169", "2027-01-01 16:00", "Preferences: restrict numeric fields (limit, refresh) to digit input only (#851)"),
    ("270101.1500.168", "2027-01-01 15:00", "Preferences: slider bar always uses C_LABEL — only label row highlights on ↑↓ selection (#852)"),
    ("270101.1400.167", "2027-01-01 14:00", "Preferences: remove ▲▼ buttons, fix slider to pointer style (one filled segment at value), widen to 11 segments, replace ◄► with ◀▶ (#850)"),
    ("270101.1300.166", "2027-01-01 13:00", "Issue Monitor: C no-selection on Ready & In Progress copies only unclaimed tickets; exclude in-progress from clipboard (#849)"),
    ("270101.1200.165", "2027-01-01 12:00", "Preferences: slider end arrows ◀/▶, Issues to Fetch range 10–500, arrow-key step 10 for limit and 5 for refresh (#845)"),
    ("270101.1030.164", "2027-01-01 10:30", "Promote [Epics] to built-in TAB_EPICS tab (TAB=5); remove from PICKER_PRESETS (#822)"),
    ("270101.1020.163", "2027-01-01 10:20", "Filter dialog: styled border title 'Filter' in black-on-blue, matching Help/Preferences style (#824)"),
    ("270101.1010.162", "2027-01-01 10:10", "Remove redundant '| Help' suffix from Help dialog title bar (#823)"),
    ("270101.1000.161", "2027-01-01 10:00", "Fix NameError: ARROW_COL not defined in draw_config — use arrow_col + 2 for slider column (#825)"),
    ("261231.1600.160", "2026-12-31 16:00", "F picker: add [Epics] preset filter (Type=epic, Status=Open|Claimed) (#817)"),
    ("261231.1500.159", "2026-12-31 15:00", "Reorder columns: Id | Type | Status | Title | Agent | Age — Title fills middle, Age right-justified (#798)"),
    ("270101.0300.157", "2027-01-01 03:00", "Preferences: inline \u25b0\u25b1 slider and \u2190 \u2192 adjust for numeric fields (#803)"),
    ("270101.0200.156", "2027-01-01 02:00", "Move Agent column between Age and Title; pause fetching while Help is open (#797, #798)"),
    ("270101.0100.155", "2027-01-01 01:00", "Help: remove X quit key, Badges/Columns sections; group Controls tab; scrollable overlay with scrollbar (#793, #794, #795, #796)"),
    ("270101.0000.154", "2027-01-01 00:00", "Show time since last update beside agent label in Agent column (#788)"),
    ("261231.2359.153", "2026-12-31 23:59", "Rename Config to Preferences; change hotkey from G to P (#787)"),
    ("261231.2345.152", "2026-12-31 23:45", "Config dialog: fix label truncation, refresh default/range, limit persistence; add ▲▼ adjust; remove legacy [limit] positional arg (#785, #786)"),
    ("261231.2330.151", "2026-12-31 23:30", "Rename default filter to 'Ready & In Progress', include Claimed; trim Help search section (#783, #784)"),
    ("261231.2300.150", "2026-12-31 23:00", "Config dialog (G key): --repo, --limit, --refresh-rate CLI args; Parameters help tab (#773, #774, #775, #776)"),
    ("261231.1800.143", "2026-12-31 18:00", "Builds tab: green highlight for newer builds, ● marker on current build (#754)"),
    ("261231.1700.142", "2026-12-31 17:00", "Bulk actions: T change type, O open, C close on selected tickets (#753)"),
    ("261231.1600.141", "2026-12-31 16:00", "Remove G prefix filter; each tab shows its implicit filter description in the status bar (#752)"),
    ("261231.1500.140", "2026-12-31 15:00", "Pagination: PgDn/PgUp/>/< page keys, page indicator in footer, cursor resets on page (#741)"),
    ("261231.1400.139", "2026-12-31 14:00", "Cursor navigation, multi-select, R refresh, ● selection marker (#742)"),
    ("261231.1300.138", "2026-12-31 13:00", "F picker dialog with Type/Status checkboxes; Custom TAB view (#746)"),
    ("261231.1200.137", "2026-12-31 12:00", "G key cycles prefix group filter: none → actionable → non-actionable → none (#743)"),
    ("261231.1100.136", "2026-12-31 11:00", "Rename F→S quick search; show AND/OR example hint in deep search prompt (#745)"),
    ("261231.1000.135", "2026-12-31 10:00", "Header bar redesign: compact title bar with right-justified build, simplified idle status bar (#744)"),
    ("261231.0903.134", "2026-12-31 09:03", "Show full agent names and Claimed for unidentified claims (#740)"),
    ("261231.0900.133", "2026-12-31 09:00", "Remove Epic column; show epic parent as [#N] badge in title area; TITLE_COL moved from 42 to 35 (#739)"),
    ("261231.0800.132", "2026-12-31 08:00", "Split Status into Type + Status columns; add Agent and Epic columns; strip prefix and [epic:N] from displayed title (#738)"),
    ("261231.0300.131", "2026-12-31 03:00", "Show readiness and epic progress: Ready/Waiting/Active views, restriction indicators, agent labels (#726)"),
    ("261231.0900.130", "2026-12-31 09:00", "Auto-normalise ticket prefix casing; prepend hold: to prefix-less open unclaimed tickets (#683)"),
    ("261231.0830.129", "2026-12-31 08:30", "Always fetch MAX_ISSUES (100) regardless of terminal height — fixes old tickets missing from list (#708)"),
    ("261230.2000.128", "2026-12-30 20:00", "Reorder status sort: Open, Claimed, Blocked, Research, Discuss, Epic, Hold, Docs, Idea, Done (#704)"),
    ("270101.1430.158", "2027-01-01 14:30", "Help dialog: title in box border (black-on-blue), tabs inside box, gold section headings; Preferences: title in border, arrows beside value; Builds tab scrollable (#800, #801)"),
    ("261230.1945.127", "2026-12-30 19:45", "Status & Prefixes help tab — wrap Open prefixes to two lines, narrow Prefix column"),
    ("261230.1930.126", "2026-12-30 19:30", "Status & Prefixes help tab — merge into single table with Prefix column per status row"),
    ("261230.1800.125", "2026-12-30 18:00", "Add docs: prefix — non-actionable, blue bold, bottom group, excluded from Open & Ready (#684)"),
    ("261230.1700.124", "2026-12-30 17:00", "Add research: prefix; normalise non-actionable prefixes to lowercase (#682)"),
    ("261230.1600.123", "2026-12-30 16:00", "Add Hold: prefix; Status & Prefixes help tab (#681)"),
    ("261230.1500.122", "2026-12-30 15:00", "Add Epic: prefix — non-actionable, blue bold, sorted to bottom, excluded from Open & Ready (#680)"),
    ("261230.1400.121", "2026-12-30 14:00", "Widen countdown bar to 30 segments — one block per second (#658)"),
    ("261230.1300.120", "2026-12-30 13:00", "Footer: auto-clear messages after 10s; message > Fetching > countdown priority; rename to 'Refresh in:' (#656)"),
    ("261230.1200.119", "2026-12-30 12:00", "New-version notice: hard right-justified, green, independent of Fetching/countdown (#652)"),
    ("261231.0800.118", "2026-12-31 08:00", "Countdown progress bar in footer while waiting between fetches (#651)"),
    ("261230.2300.117", "2026-12-30 23:00", "Exclude Disc: tickets from Open & Ready view, same as Idea: tickets (#650)"),
    ("261230.1500.116", "2026-12-30 15:00", "Fetching to footer; C copy in hint bar; Id column header left-justified; ticket numbers left-justified (#647)"),
    ("261230.1430.115", "2026-12-30 14:30", "Distinct status labels and colours for Disc: (Discuss/amber), Blocked: (red bold), Idea: (magenta dim); case-insensitive prefix matching (#645)"),
    ("261230.1400.114", "2026-12-30 14:00", "C key copies visible ticket list to clipboard as CSV; fix Help overlay flash (#643, #644)"),
    ("261230.1230.113", "2026-12-30 12:30", "Seed body cache from list fetch on every refresh — eliminates deep search re-fetch (#639)"),
    ("261230.1200.112", "2026-12-30 12:00", "Fix new-version detection false positive; live-scrape BUILD_HISTORY from disk on Help open; improve BUILD_HISTORY comment (#641)"),
    ("261230.0900.111", "2026-12-30 09:00", "Simplify TAB label in status bar and Controls help text (uncommitted local edit, retroactively recorded)"),
    ("261229.2300.110", "2026-12-29 23:00", "Anchor BUILD regex to line start (re.MULTILINE) so new-version banner shows real build number, not template string (#573)"),
    ("261229.2230.109", "2026-12-29 22:30", "Remove C/B tab shortcuts from Help dialog — arrow keys and 1/2 still switch tabs (#572)"),
    ("261229.2201.108", "2026-12-29 22:01", "draw_help: erase full screen before drawing to prevent main view bleed-through (#571)"),
    ("261229.2200.107", "2026-12-29 22:00", "Deep search (/) with boolean query across title and body, parallel body fetch, body cache, deep_pause Event"),
    ("261229.2130.106", "2026-12-29 21:30", "Help dialog box border, ESC closes, tab renames (C/Controls, B/Builds), pause refresh while Help open"),
    ("261229.2015.105", "2026-12-29 20:15", "H-Help dialog (Controls + History tabs), BUILD_HISTORY array, new-version detection"),
    ("261229.1904.104", "2026-12-29 19:04", "Align issue-number column header"),
    ("261229.1902.103", "2026-12-29 19:02", "Add persistent notice footer"),
    ("261229.1822.102", "2026-12-29 18:22", "ESC clears active filter in normal mode"),
    ("261229.1818.101", "2026-12-29 18:18", "Remove timestamp/countdown from status bar"),
    ("261229.1815.100", "2026-12-29 18:15", "BUILD constant with format/increment comment in title bar"),
]
HEADER_ROWS      = 4    # title + status + divider + column-header
FOOTER_ROWS      = 2    # divider + message area
MIN_ISSUES       = 10
MAX_ISSUES       = 500
KNOWN_PREFIXES   = ["fix", "feat", "refactor", "test", "chore",
                    "blocked", "hold", "research", "disc", "idea", "epic", "docs"]

# Prefix groups for G-key filter (#743)
ACTIONABLE_PREFIXES     = {"fix", "feat", "refactor", "test", "chore"}
NON_ACTIONABLE_PREFIXES = {"blocked", "hold", "research", "disc", "idea", "epic", "docs"}

# Tab modes (cycled with TAB key) (#726: added Waiting and Active views; #746: added Custom; #822: added Epics; #909: added Closed)
TAB_READY   = 0   # Ready & In Progress — actionable prefix, open or claimed
TAB_WAITING = 1   # Waiting      — open but restricted (hold, blocked-external, needs-review, etc.)
TAB_ACTIVE  = 2   # Active       — open and claimed (in progress)
TAB_OPEN    = 3   # Open         — all open issues including non-actionable
TAB_CLOSED  = 4   # Closed       — closed (done) issues only (#909)
TAB_ALL     = 5   # All          — open + closed
TAB_EPICS   = 6   # Epics        — open epic: tickets (#822)
TAB_CUSTOM  = 7   # Custom       — defined by F picker (only in cycle when picker has selections)

TAB_LABELS = {
    TAB_READY:   "Ready & In Progress",
    TAB_WAITING: "Waiting",
    TAB_ACTIVE:  "In Progress",
    TAB_OPEN:    "Open",
    TAB_CLOSED:  "Closed",
    TAB_ALL:     "All",
    TAB_EPICS:   "Epics",
    TAB_CUSTOM:  "Custom",
}
TAB_COUNT_BASE   = 7   # without Custom (includes Epics)
TAB_COUNT_CUSTOM = 8   # with Custom
TAB_COUNT = TAB_COUNT_BASE   # updated at runtime when picker has selections

# Filter description shown beside each tab label in the status bar (#752)
TAB_FILTER_DESC = {
    TAB_READY:   "Type=fix|feat|refactor|test|chore · Status=Open|Claimed",
    TAB_WAITING: "Type=blocked|disc|docs|epic|hold|idea|research · Status=Open",
    TAB_ACTIVE:  "Status=Claimed",
    TAB_OPEN:    "Status=Open|Claimed",
    TAB_CLOSED:  "Status=Done",
    TAB_ALL:     "",   # no restriction
    TAB_EPICS:   "Type=epic · Status=Open|Claimed",
}

# User-defined picker presets (#817): (label, frozenset of types, frozenset of statuses)
# Note: [Epics] was promoted to a built-in tab (TAB_EPICS) in #822.
PICKER_PRESETS = [
]

# ── Deep search body cache ────────────────────────────────────────────────────
# Populated on demand; never cleared during session.
_body_cache: dict = {}   # issue_number (int) → body text (str)


# ── Command-line arguments ────────────────────────────────────────────────────
_parser = argparse.ArgumentParser(
    prog="scorched-tickets",
    description="Live terminal issue monitor for GitHub repositories.",
    add_help=True,
)
_parser.add_argument(
    "--limit", type=int, dest="limit_opt", metavar="N",
    help=f"Issues to fetch, 10–{MAX_ISSUES} (default: {_DEFAULT_LIMIT})",
)
_parser.add_argument(
    "--repo", type=str, default=_DEFAULT_REPO, metavar="OWNER/REPO",
    help="GitHub repository to monitor (default: %(default)s)",
)
_parser.add_argument(
    "--refresh-rate", type=int, default=_DEFAULT_REFRESH, dest="refresh_rate",
    metavar="SECONDS",
    help=f"Auto-refresh interval in seconds, 10–300 (default: %(default)s)",
)
_args = _parser.parse_args()

_cli_limit = _args.limit_opt
if _cli_limit is not None:
    _cli_limit = max(MIN_ISSUES, min(MAX_ISSUES, _cli_limit))

# Mutable session config — updated by config dialog at runtime
_config = {
    "repo":    _args.repo,
    "refresh": max(10, min(300, _args.refresh_rate)),
    "limit":   _cli_limit,   # None = auto-size to terminal height
}


def desired_count():
    """Return how many issues to fetch: config override, or terminal rows minus chrome.
    Uses os.get_terminal_size() — thread-safe, no curses dependency."""
    if _config["limit"] is not None:
        return _config["limit"]
    try:
        height = os.get_terminal_size().lines
    except OSError:
        height = 24  # safe fallback if terminal size is unavailable
    return max(MIN_ISSUES, min(MAX_ISSUES, height - HEADER_ROWS - FOOTER_ROWS))


def _title_prefix(issue):
    """Return the lowercased title of the issue for prefix matching."""
    return issue.get("title", "").lower()

def is_idea(issue):
    """Return True if this issue is an idea: ticket (case-insensitive)."""
    return _title_prefix(issue).startswith("idea:")

def is_disc(issue):
    """Return True if this issue is a disc: (discussion) ticket (case-insensitive)."""
    return _title_prefix(issue).startswith("disc:")

def is_blocked(issue):
    """Return True if this issue is a blocked: ticket (case-insensitive)."""
    return _title_prefix(issue).startswith("blocked:")

def is_epic(issue):
    """Return True if this issue is an Epic: ticket (case-insensitive)."""
    return _title_prefix(issue).startswith("epic:")

def is_hold(issue):
    """Return True if this issue is a hold: ticket (case-insensitive)."""
    return _title_prefix(issue).startswith("hold:")

def is_research(issue):
    """Return True if this issue is a research: ticket (case-insensitive)."""
    return _title_prefix(issue).startswith("research:")

def is_docs(issue):
    """Return True if this issue is a docs: ticket (case-insensitive)."""
    return _title_prefix(issue).startswith("docs:")

def is_claimed(issue):
    """Return True if this issue has the 'claimed' label."""
    return "claimed" in [l["name"] for l in issue.get("labels", [])]

def has_hold_label(issue):
    """Return True if this issue has the 'hold' restriction label (#726)."""
    return "hold" in [l["name"] for l in issue.get("labels", [])]

def has_blocked_external_label(issue):
    """Return True if this issue has the 'blocked-external' restriction label (#726)."""
    return "blocked-external" in [l["name"] for l in issue.get("labels", [])]

def has_needs_review_label(issue):
    """Return True if this issue has the 'needs-review' label (#726)."""
    return "needs-review" in [l["name"] for l in issue.get("labels", [])]

def agent_display(issue):
    """Keep legacy claims visible even when the agent is unknown."""
    for label in issue.get("labels", []):
        prefix, _, agent = label.get("name", "").partition(":")
        if prefix == "agent" and agent:
            return agent.capitalize()
    return "Claimed" if is_claimed(issue) else ""

def epic_parent_number(issue):
    """Return the [epic:N] parent number from title, or None (#726)."""
    m = re.search(r'\[epic:(\d+)\]', issue.get("title", ""), re.IGNORECASE)
    return int(m.group(1)) if m else None

def issue_type(issue):
    """Return the prefix type of an issue (lowercase), or '' if none (#738)."""
    t = _title_prefix(issue)
    for p in KNOWN_PREFIXES:
        if t.startswith(p + ":"):
            return p
    return ""

def display_title(issue):
    """Return title with prefix and [epic:N] suffix stripped for display (#738).

    The Type and Epic columns already show this information, so repeating
    them in the Title column adds noise.  Does not modify the GitHub title.
    """
    t = issue.get("title", "")
    # Strip known prefix (case-insensitive match, preserve rest of title)
    for p in KNOWN_PREFIXES:
        prefix_colon = p + ":"
        if t.lower().startswith(prefix_colon):
            t = t[len(prefix_colon):].lstrip()
            break
    # Strip trailing [epic:N] suffix (case-insensitive)
    t = re.sub(r'\s*\[epic:\d+\]\s*$', '', t, flags=re.IGNORECASE)
    return t

def is_eligible_ready(issue):
    """
    Return True if this issue passes all ready-to-work checks (#726).
    Uses both legacy prefix convention and native restriction labels.
    An issue is eligible when:
      - state is open
      - prefix is actionable (fix/feat/refactor/test/chore)
      - no hold label
      - no blocked-external label
      - no needs-review label
      - not claimed
    (Prerequisite check requires separate API calls; excluded from live display.)
    """
    if issue.get("state") != "open":
        return False
    # Exclude non-actionable prefix types
    if any([is_idea(issue), is_disc(issue), is_hold(issue), is_research(issue),
            is_epic(issue), is_docs(issue), is_blocked(issue)]):
        return False
    # Exclude native restriction labels
    if has_hold_label(issue) or has_blocked_external_label(issue) or has_needs_review_label(issue):
        return False
    # Exclude claimed issues
    if is_claimed(issue):
        return False
    return True


# ── GitHub fetch (runs in background thread) ─────────────────────────────────

def fetch_issues(count, include_closed=False):
    """Return (list_of_issues, error_string). Uses gh CLI for auth."""
    state_param = "all" if include_closed else "open"
    try:
        result = subprocess.run(
            [
                "gh", "api",
                f"repos/{_config['repo']}/issues"
                f"?state={state_param}&per_page={count}&sort=created&direction=desc",
            ],
            capture_output=True, text=True, timeout=15,
        )
        if result.returncode != 0:
            return [], result.stderr.strip() or "gh api call failed"
        return json.loads(result.stdout), None
    except FileNotFoundError:
        return [], "gh CLI not found — install from https://cli.github.com"
    except Exception as exc:
        return [], str(exc)


def strip_claimed_from_closed(issues, already_cleaned):
    """
    Remove the 'claimed' label from any closed issue that still carries it.

    Race-condition notes:
    - Only touches state==closed issues — never strips an open/in-progress one.
    - gh issue edit --remove-label is idempotent; two concurrent tool instances
      both attempting the same strip is harmless.
    - already_cleaned (a set) prevents re-attempting the same issue every cycle.

    Returns a list of issue numbers that were cleaned this call.
    """
    cleaned = []
    for issue in issues:
        num    = issue.get("number")
        state  = issue.get("state")
        labels = [l["name"] for l in issue.get("labels", [])]
        if state == "closed" and "claimed" in labels and num not in already_cleaned:
            try:
                subprocess.run(
                    ["gh", "issue", "edit", str(num),
                     "--repo", _config["repo"], "--remove-label", "claimed"],
                    capture_output=True, timeout=10,
                )
                already_cleaned.add(num)
                cleaned.append(num)
            except Exception:
                pass   # silent — cleanup is best-effort
    return cleaned


def normalise_titles(issues, already_normalised):
    """
    Silently fix ticket titles on every fetch cycle:
    1. Wrong-case prefix — rename to canonical lowercase form (e.g. 'Fix:' → 'fix:').
    2. Missing prefix    — prepend 'hold: ' to open, unclaimed tickets with no known prefix.

    Idempotent and best-effort. already_normalised (a set) prevents re-attempting
    the same issue number every cycle.
    """
    for issue in issues:
        num    = issue.get("number")
        title  = issue.get("title", "")
        state  = issue.get("state", "")
        labels = [l["name"] for l in issue.get("labels", [])]

        if num is None or num in already_normalised:
            continue

        new_title = None

        # Check for a known prefix in wrong case
        for p in KNOWN_PREFIXES:
            prefix_colon = p + ":"
            if title.lower().startswith(prefix_colon) and not title.startswith(prefix_colon):
                # Title starts with the prefix but in wrong case — fix it
                new_title = prefix_colon + title[len(prefix_colon):]
                break

        # If no known prefix at all, prepend hold: to open unclaimed tickets
        if new_title is None:
            has_prefix = any(title.lower().startswith(p + ":") for p in KNOWN_PREFIXES)
            if not has_prefix and state == "open" and "claimed" not in labels:
                new_title = "hold: " + title

        if new_title:
            try:
                subprocess.run(
                    ["gh", "issue", "edit", str(num),
                     "--repo", _config["repo"], "--title", new_title],
                    capture_output=True, timeout=10,
                )
                issue["title"] = new_title   # update in-memory so display is correct immediately
                already_normalised.add(num)
            except Exception:
                pass   # silent — normalisation is best-effort


def format_age(iso_str):
    """Return a compact age string from an ISO 8601 timestamp, e.g. '2h', '4d', '3w', '2mo', '1y'."""
    try:
        dt  = datetime.fromisoformat(iso_str.replace("Z", "+00:00"))
        sec = int((datetime.now(timezone.utc) - dt).total_seconds())
    except Exception:
        return "?"
    if sec < 3600:
        return f"{sec // 60}m"
    if sec < 86400:
        return f"{sec // 3600}h"
    if sec < 7 * 86400:
        return f"{sec // 86400}d"
    if sec < 30 * 86400:
        return f"{sec // (7 * 86400)}w"
    if sec < 365 * 86400:
        return f"{sec // (30 * 86400)}mo"
    return f"{sec // (365 * 86400)}y"


def fmt_age(iso_str):
    """Return a parenthesised elapsed-time suffix for the agent column (#788).

    Returns '(15s)', '(12m)', or '(2h)' depending on elapsed time.
    Returns '' if iso_str is None or unparseable.
    """
    if not iso_str:
        return ""
    try:
        dt  = datetime.fromisoformat(iso_str.replace("Z", "+00:00"))
        sec = int((datetime.now(timezone.utc) - dt).total_seconds())
    except Exception:
        return ""
    if sec < 60:
        return f"({sec}s)"
    if sec < 3600:
        return f"({sec // 60}m)"
    return f"({sec // 3600}h)"


def apply_filter(issues, filter_text):
    """Return issues whose title contains filter_text (case-insensitive).
    Returns all issues when filter_text is empty."""
    if not filter_text:
        return issues
    fl = filter_text.lower()
    return [i for i in issues if fl in i.get("title", "").lower()]


def sort_issues(issues):
    """Sort issues into groups, preserving original order within each group.

    Order: Open → Claimed → Blocked → Research → Discuss → Epic → Hold → Docs → Idea → Done
    Closed tickets always land in Done regardless of prefix.
    """
    def is_special(i):
        return is_blocked(i) or is_hold(i) or is_research(i) or is_disc(i) or is_epic(i) or is_docs(i) or is_idea(i)

    done     = [i for i in issues if i.get("state") == "closed"]
    claimed  = [i for i in issues if i.get("state") != "closed" and not is_special(i) and is_claimed(i)]
    open_    = [i for i in issues if i.get("state") != "closed" and not is_special(i) and not is_claimed(i)]
    blocked  = [i for i in issues if i.get("state") != "closed" and is_blocked(i)]
    research = [i for i in issues if i.get("state") != "closed" and is_research(i)]
    discuss  = [i for i in issues if i.get("state") != "closed" and is_disc(i)]
    epic     = [i for i in issues if i.get("state") != "closed" and is_epic(i)]
    hold     = [i for i in issues if i.get("state") != "closed" and is_hold(i)]
    docs     = [i for i in issues if i.get("state") != "closed" and is_docs(i)]
    idea     = [i for i in issues if i.get("state") != "closed" and is_idea(i)]
    return open_ + claimed + blocked + research + discuss + epic + hold + docs + idea + done


# ── Deep search parser ────────────────────────────────────────────────────────

def parse_deep_query(q):
    """Parse a boolean query string into (required_words, any_of_groups).

    Supports:
      word              — word must appear
      word1 word2       — both must appear (implicit AND)
      word1 AND word2   — explicit AND
      word1 OR word2    — either must appear
      word AND (a OR b) — word plus at least one of a/b

    Returns:
      required  — list of words that must all appear
      any_of    — list of OR-groups; at least one word per group must appear
    """
    q = q.lower()
    or_groups = re.findall(r'\(([^)]+)\)', q)
    q = re.sub(r'\([^)]+\)', '', q)
    required = [t.strip() for t in re.split(r'\band\b|\s+', q) if t.strip()]
    any_of = []
    for grp in or_groups:
        any_of.append([t.strip() for t in re.split(r'\bor\b', grp) if t.strip()])
    return required, any_of


def matches_deep(text, required, any_of):
    """Return True if text satisfies the parsed query (case-insensitive)."""
    t = text.lower()
    if not all(w in t for w in required):
        return False
    for group in any_of:
        if not any(w in t for w in group):
            return False
    return True


def fetch_body(number):
    """Fetch the body text for a single issue. Returns empty string on error."""
    try:
        result = subprocess.run(
            ["gh", "api", f"repos/{_config['repo']}/issues/{number}"],
            capture_output=True, text=True, timeout=15,
        )
        if result.returncode != 0:
            return ""
        data = json.loads(result.stdout)
        return data.get("body") or ""
    except Exception:
        return ""


# ── Curses UI ─────────────────────────────────────────────────────────────────

def draw_title_highlighted(stdscr, row, col, title, pattern, max_w, C_NORMAL, C_HIGHLIGHT):
    """Draw title up to max_w chars, highlighting all case-insensitive occurrences
    of pattern in C_HIGHLIGHT.  Falls back to plain draw when pattern is empty."""
    if not pattern:
        try:
            stdscr.addstr(row, col, title[:max_w], C_NORMAL)
        except curses.error:
            pass
        return

    tl   = title.lower()
    pl   = pattern.lower()
    plen = len(pl)
    x    = col
    i    = 0
    limit = col + max_w

    while i < len(title) and x < limit:
        remaining = limit - x
        if plen and tl[i:i + plen] == pl:
            chunk = title[i:i + plen][:remaining]
            if chunk:
                try:
                    stdscr.addstr(row, x, chunk, C_HIGHLIGHT | curses.A_BOLD)
                except curses.error:
                    pass
                x += len(chunk)
            i += plen
        else:
            if x < limit:
                try:
                    stdscr.addstr(row, x, title[i], C_NORMAL)
                except curses.error:
                    pass
                x += 1
            i += 1


# ── Status & Prefixes reference (tab 2 content) ──────────────────────────────
# Each tuple: (label_text, colour_pair_index, bold, prefix_lines, description)
# prefix_lines is a list of strings — multi-element entries wrap across rows.
HELP_STATUSES = [
    ("Open",     3,  False, ["feat:, fix:, refactor:,", "test:, chore:"], "Unclaimed open ticket — ready to work on"),
    ("Claimed",  6,  True,  ["— any —"],                                   "Being actively worked on right now"),
    ("Blocked",  10, True,  ["blocked:"],                                   "Cannot proceed until an external blocker is resolved"),
    ("Research", 12, True,  ["research:"],                                  "Needs investigation before work can begin"),
    ("Discuss",  9,  False, ["disc:"],                                      "Open question or design decision; resolve before coding"),
    ("Epic",     11, True,  ["epic:"],                                      "Major feature container with child tickets; never converted"),
    ("Hold",     12, True,  ["hold:"],                                      "Ready but intentionally deferred — not blocked"),
    ("Docs",     11, True,  ["docs:"],                                      "Documentation-only ticket; no code changes"),
    ("Idea",     8,  False, ["idea:"],                                      "Speculative backlog note; convert to feat/fix first"),
    ("Done",     2,  False, ["— any —"],                                   "Closed — work complete"),
]

# ── Controls reference (Controls tab content) ────────────────────────────────
HELP_CONTROLS = [
    # Navigation
    ("Navigation",        ""),
    ("  TAB",             "Change view: Ready & In Progress → Waiting → Active → Open → All (→ Custom if F picker set)"),
    ("  ↑ / ↓",           "Move cursor up/down; ↑ at first row goes to previous page"),
    ("  (in Help) ↑↓",    "Scroll Help content when it exceeds the dialog height"),
    ("  PgDn or >",       "Next page"),
    ("  PgUp or <",       "Previous page"),
    ("",                  ""),
    # Search & Filter
    ("Search & Filter",   ""),
    ("  S",               "Enter search mode — type to filter by title (case-insensitive)"),
    ("  /",               "Enter deep search — query title + body with boolean syntax. Ex \"(cat OR dog) AND (black OR brown)\""),
    ("  F",               "Open filter picker — choose Type and Status checkboxes (adds Custom view to TAB)"),
    ("  ESC",             "Clear filter / deep search / selections (priority order)"),
    ("",                  ""),
    # Selection
    ("Selection",         ""),
    ("  SPACE",           "Toggle selection on the focused row"),
    ("  C",               "Copy visible tickets to clipboard; with selection: Close all selected tickets"),
    ("  O",               "With selection: Reopen all selected tickets (clears claimed labels)"),
    ("  T",               "With selection: Open type picker to bulk-rename all selected tickets"),
    ("",                  ""),
    # App
    ("App",               ""),
    ("  R",               "Force immediate refresh"),
    ("  P",               "Open Preferences dialog — set repo, fetch limit, refresh rate"),
    ("  H",               "Open Help on Controls tab; close Help when Help is open"),
    ("  ← → or 1 2 3 4",  "Switch tabs while Help is open"),
    ("  Q",               "Quit"),
]

# ── Parameters reference (Parameters tab content) (#774, #775, #776) ─────────
HELP_PARAMS = [
    ("--repo",         "string",  _DEFAULT_REPO,        "GitHub repository to monitor (owner/repo)"),
    ("--limit",        "integer", str(_DEFAULT_LIMIT),  f"Issues to fetch per refresh (10\u2013{MAX_ISSUES})"),
    ("--refresh-rate", "integer", str(_DEFAULT_REFRESH), "Auto-refresh interval in seconds (10\u2013300)"),
]


def copy_to_clipboard(text):
    """Write text to the system clipboard. Returns True on success.

    Tries pbcopy (macOS), then xclip, then xsel (Linux). Silent no-op if
    none are available.
    """
    for cmd in (
        ["pbcopy"],
        ["xclip", "-selection", "clipboard"],
        ["xsel", "--clipboard", "--input"],
    ):
        try:
            subprocess.run(cmd, input=text, text=True, timeout=5,
                           capture_output=True, check=True)
            return True
        except (FileNotFoundError, subprocess.CalledProcessError, Exception):
            continue
    return False


def scrape_build_history():
    """Read BUILD_HISTORY live from the source file on disk.

    Called each time the Help › Builds tab is rendered so the list reflects
    the current file without requiring a tool restart (#641).
    Falls back to the in-memory BUILD_HISTORY if the file cannot be read.
    """
    try:
        with open(__file__, "r", encoding="utf-8") as fh:
            src = fh.read()
        entries = re.findall(
            r'\("(\d{6}\.\d{4}\.\d+)",\s*"(\d{4}-\d{2}-\d{2} \d{2}:\d{2})",\s*"([^"]*?)"\)',
            src,
        )
        return entries if entries else BUILD_HISTORY
    except Exception:
        return BUILD_HISTORY


def draw_help(stdscr, help_tab, help_scroll=0, builds_scroll=0):
    """Draw the full-screen Help overlay over the main view.

    help_tab:     0 = Controls, 1 = Builds, 2 = Status & Prefixes, 3 = Parameters
    help_scroll:  lines scrolled down in the Controls tab (#796)
    builds_scroll: lines scrolled down in the Builds tab (#801)
    Returns the new help_tab (unchanged — caller decides when to close).
    """
    stdscr.erase()          # clear full screen so main view does not bleed through
    height, width = stdscr.getmaxyx()

    C_HEADER     = curses.color_pair(1)   # yellow bold — header bar
    C_DONE       = curses.color_pair(2)   # green — newer builds (#754)
    C_LABEL      = curses.color_pair(5)   # dim — column labels / dividers
    C_NUM        = curses.color_pair(4)   # cyan — key column / current build (#754)
    C_NORMAL     = curses.color_pair(0)   # default
    C_ACTIVE     = curses.A_REVERSE | curses.A_BOLD   # active tab highlight
    C_TITLE_WORD = curses.color_pair(13) | curses.A_BOLD  # black-on-blue — dialog title word (#800)

    def safe(row, col, text, attr=0):
        if not (0 <= row < height and 0 <= col < width):
            return
        try:
            stdscr.addstr(row, col, text[:max(0, width - col)], attr)
        except curses.error:
            pass

    # ── Title bar (#744: compact left + right-justified build; #767: two-colour header) ──
    im_prefix_h   = " Issue Monitor \u2014 "
    repo_suffix_h = f"{_config['repo']}"
    build_str_h   = f"build {BUILD} "
    gap_h = max(1, width - len(im_prefix_h) - len(repo_suffix_h) - len(build_str_h))
    safe(0, 0, " " * width, C_HEADER | curses.A_BOLD)
    safe(0, 0, im_prefix_h[:width], curses.A_BOLD)
    safe(0, len(im_prefix_h), (repo_suffix_h + " " * gap_h + build_str_h)[:max(0, width - len(im_prefix_h))], C_HEADER | curses.A_BOLD)

    # ── Box border with "Help" embedded in top edge (#800) ──
    # Layout: row 1 = ┌── Help ───┐ (title word black-on-blue)
    #         row 2 = │  tabs     │ (tab bar inside box)
    #         row 3 = ├───────────┤ (divider under tabs)
    #         rows 4..height-3 = content
    box_top    = 1
    box_bottom = height - 2
    C_BOX      = C_HEADER | curses.A_BOLD   # yellow/gold

    # Top edge: ┌── Help ─────────────────────────────────────────────────────┐
    _lp = "\u2500\u2500 "       # ── (prefix after ┌)
    _tw = " Help "              # title word with padding
    _rd_len = max(0, width - 2 - len(_lp) - len(_tw))   # dashes before ┐
    safe(box_top, 0, "\u250c" + _lp, C_BOX)
    safe(box_top, 1 + len(_lp), _tw, C_TITLE_WORD)
    safe(box_top, 1 + len(_lp) + len(_tw), "\u2500" * _rd_len + "\u2510", C_BOX)

    # Vertical side edges (rows 2..height-3)
    for r in range(box_top + 1, box_bottom):
        safe(r, 0, "\u2502", C_BOX)
        if width > 1:
            safe(r, width - 1, "\u2502", C_BOX)

    # Bottom edge
    safe(box_bottom, 0, "\u2514" + "\u2500" * max(0, width - 2) + "\u2518", C_BOX)

    # ── Tab bar (row 2, inside box) ──
    TAB_NAMES = ["Controls", "Builds", "Status & Prefixes", "Parameters"]
    tab_row = 2
    x = 2
    for i, name in enumerate(TAB_NAMES):
        label = f"  {name}  "
        attr = C_ACTIVE if i == help_tab else C_LABEL
        safe(tab_row, x, label, attr)
        x += len(label) + 1
    # Fill the rest of the tab row to the right border
    safe(tab_row, x, " " * max(0, width - 1 - x), C_LABEL)

    # ── Divider under tabs (row 3): ├──────────────────────────────────────────┤ ──
    safe(3, 0, "\u251c" + "\u2500" * max(0, width - 2) + "\u2524", C_BOX)

    # ── Content area ──
    content_start = 4
    content_end   = height - 3   # leave room for footer border + hint

    if help_tab == 0:
        # ── Controls tab ──
        KEY_COL    = 4
        ACTION_COL = 24
        max_action = max(0, width - ACTION_COL - 2)   # -2 for right border

        safe(content_start, KEY_COL,    "Key / Chord",   C_LABEL | curses.A_BOLD)
        safe(content_start, ACTION_COL, "Action",        C_LABEL | curses.A_BOLD)
        safe(content_start + 1, 1, "─" * max(0, width - 2), C_LABEL)

        all_rows = HELP_CONTROLS
        total_lines   = len(all_rows)
        visible_lines = max(0, content_end - (content_start + 2))
        max_scroll    = max(0, total_lines - visible_lines)
        help_scroll   = min(help_scroll, max_scroll)

        row = content_start + 2
        for key_text, action_text in all_rows[help_scroll:help_scroll + visible_lines]:
            if row >= content_end:
                break
            is_heading = (key_text != "" and not key_text.startswith(" ") and action_text == "")
            if is_heading:
                # Group heading — gold, bold, full width (#800: distinct from cyan key text)
                safe(row, KEY_COL, key_text[:max(0, width - KEY_COL - 2)], C_HEADER | curses.A_BOLD)
            elif key_text == "" and action_text == "":
                pass   # blank spacer row
            else:
                safe(row, KEY_COL,    key_text[:ACTION_COL - KEY_COL - 1], C_NUM)
                safe(row, ACTION_COL, action_text[:max_action],             C_NORMAL)
            row += 1

        # Scrollbar
        if total_lines > visible_lines and visible_lines > 0:
            track_top    = content_start + 2
            track_height = visible_lines
            thumb_height = max(1, int(visible_lines / total_lines * track_height))
            if max_scroll > 0:
                thumb_pos = int(help_scroll / max_scroll * (track_height - thumb_height))
            else:
                thumb_pos = 0
            scroll_col = width - 2   # inside right border
            for tr in range(track_height):
                abs_row = track_top + tr
                if abs_row >= content_end:
                    break
                if thumb_pos <= tr < thumb_pos + thumb_height:
                    safe(abs_row, scroll_col, "\u2588", C_LABEL | curses.A_BOLD)
                else:
                    safe(abs_row, scroll_col, "\u2502", C_LABEL)

    elif help_tab == 1:
        # ── Builds tab ──
        BUILD_COL  = 4
        DATE_COL   = 24
        DESC_COL   = 44
        max_desc   = max(0, width - DESC_COL - 2)   # -2 for right border

        safe(content_start, BUILD_COL, "Build",     C_LABEL | curses.A_BOLD)
        safe(content_start, DATE_COL,  "Date/Time", C_LABEL | curses.A_BOLD)
        safe(content_start, DESC_COL,  "Change",    C_LABEL | curses.A_BOLD)
        safe(content_start + 1, 1, "─" * max(0, width - 2), C_LABEL)

        all_builds     = list(scrape_build_history())   # #641: live from disk
        total_builds   = len(all_builds)
        visible_builds = max(0, content_end - (content_start + 2))
        max_bscroll    = max(0, total_builds - visible_builds)
        bscroll        = min(builds_scroll, max_bscroll)   # clamp

        row = content_start + 2
        for build_str, dt_str, desc in all_builds[bscroll:bscroll + visible_builds]:
            if row >= content_end:
                break
            is_current = (build_str == BUILD)
            is_newer   = (build_str > BUILD)
            # ● marker at col 2 for the running build (#754)
            safe(row, 2, "\u25cf" if is_current else " ", C_NUM | curses.A_BOLD)
            if is_newer:
                attr = C_DONE | curses.A_BOLD   # green — newer than running build
            elif is_current:
                attr = C_NUM | curses.A_BOLD    # cyan bold — running build
            else:
                attr = C_LABEL                  # muted — older build
            safe(row, BUILD_COL, build_str[:DATE_COL - BUILD_COL - 1], attr)
            safe(row, DATE_COL,  dt_str[:DESC_COL - DATE_COL - 1],     attr)
            safe(row, DESC_COL,  desc[:max_desc],                       attr)
            row += 1

        # ── Scrollbar for Builds tab (#801) ──
        if total_builds > visible_builds and visible_builds > 0:
            track_top    = content_start + 2
            track_height = visible_builds
            thumb_height = max(1, int(visible_builds / total_builds * track_height))
            thumb_pos    = int(bscroll / max_bscroll * (track_height - thumb_height)) if max_bscroll > 0 else 0
            scroll_col   = width - 2
            for tr in range(track_height):
                abs_row = track_top + tr
                if abs_row >= content_end:
                    break
                if thumb_pos <= tr < thumb_pos + thumb_height:
                    safe(abs_row, scroll_col, "\u2588", C_LABEL | curses.A_BOLD)
                else:
                    safe(abs_row, scroll_col, "\u2502", C_LABEL)

    elif help_tab == 2:
        # ── Status & Prefixes tab ──
        STATUS_W = 10
        PREFIX_W = 25
        L_SWATCH = 4
        L_PREFIX = L_SWATCH + STATUS_W + 1   # 15
        L_DESC   = L_PREFIX + PREFIX_W + 1   # 41
        max_desc = max(0, width - L_DESC - 2)

        safe(content_start,     L_SWATCH, "Status",  C_LABEL | curses.A_BOLD)
        safe(content_start,     L_PREFIX, "Prefix",  C_LABEL | curses.A_BOLD)
        safe(content_start,     L_DESC,   "Meaning", C_LABEL | curses.A_BOLD)
        safe(content_start + 1, 1, "─" * max(0, width - 2), C_LABEL)

        row = content_start + 2
        for label, pair, bold, prefix_lines, desc in HELP_STATUSES:
            if row >= content_end:
                break
            attr = curses.color_pair(pair) | (curses.A_BOLD if bold else 0)
            safe(row, L_SWATCH, f"{label:<{STATUS_W}}", attr)
            safe(row, L_PREFIX, prefix_lines[0][:PREFIX_W], C_LABEL)
            safe(row, L_DESC,   desc[:max_desc],             C_NORMAL)
            row += 1
            for extra in prefix_lines[1:]:
                if row >= content_end:
                    break
                safe(row, L_PREFIX, extra[:PREFIX_W], C_LABEL)
                row += 1

    else:
        # ── Parameters tab (#773, #774, #775, #776) ──
        NAME_W   = 16
        TYPE_W   = 10
        DEF_W    = 22
        L_NAME   = 4
        L_TYPE   = L_NAME + NAME_W + 1   # 21
        L_DEF    = L_TYPE + TYPE_W + 1   # 32
        L_DESC   = L_DEF  + DEF_W  + 1   # 55
        max_desc = max(0, width - L_DESC - 2)

        safe(content_start,     L_NAME, "Parameter",   C_LABEL | curses.A_BOLD)
        safe(content_start,     L_TYPE, "Type",        C_LABEL | curses.A_BOLD)
        safe(content_start,     L_DEF,  "Default",     C_LABEL | curses.A_BOLD)
        safe(content_start,     L_DESC, "Description", C_LABEL | curses.A_BOLD)
        safe(content_start + 1, 1, "\u2500" * max(0, width - 2), C_LABEL)

        row = content_start + 2
        for pname, ptype, pdefault, pdesc in HELP_PARAMS:
            if row >= content_end:
                break
            safe(row, L_NAME, pname[:NAME_W],    C_NUM)
            safe(row, L_TYPE, ptype[:TYPE_W],    C_LABEL)
            safe(row, L_DEF,  pdefault[:DEF_W],  C_LABEL)
            safe(row, L_DESC, pdesc[:max_desc],  C_NORMAL)
            row += 1

    # ── Footer hint (inside the box) ──
    hint = "  \u2190 \u2192  or  1 2 3 4  switch tabs     ESC  or  H  close"
    safe(height - 1, 0, hint.ljust(width), C_LABEL)

    stdscr.refresh()


def draw_picker(stdscr, picker_state):
    """Draw the full-screen F picker overlay (#746).

    picker_state is a dict with:
      types      — set of currently-selected prefix strings
      statuses   — set of currently-selected status strings ("Open"/"Claimed"/"Done")
      cursor_sec — which section cursor is in: 0=Type, 1=Status
      cursor_idx — index within that section
    Returns updated picker_state (unchanged — caller mutates on input).
    """
    stdscr.erase()
    height, width = stdscr.getmaxyx()

    C_HEADER     = curses.color_pair(1)
    C_LABEL      = curses.color_pair(5)
    C_NUM        = curses.color_pair(4)
    C_CHECKED    = curses.color_pair(7) | curses.A_BOLD   # cyan bold for checked items
    C_CURSOR     = curses.A_REVERSE | curses.A_BOLD
    C_TITLE_WORD = curses.color_pair(13) | curses.A_BOLD  # black-on-blue — dialog title word (#824)

    def safe(row, col, text, attr=0):
        if not (0 <= row < height and 0 <= col < width):
            return
        try:
            stdscr.addstr(row, col, text[:max(0, width - col)], attr)
        except curses.error:
            pass

    # ── Title bar (#767: two-colour header) ──
    im_prefix_p   = " Issue Monitor \u2014 "
    repo_suffix_p = f"{_config['repo']}  |  Filter"
    build_str_p   = f"build {BUILD} "
    gap_p = max(1, width - len(im_prefix_p) - len(repo_suffix_p) - len(build_str_p))
    safe(0, 0, " " * width, C_HEADER | curses.A_BOLD)
    safe(0, 0, im_prefix_p[:width], curses.A_BOLD)
    safe(0, len(im_prefix_p), (repo_suffix_p + " " * gap_p + build_str_p)[:max(0, width - len(im_prefix_p))], C_HEADER | curses.A_BOLD)

    # ── Box border with "Filter" embedded in top edge (#824) ──
    box_top    = 1
    box_bottom = height - 2
    C_BOX = C_HEADER | curses.A_BOLD

    # Top edge: ┌── Filter ─────────────────────────────────────────────────────┐
    _lp_f = "\u2500\u2500 "       # ── (prefix after ┌)
    _tw_f = " Filter "            # title word with padding
    _rd_len_f = max(0, width - 2 - len(_lp_f) - len(_tw_f))
    safe(box_top, 0, "\u250c" + _lp_f, C_BOX)
    safe(box_top, 1 + len(_lp_f), _tw_f, C_TITLE_WORD)
    safe(box_top, 1 + len(_lp_f) + len(_tw_f), "\u2500" * _rd_len_f + "\u2510", C_BOX)

    # Vertical side edges
    for r in range(box_top + 1, box_bottom):
        safe(r, 0, "\u2502", C_BOX)
        if width > 1:
            safe(r, width - 1, "\u2502", C_BOX)

    # Bottom edge
    safe(box_bottom, 0, "\u2514" + "\u2500" * max(0, width - 2) + "\u2518", C_BOX)

    # ── Content area ──
    # Type section
    type_items  = list(KNOWN_PREFIXES)   # 12 items
    stat_items  = ["Open", "Claimed", "Done"]
    COLS        = 3
    CELL_W      = 14   # e.g. "[ ] refactor  "
    LEFT_MARGIN = 4

    cur_sec = picker_state["cursor_sec"]
    cur_idx = picker_state["cursor_idx"]

    row = box_top + 2
    safe(row, LEFT_MARGIN, "Type", C_LABEL | curses.A_BOLD)
    row += 1
    safe(row, LEFT_MARGIN, "─" * min(COLS * CELL_W, width - LEFT_MARGIN - 2), C_LABEL)
    row += 1

    for idx, ptype in enumerate(type_items):
        col_num = idx % COLS
        col_x   = LEFT_MARGIN + col_num * CELL_W
        is_checked  = ptype in picker_state["types"]
        is_focused  = (cur_sec == 0 and cur_idx == idx)
        checkbox    = "[x]" if is_checked else "[ ]"
        label       = f"{checkbox} {ptype:<9}"
        attr = C_CHECKED if is_checked else C_LABEL
        if is_focused:
            attr = C_CURSOR
        safe(row, col_x, label, attr)
        if col_num == COLS - 1:
            row += 1
    # Remaining partial row
    if len(type_items) % COLS != 0:
        row += 1

    row += 1
    safe(row, LEFT_MARGIN, "Status", C_LABEL | curses.A_BOLD)
    row += 1
    safe(row, LEFT_MARGIN, "─" * min(COLS * CELL_W, width - LEFT_MARGIN - 2), C_LABEL)
    row += 1

    for idx, stat in enumerate(stat_items):
        col_num = idx % COLS
        col_x   = LEFT_MARGIN + col_num * CELL_W
        is_checked  = stat in picker_state["statuses"]
        is_focused  = (cur_sec == 1 and cur_idx == idx)
        checkbox    = "[x]" if is_checked else "[ ]"
        label       = f"{checkbox} {stat:<9}"
        attr = C_CHECKED if is_checked else C_LABEL
        if is_focused:
            attr = C_CURSOR
        safe(row, col_x, label, attr)
    row += 1

    row += 1
    empty_note = ""
    if not picker_state["types"] and not picker_state["statuses"]:
        empty_note = "  (empty selection = all — clears Custom view)"
    elif not picker_state["types"]:
        empty_note = "  (no Type selected = match all types)"
    elif not picker_state["statuses"]:
        empty_note = "  (no Status selected = match all statuses)"
    if empty_note:
        safe(row, LEFT_MARGIN, empty_note, C_LABEL)

    # ── Presets section (#817) ──
    if PICKER_PRESETS:
        row += 2
        safe(row, LEFT_MARGIN, "Presets", C_LABEL | curses.A_BOLD)
        row += 1
        safe(row, LEFT_MARGIN, "─" * min(COLS * CELL_W, width - LEFT_MARGIN - 2), C_LABEL)
        row += 1
        for pidx, (plabel, ptypes, pstats) in enumerate(PICKER_PRESETS):
            is_active  = (picker_state["active_preset"] == plabel)
            is_focused = (cur_sec == 2 and cur_idx == pidx)
            marker = "[●]" if is_active else "[ ]"
            desc   = "  Type=" + "|".join(sorted(ptypes)) + " · Status=" + "|".join(sorted(pstats))
            label  = f"{marker} {plabel:<12}{desc}"
            attr = C_CHECKED if is_active else C_LABEL
            if is_focused:
                attr = C_CURSOR
            safe(row, LEFT_MARGIN, label[:max(0, width - LEFT_MARGIN - 2)], attr)
            row += 1

    # ── Footer hint ──
    hint = "  ↑↓←→ move  SPACE toggle/apply  A all  N none  ENTER confirm  ESC cancel"
    safe(height - 1, 0, hint.ljust(width), C_LABEL)

    stdscr.refresh()


def draw_type_picker(stdscr, cursor_idx):
    """Draw the bulk-rename type picker overlay (#753)."""
    stdscr.erase()
    height, width = stdscr.getmaxyx()

    C_HEADER = curses.color_pair(1)
    C_LABEL  = curses.color_pair(5)
    C_CURSOR = curses.A_REVERSE | curses.A_BOLD

    def safe(row, col, text, attr=0):
        if not (0 <= row < height and 0 <= col < width):
            return
        try:
            stdscr.addstr(row, col, text[:max(0, width - col)], attr)
        except curses.error:
            pass

    # Title bar (#767: two-colour header)
    im_prefix_b   = " Issue Monitor \u2014 "
    repo_suffix_b = f"{_config['repo']}  |  Bulk: Change Type"
    build_str     = f"build {BUILD} "
    gap = max(1, width - len(im_prefix_b) - len(repo_suffix_b) - len(build_str))
    safe(0, 0, " " * width, C_HEADER | curses.A_BOLD)
    safe(0, 0, im_prefix_b[:width], curses.A_BOLD)
    safe(0, len(im_prefix_b), (repo_suffix_b + " " * gap + build_str)[:max(0, width - len(im_prefix_b))], C_HEADER | curses.A_BOLD)
    safe(1, 0, "─" * width, C_LABEL)

    items    = list(KNOWN_PREFIXES)   # 12 prefixes
    COLS     = 4
    CELL_W   = 12   # "refactor:" = 9 + 3 padding
    LEFT_MARGIN = 4

    row = 3
    safe(row, LEFT_MARGIN, "Select new prefix for selected tickets:", C_LABEL | curses.A_BOLD)
    row += 2

    for idx, item in enumerate(items):
        col_num = idx % COLS
        col_x   = LEFT_MARGIN + col_num * CELL_W
        attr = C_CURSOR if idx == cursor_idx else C_LABEL
        safe(row, col_x, f"{item + ':':<{CELL_W}}", attr)
        if col_num == COLS - 1:
            row += 1

    hint = "  \u2191\u2193\u2190\u2192 move  ENTER confirm  ESC cancel"
    safe(height - 1, 0, hint.ljust(width), C_LABEL)
    stdscr.refresh()


def validate_repo(repo):
    """Return None if repo is reachable, or an error string."""
    try:
        result = subprocess.run(
            ["gh", "api", f"repos/{repo}"],
            capture_output=True, text=True, timeout=10,
        )
        if result.returncode != 0:
            msg = result.stderr.strip() or "Repository not found or inaccessible."
            return msg[:80]
        return None
    except FileNotFoundError:
        return "gh CLI not found."
    except subprocess.TimeoutExpired:
        return "Timed out validating repository."
    except Exception as exc:
        return str(exc)[:80]


def draw_config(stdscr, cfg_state):
    """Draw the full-screen Config overlay (#773, #774, #776).

    cfg_state keys:
      field_idx    — 0=limit, 1=refresh, 2=repo
      buffers      — list[str] of edit buffers for each field
      error        — validation error string (empty = none)
      validating   — True while repo check is in progress
    """
    stdscr.erase()
    height, width = stdscr.getmaxyx()

    C_HEADER     = curses.color_pair(1)
    C_LABEL      = curses.color_pair(5)
    C_NUM        = curses.color_pair(4)
    C_OPEN       = curses.color_pair(3)
    C_NORMAL     = curses.color_pair(0)
    C_ACTIVE     = curses.A_REVERSE | curses.A_BOLD
    C_TITLE_WORD = curses.color_pair(13) | curses.A_BOLD  # black-on-blue — dialog title word (#800)

    def safe(row, col, text, attr=0):
        if not (0 <= row < height and 0 <= col < width):
            return
        try:
            stdscr.addstr(row, col, text[:max(0, width - col)], attr)
        except curses.error:
            pass

    # ── Title bar ──
    im_prefix_c   = " Issue Monitor \u2014 "
    repo_suffix_c = f"{_config['repo']}  |  Preferences"
    build_str_c   = f"build {BUILD} "
    gap_c = max(1, width - len(im_prefix_c) - len(repo_suffix_c) - len(build_str_c))
    safe(0, 0, " " * width, C_HEADER | curses.A_BOLD)
    safe(0, 0, im_prefix_c[:width], curses.A_BOLD)
    safe(0, len(im_prefix_c), (repo_suffix_c + " " * gap_c + build_str_c)[:max(0, width - len(im_prefix_c))], C_HEADER | curses.A_BOLD)

    # ── Box with "Preferences" embedded in top edge (#800) ──
    box_top    = 1
    box_bottom = height - 2
    C_BOX      = C_HEADER | curses.A_BOLD

    # Top edge: ┌── Preferences ──────────────────────────────────────────────┐
    _lp = "\u2500\u2500 "          # ── prefix after ┌
    _tw = " Preferences "          # title word with padding
    _rd_len = max(0, width - 2 - len(_lp) - len(_tw))
    safe(box_top, 0, "\u250c" + _lp, C_BOX)
    safe(box_top, 1 + len(_lp), _tw, C_TITLE_WORD)
    safe(box_top, 1 + len(_lp) + len(_tw), "\u2500" * _rd_len + "\u2510", C_BOX)

    # Vertical side edges
    for r in range(box_top + 1, box_bottom):
        safe(r, 0, "\u2502", C_BOX)
        if width > 1:
            safe(r, width - 1, "\u2502", C_BOX)

    # Bottom edge
    safe(box_bottom, 0, "\u2514" + "\u2500" * max(0, width - 2) + "\u2518", C_BOX)

    # ── Fields ──
    LABEL_COL = 4
    SEP_COL   = 38
    INPUT_COL = SEP_COL + 2
    input_w   = max(10, width - INPUT_COL - 10)   # room for arrows after value

    FIELD_LABELS = [
        f"Issues to fetch (10\u2013{MAX_ISSUES})",
        "Refresh interval (sec, 10\u2013300)",
        "Repository (owner/repo)",
    ]

    field_idx = cfg_state["field_idx"]
    buffers   = cfg_state["buffers"]

    row = box_top + 2   # start directly below box top — no redundant title/separator

    for i, label in enumerate(FIELD_LABELS):
        is_active = (i == field_idx)
        attr = C_ACTIVE if is_active else C_LABEL
        safe(row, LABEL_COL, label[:SEP_COL - LABEL_COL - 1], attr)
        safe(row, SEP_COL, "\u2502", C_LABEL)
        buf = buffers[i]
        display = buf[:input_w - 1]
        if is_active:
            display_str = display + "\u25ae"
        else:
            display_str = display
        safe(row, INPUT_COL, display_str[:input_w], C_NUM if is_active else C_NORMAL)
        if i < 2:  # numeric fields: slider (#803) — pointer style, no ▲▼ buttons
            arrow_col = INPUT_COL + len(display_str) + 2
            lo, hi = (MIN_ISSUES, MAX_ISSUES) if i == 0 else (10, 300)
            try:
                sv = max(lo, min(hi, int(buf)))
            except ValueError:
                sv = lo
            segments = 11
            pos = round((sv - lo) / (hi - lo) * (segments - 1))
            slider = "\u25b1" * pos + "\u25b0" + "\u25b1" * (segments - 1 - pos)
            safe(row, arrow_col, " \u25c0" + slider + "\u25b6", C_LABEL)
        row += 2   # one blank line between fields

    # ── Error / validating message ──
    if cfg_state.get("validating"):
        safe(row + 1, LABEL_COL, "  Validating repository\u2026", C_LABEL)
    elif cfg_state.get("error"):
        safe(row + 1, LABEL_COL, f"  \u26a0  {cfg_state['error'][:width - LABEL_COL - 6]}", C_OPEN)

    # ── Footer hint ──
    hint = "  \u2191\u2193 move   \u2190 \u2192 or +\u2212 adjust   ENTER confirm   ESC cancel"
    safe(height - 1, 0, hint.ljust(width), C_LABEL)

    stdscr.refresh()


def draw(stdscr, issues, error, loading, last_refresh_t, snap, help_open=False):
    stdscr.erase()
    height, width = stdscr.getmaxyx()

    C_HEADER    = curses.color_pair(1)   # yellow bold — header bar
    C_DONE      = curses.color_pair(2)   # green  — "Done" status
    C_OPEN      = curses.color_pair(3)   # red    — "Open" status
    C_NUM       = curses.color_pair(4)   # cyan   — issue number
    C_LABEL     = curses.color_pair(5)   # dim    — column labels
    C_CLAIMED   = curses.color_pair(6)   # magenta bold — "Claimed" status
    C_HIGHLIGHT = curses.color_pair(7)   # cyan bold — filter match in title
    C_IDEA      = curses.color_pair(8)   # magenta dim — idea: tickets
    C_DISCUSS   = curses.color_pair(9)   # amber — disc: tickets
    C_BLOCKED   = curses.color_pair(10)  # red bold — blocked: tickets
    C_EPIC      = curses.color_pair(11)  # blue bold — epic: tickets
    C_DOCS      = curses.color_pair(11)  # blue bold — docs: tickets (same as epic)
    C_HOLD      = curses.color_pair(12)  # white bold — hold: tickets
    C_RESEARCH  = curses.color_pair(12)  # white bold — research: tickets (same as hold)
    C_NORMAL    = curses.color_pair(0)   # default terminal colours
    C_NOTICE    = curses.color_pair(1)   # amber / terminal yellow — footer notices

    filter_text      = snap.get("filter_text", "")
    filter_mode      = snap.get("filter_mode", False)
    tab_mode         = snap.get("tab_mode", TAB_READY)
    picker_types     = snap.get("picker_types",    set())   # #746
    picker_statuses  = snap.get("picker_statuses", set())   # #746
    deep_mode        = snap.get("deep_mode", False)
    deep_text        = snap.get("deep_text", "")
    deep_active      = snap.get("deep_active", False)
    deep_results     = snap.get("deep_results", None)   # None = no search yet; list = matches
    deep_fetching    = snap.get("deep_fetching", "")    # e.g. "Fetching bodies… 3/10"
    picker_active    = bool(picker_types or picker_statuses)   # #746: Custom view available
    cursor_idx       = snap.get("cursor_idx", -1)           # #742: cursor position
    selected_nums    = snap.get("selected_nums", set())      # #742: selected issue numbers
    page             = snap.get("page", 0)                   # #741: current page index

    def safe_addstr(row, col, text, attr=0):
        if not (0 <= row < height and 0 <= col < width):
            return
        try:
            stdscr.addstr(row, col, text[:max(0, width - col)], attr)
        except curses.error:
            pass

    # ── Row 0: title bar (#744: compact left label + right-justified build; #767: two-colour header) ──
    im_prefix  = " Issue Monitor \u2014 "
    repo_label = f"{_config['repo']}"
    build_str  = f"build {BUILD} "
    gap = max(1, width - len(im_prefix) - len(repo_label) - len(build_str))
    safe_addstr(0, 0, " " * width, C_HEADER | curses.A_BOLD)
    safe_addstr(0, 0, im_prefix[:width], curses.A_BOLD)
    safe_addstr(0, len(im_prefix), (repo_label + " " * gap + build_str)[:max(0, width - len(im_prefix))], C_HEADER | curses.A_BOLD)

    # ── Row 1: status line or filter input ──
    mode_label = TAB_LABELS[tab_mode]

    if help_open:
        status = f" Paused (Help open)  [{mode_label}]"
        safe_addstr(1, 0, status.ljust(width), C_LABEL)
    elif deep_mode:
        # Show prompt on the left; show AND/OR example hint right-justified when
        # the user has not started typing yet (#745)
        cursor = "▮"
        prompt = f" Deep: {deep_text}{cursor}"
        safe_addstr(1, 0, prompt.ljust(width), C_HIGHLIGHT | curses.A_BOLD)
        hint_text = "(cat OR dog) AND (black OR brown)"
        min_gap = 2   # at least 2 spaces between cursor and hint
        if not deep_text and len(prompt) + min_gap + len(hint_text) < width:
            hint_col = width - len(hint_text)
            safe_addstr(1, hint_col, hint_text, C_LABEL)
    elif filter_mode:
        cursor = "▮"
        prompt = f" Search: {filter_text}{cursor}"
        safe_addstr(1, 0, prompt.ljust(width), C_HIGHLIGHT | curses.A_BOLD)
    elif deep_fetching:
        safe_addstr(1, 0, f" {deep_fetching}", C_LABEL)
    elif error:
        status = f" ⚠  {error}"
        safe_addstr(1, 0, status, C_OPEN)
    else:
        # ── Row 1: status bar (#744: idle = minimal; active filters shown inline) ──
        # Build active-state annotations
        active_parts = []
        # Tab filter description — always shown beside the view label (#752)
        if tab_mode == TAB_CUSTOM and picker_active:
            picker_preset = snap.get("picker_preset")
            if picker_preset:                                      # #817: named preset
                active_parts.append(f"filter: {picker_preset}")
            else:
                type_part   = "Type="  + "|".join(sorted(picker_types))    if picker_types    else ""
                status_part = "Status=" + "|".join(sorted(picker_statuses)) if picker_statuses else ""
                filter_parts = [p for p in [type_part, status_part] if p]
                active_parts.append("filter: " + (" AND ".join(filter_parts) if filter_parts else "all"))
        else:
            tab_desc = TAB_FILTER_DESC.get(tab_mode, "")
            if tab_desc:
                active_parts.append(f"filter: {tab_desc}")
        if filter_text:
            active_parts.append(f'search: \u201c{filter_text}\u201d')
        if deep_active and deep_results is not None:
            preview = deep_text[:30] + ("…" if len(deep_text) > 30 else "")
            active_parts.append(f'deep: \u201c{preview}\u201d')
        # Base status: view label + minimal hints (#771: count_note removed — moved to separator bar)
        active_str = ("  \u2502  " + "  \u2502  ".join(active_parts)) if active_parts else ""
        if selected_nums:
            n_sel = len(selected_nums)
            sel_all_epics = all(
                next((i for i in issues if i.get("number") == n), {}).get("title", "").lower().startswith("epic:")
                for n in selected_nums
            )
            epic_hint = "  \u2502  E epic cleanup" if sel_all_epics else ""
            sel_hint = f"  \u2502  {n_sel} selected  \u2502  T type  \u2502  O open  \u2502  C close{epic_hint}  \u2502  ESC clear"
        else:
            sel_hint = ""
        # Cursor-mode epic hint: show E hint when cursor is on an epic: issue
        cursor_epic_hint = ""
        if not selected_nums and cursor_idx >= 0:
            # Compute which issue is at the cursor position
            _tab = snap.get("tab_mode", TAB_READY)
            _pt  = snap.get("picker_types", set())
            _ps  = snap.get("picker_statuses", set())
            _da  = snap.get("deep_active", False)
            _dr  = snap.get("deep_results", None)
            _ft  = snap.get("filter_text", "")
            _pg  = snap.get("page", 0)
            if _tab == TAB_READY:
                _disp = [i for i in issues if is_eligible_ready(i)]
            elif _tab == TAB_WAITING:
                _disp = [
                    i for i in issues
                    if i.get("state") == "open" and not is_claimed(i)
                    and (is_hold(i) or is_blocked(i) or is_disc(i) or is_research(i)
                         or is_epic(i) or is_idea(i) or is_docs(i)
                         or has_hold_label(i) or has_blocked_external_label(i)
                         or has_needs_review_label(i))
                ]
            elif _tab == TAB_ACTIVE:
                _disp = [i for i in issues if i.get("state") == "open" and is_claimed(i)]
            elif _tab == TAB_CLOSED:
                _disp = [i for i in issues if i.get("state") == "closed"]
            elif _tab == TAB_EPICS:
                _disp = [i for i in issues if i.get("state") == "open" and is_epic(i)]
            elif _tab == TAB_CUSTOM and (_pt or _ps):
                _disp = []
                for _i in issues:
                    _itype = issue_type(_i)
                    _istate = _i.get("state", "")
                    _ilbls = [l["name"] for l in _i.get("labels", [])]
                    _ils = "Done" if _istate == "closed" else ("Claimed" if "claimed" in _ilbls else "Open")
                    if (not _pt or _itype in _pt) and (not _ps or _ils in _ps):
                        _disp.append(_i)
            else:
                _disp = list(issues)
            if _da and _dr is not None:
                _dns = {i.get("number") for i in _dr}
                _disp = [i for i in _disp if i.get("number") in _dns]
            _disp = sort_issues(apply_filter(_disp, _ft))
            try:
                _term_h = height
            except Exception:
                _term_h = 24
            _page_size  = max(1, _term_h - HEADER_ROWS - FOOTER_ROWS)
            _actual_idx = _pg * _page_size + cursor_idx
            if 0 <= _actual_idx < len(_disp):
                _cursor_issue = _disp[_actual_idx]
                if is_epic(_cursor_issue):
                    cursor_epic_hint = "  \u2502  E epic cleanup"
        status = f" [{mode_label}]{active_str}{sel_hint}{cursor_epic_hint}  \u2502  H help  \u2502  Q quit"
        safe_addstr(1, 0, status[:width].ljust(width), C_LABEL)

    # ── Row 2: divider ──
    safe_addstr(2, 0, "─" * width, C_LABEL)

    # Layout constants — Id | Type | Status | Title | Agent | Age (#798)
    AGE_W     = 4
    TYPE_W    = 9    # "refactor" = 8 → 9 with trailing space
    STAT_W    = 8    # "Research" = 8
    AGENT_W   = 14   # fits "Claimed (12m)" — widened for age suffix (#788)
    ID_COL    = 2
    TYPE_COL  = 9
    STAT_COL  = 19
    TITLE_COL = STAT_COL + STAT_W + 1   # 28 — right after Status (#798)
    age_col   = max(width - AGE_W - 1, TITLE_COL + 20)  # right-justified (#798)
    AGENT_COL = age_col - AGENT_W - 1               # just left of Age (#798)
    max_title = max(10, AGENT_COL - TITLE_COL - 1)

    # ── Row 3: column headers ──
    safe_addstr(3, ID_COL,    f"{'Id':<6}",              C_LABEL | curses.A_BOLD)
    safe_addstr(3, TYPE_COL,  f"{'Type':<{TYPE_W}}",     C_LABEL | curses.A_BOLD)
    safe_addstr(3, STAT_COL,  f"{'Status':<{STAT_W}}",   C_LABEL | curses.A_BOLD)
    safe_addstr(3, TITLE_COL, "Title",                   C_LABEL | curses.A_BOLD)
    safe_addstr(3, AGENT_COL, f"{'Agent':<{AGENT_W}}",   C_LABEL | curses.A_BOLD)
    safe_addstr(3, age_col,   f"{'Age':<{AGE_W}}",       C_LABEL | curses.A_BOLD)

    # ── Rows 4+: issues (filtered, sorted) ──
    # In Ready & In Progress mode, show actionable-prefix tickets (open or claimed)
    display_issues = issues
    if tab_mode == TAB_READY:
        # Ready & In Progress: actionable prefix + no restrictions, open or claimed (#783)
        display_issues = [
            i for i in issues
            if i.get("state") == "open"
            and not any([is_idea(i), is_disc(i), is_hold(i), is_research(i),
                         is_epic(i), is_docs(i), is_blocked(i)])
            and not has_hold_label(i) and not has_blocked_external_label(i)
            and not has_needs_review_label(i)
        ]
    elif tab_mode == TAB_WAITING:
        # Waiting: open with at least one restriction but not claimed
        display_issues = [
            i for i in issues
            if i.get("state") == "open"
            and not is_claimed(i)
            and (
                is_hold(i) or is_blocked(i) or is_disc(i) or is_research(i)
                or is_epic(i) or is_idea(i) or is_docs(i)
                or has_hold_label(i) or has_blocked_external_label(i) or has_needs_review_label(i)
            )
        ]
    elif tab_mode == TAB_ACTIVE:
        # Active: open and claimed (in progress)
        display_issues = [i for i in issues if i.get("state") == "open" and is_claimed(i)]
    elif tab_mode == TAB_CLOSED:
        # Closed: done issues only (#909)
        display_issues = [i for i in issues if i.get("state") == "closed"]
    elif tab_mode == TAB_EPICS:
        # Epics: open epic: tickets (open or claimed) (#822)
        display_issues = [i for i in issues if i.get("state") == "open" and is_epic(i)]
    elif tab_mode == TAB_CUSTOM and picker_active:
        # Custom (#746): picker-defined filter across all issues
        all_issues_pool = issues
        display_issues = []
        for i in all_issues_pool:
            itype   = issue_type(i)
            istate  = i.get("state", "")
            labels  = [l["name"] for l in i.get("labels", [])]
            if istate == "closed":
                lstatus = "Done"
            elif "claimed" in labels:
                lstatus = "Claimed"
            else:
                lstatus = "Open"
            type_ok   = (not picker_types)   or (itype in picker_types)
            status_ok = (not picker_statuses) or (lstatus in picker_statuses)
            if type_ok and status_ok:
                display_issues.append(i)

    # Apply deep search results when active (overrides title filter for display)
    if deep_active and deep_results is not None:
        deep_nums = {i.get("number") for i in deep_results}
        display_issues = [i for i in display_issues if i.get("number") in deep_nums]

    display_issues = sort_issues(apply_filter(display_issues, filter_text))
    total_issues = len(display_issues)

    # ── Pagination (#741): slice to current page ──────────────────────────────
    issue_end   = height - FOOTER_ROWS
    page_size   = max(1, issue_end - HEADER_ROWS)
    total_pages = max(1, (total_issues + page_size - 1) // page_size)
    cur_page    = max(0, min(page, total_pages - 1))
    page_start  = cur_page * page_size
    page_slice  = display_issues[page_start : page_start + page_size]

    row = HEADER_ROWS
    if not display_issues and not loading:
        if filter_text and issues:
            msg = f'  No matches for \u201c{filter_text}\u201d'
        else:
            msg = error if error else "No issues returned."
        if row < issue_end:
            safe_addstr(row, 4, msg, C_LABEL)
    else:
        for row_idx, issue in enumerate(page_slice):
            if row >= issue_end:
                break

            num    = issue.get("number", 0)
            state  = issue.get("state", "")
            labels = [l["name"] for l in issue.get("labels", [])]
            age    = format_age(issue.get("updated_at", ""))

            # ── Type column (#738): ticket prefix ─────────────────────────────
            itype = issue_type(issue)   # e.g. "fix", "blocked", ""

            # ── Status column (#738): lifecycle state ──────────────────────────
            if state == "closed":
                lstatus        = "Done"
                lstatus_colour = C_DONE
                title_colour   = C_DONE
            elif "claimed" in labels:
                lstatus        = "Claimed"
                lstatus_colour = C_CLAIMED | curses.A_BOLD
                title_colour   = C_CLAIMED | curses.A_BOLD
            else:
                lstatus        = "Open"
                lstatus_colour = C_OPEN
                title_colour   = C_NORMAL

            # ── Type colour and title colour override for non-actionable types ─
            if itype == "blocked":
                type_colour  = C_BLOCKED | curses.A_BOLD
                title_colour = C_BLOCKED | curses.A_BOLD
            elif itype in ("hold", "research"):
                type_colour  = C_HOLD | curses.A_BOLD
                title_colour = C_HOLD | curses.A_BOLD
            elif itype == "disc":
                type_colour  = C_DISCUSS
                title_colour = C_DISCUSS
            elif itype in ("epic", "docs"):
                type_colour  = C_EPIC | curses.A_BOLD
                title_colour = C_EPIC | curses.A_BOLD
            elif itype == "idea":
                type_colour  = C_IDEA
                title_colour = C_IDEA
            elif state == "closed":
                type_colour  = C_DONE
            elif "claimed" in labels:
                type_colour  = C_CLAIMED | curses.A_BOLD
            else:
                type_colour  = C_OPEN

            # ── Agent column ───────────────────────────────────────────────────
            # Append elapsed time since last update when an agent is assigned (#788)
            _agent_base = agent_display(issue)
            if _agent_base and _agent_base != "Claimed":
                _agent_suffix = fmt_age(issue.get("updated_at", ""))
                _agent_str = f"{_agent_base} {_agent_suffix}".strip() if _agent_suffix else _agent_base
            else:
                _agent_str = _agent_base
            short_agent = _agent_str[:AGENT_W]

            # ── Display title: strip prefix and [epic:N] suffix (#738) ─────────
            dtitle = display_title(issue)

            # ── Title-area badges: H/X/R restriction + [#N] epic parent (#739) ─
            restriction_badges = []
            if has_hold_label(issue):
                restriction_badges.append("[H]")
            if has_blocked_external_label(issue):
                restriction_badges.append("[X]")
            if has_needs_review_label(issue):
                restriction_badges.append("[R]")
            ep = epic_parent_number(issue)
            if ep:
                restriction_badges.append(f"[#{ep}]")

            suffix       = " ".join(restriction_badges)
            suffix_space = len(suffix) + (1 if suffix else 0)
            avail_title  = max(0, max_title - suffix_space)

            if len(dtitle) > avail_title:
                dtitle = dtitle[:avail_title - 1] + "…"

            # ── Cursor and selection markers (#742) ──────────────────────────────
            is_focused  = (cursor_idx >= 0 and row_idx == cursor_idx)
            is_selected = (num in selected_nums)
            row_attr    = curses.A_REVERSE if is_focused else 0

            # Draw full-width reverse-video background for focused row
            if is_focused:
                safe_addstr(row, 0, " " * width, curses.A_REVERSE)

            # Selection dot at column 1 (before # sign)
            if is_selected:
                safe_addstr(row, 1, "\u25cf", C_HIGHLIGHT)   # ● U+25CF

            safe_addstr(row, ID_COL,    f"#{num:<5}",                  C_NUM    | row_attr)
            safe_addstr(row, TYPE_COL,  f"{itype:<{TYPE_W}}",           type_colour | row_attr)
            safe_addstr(row, STAT_COL,  f"{lstatus:<{STAT_W}}",         lstatus_colour | row_attr)
            draw_title_highlighted(
                stdscr, row, TITLE_COL, dtitle, filter_text,
                avail_title, title_colour | row_attr, C_HIGHLIGHT | row_attr,
            )
            if suffix:
                suffix_col = TITLE_COL + len(dtitle) + 1
                safe_addstr(row, suffix_col, suffix[:max_title - len(dtitle) - 1], C_LABEL | row_attr)
            safe_addstr(row, AGENT_COL, f"{short_agent:<{AGENT_W}}",    C_LABEL  | row_attr)
            safe_addstr(row, age_col,   f"{age:<{AGE_W}}",              C_LABEL  | row_attr)
            row += 1

    # Show match count in bottom-right corner when filter is active
    if filter_text and not filter_mode and not loading:
        total   = len(display_issues)
        matched = len(display_issues)  # apply_filter already applied
        all_filtered = apply_filter(issues, filter_text)
        badge   = f" {len(all_filtered)}/{len(issues)} match{'es' if len(all_filtered) != 1 else ''} "
        badge_col = max(0, width - len(badge))
        try:
            stdscr.addstr(1, badge_col, badge, C_HIGHLIGHT | curses.A_BOLD)
        except curses.error:
            pass

    # Permanent footer: reserve both rows even when there is no notice.
    # #647: "Fetching…" moved here so row-1 always shows the help hints.
    # #771: bottom separator carries contextual count (left) and page indicator (right).
    left_seg  = f"\u2500\u2500  {total_issues} issue{'s' if total_issues != 1 else ''}  \u2500\u2500" if total_issues > 0 else ""
    right_seg = f"\u2500\u2500  page {cur_page + 1}/{total_pages}  \u2500\u2500" if total_pages > 1 else ""
    mid_dashes = width - len(left_seg) - len(right_seg)
    sep_bar = left_seg + "\u2500" * max(0, mid_dashes) + right_seg
    safe_addstr(height - FOOTER_ROWS, 0, sep_bar[:width], C_LABEL)

    # Left side: message takes priority; Fetching next; countdown last (#656)
    if snap.get("message", ""):
        left_text = snap.get("message", "")
    elif loading:
        left_text = "  Fetching…"
    else:
        # Countdown bar: filled blocks drain left-to-right as time elapses (#651)
        _refresh_cfg = _config["refresh"]
        BAR_W   = min(_refresh_cfg, 30)   # cap at 30 blocks (#658)
        elapsed = time.time() - last_refresh_t if last_refresh_t else 0
        filled  = max(0, min(BAR_W, round((_refresh_cfg - elapsed) / _refresh_cfg * BAR_W)))
        bar     = "▪" * filled + "▫" * (BAR_W - filled)
        left_text = f"  Refresh in: {bar}"
    safe_addstr(height - 1, 0, left_text.ljust(width), C_NOTICE)

    # Right side: new-version notice — hard right, green, independent of left (#651)
    new_version = snap.get("new_version", "")
    if new_version:
        notice = f" \u2705 New version available - build {new_version} "
        notice_col = max(0, width - len(notice))
        safe_addstr(height - 1, notice_col, notice, C_DONE | curses.A_BOLD)

    stdscr.refresh()



# ── Bulk action helpers (#753) ────────────────────────────────────────────────

def bulk_rename_type(selected_nums, new_prefix, issues_snap, state, lock, trigger):
    """Rename all selected tickets to new_prefix, preserving the rest of the title."""
    nums  = sorted(selected_nums)
    total = len(nums)
    for i, num in enumerate(nums):
        with lock:
            state["message"]      = f"  Renaming {i + 1}/{total}\u2026"
            state["message_time"] = time.time()
        issue = next((x for x in issues_snap if x.get("number") == num), None)
        if not issue:
            continue
        old_title = issue.get("title", "")
        new_title = re.sub(r'^[A-Za-z]+:', f'{new_prefix}:', old_title)
        subprocess.run(
            ["gh", "issue", "edit", str(num), "--repo", _config["repo"], "--title", new_title],
            capture_output=True,
        )
    with lock:
        state["message"]      = f"  \u2713  Renamed {total} ticket{'s' if total != 1 else ''} to {new_prefix}:"
        state["message_time"] = time.time()
        state["selected_nums"] = set()
        state["cursor_idx"]    = -1
        state["loading"]       = True
    trigger.set()


def bulk_open_issues(selected_nums, issues_snap, state, lock, trigger):
    """Reopen selected tickets and remove claimed labels."""
    nums  = sorted(selected_nums)
    total = len(nums)
    for i, num in enumerate(nums):
        with lock:
            state["message"]      = f"  Opening {i + 1}/{total}\u2026"
            state["message_time"] = time.time()
        subprocess.run(
            ["gh", "issue", "reopen", str(num), "--repo", _config["repo"]],
            capture_output=True,
        )
        issue = next((x for x in issues_snap if x.get("number") == num), None)
        if issue:
            labels = [l["name"] for l in issue.get("labels", [])]
            if "claimed" in labels:
                subprocess.run(
                    ["gh", "issue", "edit", str(num), "--repo", _config["repo"],
                     "--remove-label", "claimed"],
                    capture_output=True,
                )
    with lock:
        state["message"]      = f"  \u2713  Opened {total} ticket{'s' if total != 1 else ''}"
        state["message_time"] = time.time()
        state["selected_nums"] = set()
        state["cursor_idx"]    = -1
        state["loading"]       = True
    trigger.set()


def bulk_close_issues(selected_nums, state, lock, trigger):
    """Close selected tickets with reason completed."""
    nums  = sorted(selected_nums)
    total = len(nums)
    for i, num in enumerate(nums):
        with lock:
            state["message"]      = f"  Closing {i + 1}/{total}\u2026"
            state["message_time"] = time.time()
        subprocess.run(
            ["gh", "issue", "close", str(num), "--repo", _config["repo"], "--reason", "completed"],
            capture_output=True,
        )
    with lock:
        state["message"]      = f"  \u2713  Closed {total} ticket{'s' if total != 1 else ''}"
        state["message_time"] = time.time()
        state["selected_nums"] = set()
        state["cursor_idx"]    = -1
        state["loading"]       = True
    trigger.set()


def _can_close_epic(num, issues_snap, visited=None):
    """Return (eligible, blockers) for epic #num.

    eligible — True when every child listed in the body is either:
      - closed (any reason), or
      - a docs: ticket (non-blocking), or
      - itself an epic: ticket whose own children all pass this check.

    blockers — list of direct child issue numbers that are still open and
    not exempted.  Empty when eligible is True.

    Returns (False, []) when no children are listed.
    """
    if visited is None:
        visited = set()
    if num in visited:
        return False, []   # prevent infinite recursion on circular references
    visited.add(num)

    body = _body_cache.get(num)
    if body is None:
        body = fetch_body(num)
        _body_cache[num] = body

    children = re.findall(r'^\s*-\s*#(\d+)', body, re.MULTILINE)
    if not children:
        return False, []   # no children listed — do not auto-close

    issues_by_num = {i.get("number"): i for i in issues_snap}
    blockers = []

    for child_str in children:
        child_num = int(child_str)
        child = issues_by_num.get(child_num)
        if child is None:
            # Unknown child — fetch its state via gh
            try:
                result = subprocess.run(
                    ["gh", "api", f"repos/{_config['repo']}/issues/{child_num}",
                     "--jq", ".state"],
                    capture_output=True, text=True, timeout=15,
                )
                child_state = result.stdout.strip() if result.returncode == 0 else "open"
            except Exception:
                child_state = "open"
            if child_state == "closed":
                continue
            blockers.append(child_num)
            continue
        child_title = child.get("title", "")
        child_state = child.get("state", "open")
        if child_state == "closed":
            continue   # closed — OK
        if child_title.lower().startswith("docs:"):
            continue   # docs: tickets are non-blocking
        if child_title.lower().startswith("epic:"):
            ok, _ = _can_close_epic(child_num, issues_snap, visited)
            if ok:
                continue   # eligible child epic — OK
        blockers.append(child_num)

    if blockers:
        return False, blockers
    return True, []


def epic_cleanup(epic_nums, issues_snap, state, lock, trigger):
    """Check each epic in epic_nums and close those that are eligible.

    Eligibility is determined by _can_close_epic. Progress is shown in the
    status bar. Results are reported as a message after all checks complete.
    """
    nums    = sorted(epic_nums)
    total   = len(nums)
    closed  = []
    skipped = []

    for i, num in enumerate(nums):
        with lock:
            state["message"]      = f"  Checking epic #{num} ({i + 1}/{total})\u2026"
            state["message_time"] = time.time()
        eligible, blockers = _can_close_epic(num, issues_snap)
        if eligible:
            subprocess.run(
                ["gh", "issue", "close", str(num), "--repo", _config["repo"],
                 "--reason", "completed"],
                capture_output=True,
            )
            closed.append(num)
        else:
            skipped.append((num, blockers))

    skip_parts = [
        f"epic #{num} ({', '.join(f'#{b}' for b in blockers)} are not closed)"
        if blockers else f"epic #{num} (no eligible children)"
        for num, blockers in skipped
    ]
    skip_str = "; ".join(skip_parts)

    if closed and skipped:
        msg = (f"  \u2713  Closed {len(closed)} epic{'s' if len(closed) != 1 else ''}"
               f"; {skip_str}")
    elif closed:
        msg = (f"  \u2713  Closed {len(closed)} epic{'s' if len(closed) != 1 else ''}"
               f": {'  '.join(f'#{n}' for n in closed)}")
    else:
        msg = f"  \u26a0  {skip_str}" if skip_str else "  \u2014  No epics checked"

    with lock:
        state["message"]      = msg
        state["message_time"] = time.time()
        state["selected_nums"] = set()
        state["cursor_idx"]    = -1
        state["loading"]       = True
    trigger.set()


def main(stdscr):
    startup_mtime = os.path.getmtime(__file__)

    # Colours
    curses.start_color()
    curses.use_default_colors()
    curses.init_pair(1, curses.COLOR_YELLOW,  -1)  # header
    curses.init_pair(2, curses.COLOR_GREEN,   -1)  # Done status
    curses.init_pair(3, curses.COLOR_RED,     -1)  # Open status
    curses.init_pair(4, curses.COLOR_CYAN,    -1)  # issue number
    curses.init_pair(5, curses.COLOR_WHITE,   -1)  # labels / dim
    curses.init_pair(6, curses.COLOR_MAGENTA, -1)  # Claimed status (bold in use)
    curses.init_pair(7, curses.COLOR_CYAN,    -1)  # filter match highlight
    curses.init_pair(8, curses.COLOR_MAGENTA, -1)  # Idea tickets (no bold — dimmer than Claimed)
    curses.init_pair(9, curses.COLOR_YELLOW,  -1)  # disc: tickets (Discuss) — amber, no bold
    curses.init_pair(10, curses.COLOR_RED,    -1)  # blocked: tickets — red bold
    curses.init_pair(11, curses.COLOR_BLUE,   -1)  # Epic: tickets — blue bold
    curses.init_pair(12, curses.COLOR_WHITE,  -1)  # hold:/research: tickets — white bold
    curses.init_pair(13, curses.COLOR_BLACK, curses.COLOR_BLUE)  # dialog title word — black-on-blue

    curses.curs_set(0)
    stdscr.nodelay(True)  # non-blocking getch

    # Shared state (written by fetcher thread, read by main loop)
    lock    = threading.Lock()
    state   = {
        "issues":          [],
        "error":           None,
        "loading":         True,
        "last_refresh_t":  0.0,
        "cleaned":         [],
        "tab_mode":        TAB_READY,  # always start on Open & Ready (#772)
        "filter_text":     "",
        "filter_mode":     False,
        "message":         "",
        "message_time":    0.0,    # time.time() when message was set; 0 = none
        "new_version":     "",     # build string of a newer version on disk (empty = none)
        # Deep search state
        "deep_mode":       False,   # True while user is typing the query
        "deep_text":       "",      # query being typed / last executed query
        "deep_active":     False,   # True after a search has been run
        "deep_results":    None,    # list of matching issues (None = no search yet)
        "deep_fetching":   "",      # progress string shown in status bar
        # Prefix group filter (#743): 0=none, 1=actionable, 2=non-actionable
        # F picker filter (#746, #817)
        "picker_types":    set(),    # set of prefix strings — empty = all types
        "picker_statuses": set(),    # set of "Open"/"Claimed"/"Done" — empty = all statuses
        "picker_preset":   None,     # name of active built-in preset, or None (#817)
        # Cursor and multi-select (#742)
        "cursor_idx":      -1,       # -1 = no cursor; 0-based index into display_issues page slice
        "selected_nums":   set(),    # set of issue numbers currently selected
        # Pagination (#741)
        "page":            0,        # 0-based current page index
    }

    # Help overlay state (local to main loop — not in shared state)
    help_open         = False
    help_tab          = 0   # 0 = Controls, 1 = Builds
    help_scroll       = 0   # lines scrolled in Controls tab (#796)
    builds_scroll     = 0   # lines scrolled in Builds tab (#801)
    picker_open       = False   # #746: F picker overlay
    type_picker_open  = False   # #753: bulk rename type picker
    type_picker_cursor = 0      # cursor index into KNOWN_PREFIXES
    config_open  = False   # #773: Config dialog overlay
    config_state = {       # #773: config dialog working state
        "field_idx":    0,
        "clear_on_type": True,   # #785: clear buffer on first keypress after focus change
        "buffers":    [
            str(_config["limit"]) if _config["limit"] is not None else str(_DEFAULT_LIMIT),
            str(_config["refresh"]),
            _config["repo"],
        ],
        "error":      "",
        "validating": False,
    }

    trigger          = threading.Event()
    help_pause       = threading.Event()   # set = running; clear = paused (Help open)
    deep_pause       = threading.Event()   # set = running; clear = paused (deep search active)
    picker_pause     = threading.Event()   # set = running; clear = paused (F picker open)
    config_pause     = threading.Event()   # set = running; clear = paused (Config dialog open)
    already_cleaned     = set()
    already_normalised  = set()

    # Background fetcher — re-reads terminal size each cycle
    def fetcher():
        while True:
            # Pause while the Help overlay, picker, deep search, or config dialog is active.
            help_pause.wait()    # blocks until Help closes (event is set = running)
            picker_pause.wait()  # blocks while F picker is open (#746)
            deep_pause.wait()    # blocks while deep search is active
            config_pause.wait()  # blocks while Config dialog is open (#773)

            # Keep the notice until restart, even if a later fetch fails.
            try:
                if os.path.getmtime(__file__) != startup_mtime:
                    new_build = ""
                    try:
                        with open(__file__, "r", encoding="utf-8") as _fh:
                            _src = _fh.read()
                        _m = re.search(r'^BUILD\s*=\s*"([^"]+)"', _src, re.MULTILINE)
                        if _m:
                            new_build = _m.group(1)
                    except Exception:
                        pass
                    # #641: only show notice when the on-disk build differs from
                    # the running one — prevents false positive when file is
                    # touched without a BUILD bump.
                    if new_build and new_build != BUILD:
                        with lock:
                            state["new_version"] = new_build
            except OSError:
                pass  # An editor may briefly remove the file while replacing it.
            try:
                with lock:
                    include_closed = (
                        state["tab_mode"] in (TAB_CLOSED, TAB_ALL)
                        or (state["tab_mode"] == TAB_CUSTOM and "Done" in state.get("picker_statuses", set()))
                    )
                issues, err = fetch_issues(desired_count(), include_closed=include_closed)
                cleaned = strip_claimed_from_closed(issues, already_cleaned)
                normalise_titles(issues, already_normalised)
                if cleaned:
                    cleaned_set = set(cleaned)
                    for issue in issues:
                        if issue.get("number") in cleaned_set:
                            issue["labels"] = [
                                l for l in issue.get("labels", [])
                                if l["name"] != "claimed"
                            ]
                # #639: seed body cache from list results so deep search never
                # needs to re-fetch bodies that were already delivered by the
                # list API. Only write entries not already cached (preserves
                # any individually-fetched bodies from a previous deep search).
                for issue in issues:
                    num = issue.get("number")
                    if num is not None and num not in _body_cache:
                        _body_cache[num] = issue.get("body") or ""
                with lock:
                    state["issues"]         = issues
                    state["error"]          = err
                    state["loading"]        = False
                    state["last_refresh_t"] = time.time()
                    state["cleaned"]        = cleaned
            except Exception as exc:
                with lock:
                    state["error"]   = f"fetcher crashed: {exc}"
                    state["loading"] = False
            trigger.wait(_config["refresh"])
            trigger.clear()
            with lock:
                state["loading"] = True

    # Allow fetcher to run initially (all overlays closed on startup).
    help_pause.set()
    picker_pause.set()
    deep_pause.set()
    config_pause.set()
    threading.Thread(target=fetcher, daemon=True).start()

    # Picker working state (local to main loop — copied from state on open)
    picker_state = {"types": set(), "statuses": set(), "cursor_sec": 0, "cursor_idx": 0,
                    "active_preset": None}   # #817: name of currently-active preset, or None

    # Main loop
    while True:
        try:
            key = stdscr.getch()
        except Exception:
            key = -1

        with lock:
            filter_mode = state["filter_mode"]
            filter_text = state["filter_text"]
            deep_mode   = state["deep_mode"]

        if picker_open:
            # ── F picker overlay mode (#746, #817) ──
            type_items    = list(KNOWN_PREFIXES)   # 12 items
            stat_items    = ["Open", "Claimed", "Done"]
            preset_items  = PICKER_PRESETS          # list of (label, types, statuses)
            cur_sec    = picker_state["cursor_sec"]
            cur_idx    = picker_state["cursor_idx"]
            # sec_len: how many items in the current section
            if cur_sec == 0:
                sec_len = len(type_items)
            elif cur_sec == 1:
                sec_len = len(stat_items)
            else:
                sec_len = len(preset_items)
            COLS       = 3   # columns for Type and Status grids; Presets are single-column

            if key == 27:                               # ESC — cancel, no change
                picker_open = False
                picker_pause.set()
            elif key in (10, 13, curses.KEY_ENTER):    # ENTER — confirm
                with lock:
                    state["picker_types"]    = set(picker_state["types"])
                    state["picker_statuses"] = set(picker_state["statuses"])
                    state["picker_preset"]   = picker_state["active_preset"]   # #817
                    state["page"]            = 0   # reset page on picker change (#741)
                    # If selections cleared, exit Custom view; otherwise enter it
                    if not picker_state["types"] and not picker_state["statuses"]:
                        if state["tab_mode"] == TAB_CUSTOM:
                            state["tab_mode"] = TAB_READY
                    else:
                        state["tab_mode"] = TAB_CUSTOM
                picker_open = False
                picker_pause.set()
                with lock:
                    state["loading"] = True
                trigger.set()
            elif key == curses.KEY_UP:
                if cur_sec == 2:                        # Presets section (#817)
                    if cur_idx > 0:
                        picker_state["cursor_idx"] = cur_idx - 1
                    else:
                        # Move up to Status section
                        picker_state["cursor_sec"] = 1
                        picker_state["cursor_idx"] = 0
                else:
                    # Move cursor up: go to previous row (same column)
                    row_num = cur_idx // COLS
                    if row_num > 0:
                        picker_state["cursor_idx"] = cur_idx - COLS
                    elif cur_sec == 1:
                        # Wrap to Type section last row of that column
                        picker_state["cursor_sec"] = 0
                        last_row = (len(type_items) - 1) // COLS
                        new_col  = cur_idx % COLS
                        picker_state["cursor_idx"] = min(last_row * COLS + new_col, len(type_items) - 1)
            elif key == curses.KEY_DOWN:
                if cur_sec == 2:                        # Presets section (#817)
                    if cur_idx < len(preset_items) - 1:
                        picker_state["cursor_idx"] = cur_idx + 1
                else:
                    row_num  = cur_idx // COLS
                    max_row  = (sec_len - 1) // COLS
                    if row_num < max_row:
                        new_idx = min(cur_idx + COLS, sec_len - 1)
                        picker_state["cursor_idx"] = new_idx
                    elif cur_sec == 0:
                        # Advance to Status section
                        picker_state["cursor_sec"] = 1
                        new_col = cur_idx % COLS
                        picker_state["cursor_idx"] = min(new_col, len(stat_items) - 1)
                    elif cur_sec == 1 and preset_items:
                        # Advance to Presets section (#817)
                        picker_state["cursor_sec"] = 2
                        picker_state["cursor_idx"] = 0
            elif key == curses.KEY_LEFT:
                if cur_sec != 2 and cur_idx % COLS > 0:
                    picker_state["cursor_idx"] = cur_idx - 1
            elif key == curses.KEY_RIGHT:
                if cur_sec != 2 and cur_idx % COLS < COLS - 1 and cur_idx + 1 < sec_len:
                    picker_state["cursor_idx"] = cur_idx + 1
            elif key == ord(' '):                       # SPACE — toggle / apply preset
                if cur_sec == 2:                        # Presets section (#817)
                    label, ptypes, pstats = preset_items[cur_idx]
                    if picker_state["active_preset"] == label:
                        # Deselect: clear everything
                        picker_state["types"]         = set()
                        picker_state["statuses"]      = set()
                        picker_state["active_preset"] = None
                    else:
                        # Apply preset
                        picker_state["types"]         = set(ptypes)
                        picker_state["statuses"]      = set(pstats)
                        picker_state["active_preset"] = label
                elif cur_sec == 0:
                    item = type_items[cur_idx]
                    if item in picker_state["types"]:
                        picker_state["types"].discard(item)
                    else:
                        picker_state["types"].add(item)
                    picker_state["active_preset"] = None   # manual edit clears preset (#817)
                else:
                    item = stat_items[cur_idx]
                    if item in picker_state["statuses"]:
                        picker_state["statuses"].discard(item)
                    else:
                        picker_state["statuses"].add(item)
                    picker_state["active_preset"] = None   # manual edit clears preset (#817)
            elif key in (ord('a'), ord('A')):           # A — select all in section
                if cur_sec == 0:
                    picker_state["types"] = set(type_items)
                    picker_state["active_preset"] = None
                elif cur_sec == 1:
                    picker_state["statuses"] = set(stat_items)
                    picker_state["active_preset"] = None
            elif key in (ord('n'), ord('N')):           # N — deselect all in section
                if cur_sec == 0:
                    picker_state["types"] = set()
                    picker_state["active_preset"] = None
                elif cur_sec == 1:
                    picker_state["statuses"] = set()
                    picker_state["active_preset"] = None
            # Ignore other keys in picker mode
        elif type_picker_open:
            # ── Bulk rename type picker (#753) ──
            items = list(KNOWN_PREFIXES)
            COLS  = 4
            if key == 27:                               # ESC — cancel
                type_picker_open = False
            elif key in (10, 13, curses.KEY_ENTER):    # ENTER — confirm
                new_prefix = items[type_picker_cursor]
                type_picker_open = False
                with lock:
                    sel         = set(state["selected_nums"])
                    issues_snap = list(state["issues"])
                threading.Thread(
                    target=bulk_rename_type,
                    args=(sel, new_prefix, issues_snap, state, lock, trigger),
                    daemon=True,
                ).start()
            elif key == curses.KEY_UP:
                type_picker_cursor = max(0, type_picker_cursor - COLS)
            elif key == curses.KEY_DOWN:
                type_picker_cursor = min(len(items) - 1, type_picker_cursor + COLS)
            elif key == curses.KEY_LEFT:
                if type_picker_cursor % COLS > 0:
                    type_picker_cursor -= 1
            elif key == curses.KEY_RIGHT:
                if type_picker_cursor % COLS < COLS - 1 and type_picker_cursor + 1 < len(items):
                    type_picker_cursor += 1
            # Ignore other keys while type picker is open
        elif config_open:
            # ── Config dialog input mode (#773) ──
            fi   = config_state["field_idx"]
            if key == 27:                               # ESC — cancel
                config_open = False
                config_pause.set()
            elif key in (10, 13, curses.KEY_ENTER):    # ENTER — validate and confirm
                # Parse numeric fields
                try:
                    new_limit = int(config_state["buffers"][0])
                    new_limit = max(MIN_ISSUES, min(MAX_ISSUES, new_limit))
                except ValueError:
                    config_state["error"] = f"Issues to fetch must be an integer (10\u2013{MAX_ISSUES})."
                    goto_next = False
                else:
                    try:
                        new_refresh = int(config_state["buffers"][1])
                        new_refresh = max(10, min(300, new_refresh))
                    except ValueError:
                        config_state["error"] = "Refresh interval must be an integer (10\u2013300)."
                        goto_next = False
                    else:
                        new_repo = config_state["buffers"][2].strip()
                        if not new_repo:
                            config_state["error"] = "Repository must not be empty."
                        elif new_repo != _config["repo"]:
                            # Validate new repo
                            config_state["validating"] = True
                            err = validate_repo(new_repo)
                            config_state["validating"] = False
                            if err:
                                config_state["error"] = err
                            else:
                                config_state["error"] = ""
                                _config["repo"]    = new_repo
                                _config["limit"]   = new_limit
                                _config["refresh"] = new_refresh
                                config_state["buffers"][0] = str(new_limit)
                                config_state["buffers"][1] = str(new_refresh)
                                config_open = False
                                config_pause.set()
                                with lock:
                                    state["loading"] = True
                                trigger.set()
                        else:
                            config_state["error"] = ""
                            _config["limit"]   = new_limit
                            _config["refresh"] = new_refresh
                            config_open = False
                            config_pause.set()
                            with lock:
                                state["loading"] = True
                            trigger.set()
            elif key == curses.KEY_UP:
                config_state["field_idx"] = (fi - 1) % 3
                config_state["clear_on_type"] = True
                config_state["error"] = ""
            elif key == curses.KEY_DOWN:
                config_state["field_idx"] = (fi + 1) % 3
                config_state["clear_on_type"] = True
                config_state["error"] = ""
            elif key in (ord('+'), ord('=')) and fi < 2:   # increment numeric field (#785)
                _lo, _hi = (MIN_ISSUES, MAX_ISSUES) if fi == 0 else (10, 300)
                try:
                    _v = int(config_state["buffers"][fi])
                    config_state["buffers"][fi] = str(max(_lo, min(_hi, _v + 1)))
                except ValueError:
                    config_state["buffers"][fi] = str(_lo)
                config_state["clear_on_type"] = False
            elif key in (ord('-'),) and fi < 2:            # decrement numeric field (#785)
                _lo, _hi = (MIN_ISSUES, MAX_ISSUES) if fi == 0 else (10, 300)
                try:
                    _v = int(config_state["buffers"][fi])
                    config_state["buffers"][fi] = str(max(_lo, min(_hi, _v - 1)))
                except ValueError:
                    config_state["buffers"][fi] = str(_lo)
                config_state["clear_on_type"] = False
            elif key == curses.KEY_RIGHT and fi < 2:       # → increment numeric field (#803, #845)
                _lo, _hi  = (MIN_ISSUES, MAX_ISSUES) if fi == 0 else (10, 300)
                _step = 10 if fi == 0 else 5               # step 10 for limit, 5 for refresh (#845)
                try:
                    _v = int(config_state["buffers"][fi])
                    config_state["buffers"][fi] = str(max(_lo, min(_hi, _v + _step)))
                except ValueError:
                    config_state["buffers"][fi] = str(_lo)
                config_state["clear_on_type"] = False
            elif key == curses.KEY_LEFT and fi < 2:        # ← decrement numeric field (#803, #845)
                _lo, _hi  = (MIN_ISSUES, MAX_ISSUES) if fi == 0 else (10, 300)
                _step = 10 if fi == 0 else 5               # step 10 for limit, 5 for refresh (#845)
                try:
                    _v = int(config_state["buffers"][fi])
                    config_state["buffers"][fi] = str(max(_lo, min(_hi, _v - _step)))
                except ValueError:
                    config_state["buffers"][fi] = str(_lo)
                config_state["clear_on_type"] = False
            elif key in (curses.KEY_BACKSPACE, 127, 8):
                config_state["clear_on_type"] = False
                if config_state["buffers"][fi]:
                    config_state["buffers"][fi] = config_state["buffers"][fi][:-1]
            elif 32 <= key <= 126:
                if fi < 2 and not chr(key).isdigit():   # numeric fields: digits only (#851)
                    pass
                else:
                    if config_state.get("clear_on_type") and fi < 2:   # auto-clear on first digit
                        config_state["buffers"][fi] = ""
                    config_state["clear_on_type"] = False
                    config_state["buffers"][fi] += chr(key)
            # Ignore other keys in config mode
        elif help_open:
            # ── Help overlay mode ──
            if key in (27, ord('h'), ord('H')):        # ESC or H — close
                help_open     = False
                help_scroll   = 0
                builds_scroll = 0
                help_pause.set()                        # resume auto-refresh
            elif key == curses.KEY_DOWN:                 # ↓ — scroll content down (#796, #801)
                if help_tab == 0:
                    help_scroll += 1                    # clamped in draw_help
                elif help_tab == 1:
                    builds_scroll += 1                  # clamped in draw_help
            elif key == curses.KEY_UP:                   # ↑ — scroll content up (#796, #801)
                if help_tab == 0:
                    help_scroll = max(0, help_scroll - 1)
                elif help_tab == 1:
                    builds_scroll = max(0, builds_scroll - 1)
            elif key == curses.KEY_LEFT:                 # ← — previous tab (wraps)
                help_tab      = (help_tab - 1) % 4
                help_scroll   = 0
                builds_scroll = 0
            elif key == curses.KEY_RIGHT:                # → — next tab (wraps)
                help_tab      = (help_tab + 1) % 4
                help_scroll   = 0
                builds_scroll = 0
            elif key == ord('1'):                        # 1 — Controls tab
                help_tab      = 0
                help_scroll   = 0
                builds_scroll = 0
            elif key == ord('2'):                        # 2 — Builds tab
                help_tab      = 1
                help_scroll   = 0
                builds_scroll = 0
            elif key == ord('3'):                        # 3 — Status & Prefixes tab
                help_tab      = 2
                help_scroll   = 0
                builds_scroll = 0
            elif key == ord('4'):                        # 4 — Parameters tab
                help_tab      = 3
                help_scroll   = 0
                builds_scroll = 0
            # Ignore other keys while Help is open
        elif deep_mode:
            # ── Deep search input mode ──
            if key == 27:                              # ESC — clear and exit deep mode
                with lock:
                    state["deep_mode"]    = False
                    state["deep_text"]    = ""
                    state["deep_active"]  = False
                    state["deep_results"] = None
                deep_pause.set()                       # resume auto-refresh
            elif key in (10, 13, curses.KEY_ENTER):   # ENTER — run the search
                with lock:
                    query = state["deep_text"]
                if not query.strip():
                    # Empty query — clear and exit
                    with lock:
                        state["deep_mode"]    = False
                        state["deep_active"]  = False
                        state["deep_results"] = None
                    deep_pause.set()
                else:
                    # Exit typing mode; run search in background thread
                    with lock:
                        state["deep_mode"] = False
                    # Snapshot the current issues list
                    with lock:
                        all_issues     = list(state["issues"])
                        tab_mode_snap  = state["tab_mode"]

                    def run_deep_search(q, issues_snap):
                        required, any_of = parse_deep_query(q)

                        # Determine which issue numbers need body fetching
                        with lock:
                            to_fetch = [
                                i.get("number") for i in issues_snap
                                if i.get("number") not in _body_cache
                            ]

                        total = len(to_fetch)
                        done  = [0]   # mutable for inner scope

                        def fetch_one(num):
                            body = fetch_body(num)
                            _body_cache[num] = body
                            done[0] += 1
                            with lock:
                                state["deep_fetching"] = (
                                    f"Fetching bodies… {done[0]}/{total}"
                                )

                        if to_fetch:
                            with lock:
                                state["deep_fetching"] = f"Fetching bodies… 0/{total}"
                            import concurrent.futures
                            with concurrent.futures.ThreadPoolExecutor(max_workers=8) as ex:
                                list(ex.map(fetch_one, to_fetch))

                        with lock:
                            state["deep_fetching"] = ""

                        # Apply query to all issues using title + body
                        matches = []
                        for issue in issues_snap:
                            num   = issue.get("number", 0)
                            title = issue.get("title", "")
                            body  = _body_cache.get(num, "")
                            text  = title + " " + body
                            if matches_deep(text, required, any_of):
                                matches.append(issue)

                        with lock:
                            state["deep_active"]  = True
                            state["deep_results"] = matches
                            state["deep_text"]    = q

                    threading.Thread(
                        target=run_deep_search,
                        args=(query, all_issues),
                        daemon=True,
                    ).start()

            elif key in (curses.KEY_BACKSPACE, 127, 8):  # Backspace
                with lock:
                    state["deep_text"] = state["deep_text"][:-1]
            elif 32 <= key <= 126:               # printable ASCII
                with lock:
                    state["deep_text"] += chr(key)
            # Ignore other keys while in deep mode
        elif filter_mode:
            # ── Filter input mode ──
            if key == 27:                        # ESC — clear filter and exit
                with lock:
                    state["filter_mode"] = False
                    state["filter_text"] = ""
            elif key in (10, 13, curses.KEY_ENTER):  # Enter — confirm and exit
                with lock:
                    state["filter_mode"] = False
            elif key in (curses.KEY_BACKSPACE, 127, 8):  # Backspace
                with lock:
                    state["filter_text"] = state["filter_text"][:-1]
            elif 32 <= key <= 126:               # printable ASCII
                with lock:
                    state["filter_text"] += chr(key)
            # Ignore other keys while in filter mode
        else:
            # ── Normal mode ──
            if key in (ord('q'), ord('Q')):
                break
            elif key == 27:                          # ESC — clear filter / deep search / selection (#742)
                with lock:
                    if state["deep_active"]:
                        state["deep_active"]  = False
                        state["deep_results"] = None
                        state["deep_text"]    = ""
                        deep_pause.set()             # resume auto-refresh
                    elif state["filter_text"]:
                        state["filter_text"] = ""
                    elif state["selected_nums"]:
                        state["selected_nums"] = set()
                        state["cursor_idx"]    = -1
            elif key in (ord('h'), ord('H')):        # H — open Help on Controls tab
                help_open   = True
                help_tab    = 0
                help_scroll = 0
                help_pause.clear()                   # pause auto-refresh
            elif key in (ord('p'), ord('P')):        # P — open Preferences dialog (#787)
                config_state = {
                    "field_idx":    0,
                    "clear_on_type": True,
                    "buffers":    [
                        str(_config["limit"]) if _config["limit"] is not None else str(_DEFAULT_LIMIT),
                        str(_config["refresh"]),
                        _config["repo"],
                    ],
                    "error":      "",
                    "validating": False,
                }
                config_open = True
                config_pause.clear()                 # pause auto-refresh
            elif key in (ord('f'), ord('F')):        # F — open filter picker (#746)
                with lock:
                    cur_types    = set(state["picker_types"])
                    cur_statuses = set(state["picker_statuses"])
                    cur_preset   = state.get("picker_preset")   # #817
                picker_state = {
                    "types":         cur_types,
                    "statuses":      cur_statuses,
                    "cursor_sec":    0,
                    "cursor_idx":    0,
                    "active_preset": cur_preset,   # #817
                }
                picker_open = True
                picker_pause.clear()                 # pause auto-refresh while picker open
            elif key in (ord('s'), ord('S')):            # S — enter search/filter mode (#745)
                with lock:
                    state["filter_mode"]   = True
                    state["selected_nums"] = set()   # clear selection on search change (#742)
                    state["cursor_idx"]    = -1
                    state["page"]          = 0       # reset page on search change (#741)
            elif key in (ord('c'), ord('C')):        # C — close selected / copy visible (#753/#643)
                with lock:
                    snap_now = dict(state)
                sel_now = snap_now.get("selected_nums", set())
                if sel_now:
                    # Bulk close selected tickets (#753)
                    with lock:
                        sel = set(state["selected_nums"])
                    threading.Thread(
                        target=bulk_close_issues,
                        args=(sel, state, lock, trigger),
                        daemon=True,
                    ).start()
                else:
                    # No selection — copy visible list to clipboard (#643)
                    visible = list(snap_now["issues"])
                    tab_now = snap_now["tab_mode"]
                    if tab_now == TAB_READY:
                        visible = [
                            i for i in visible
                            if i.get("state") == "open"
                            and not any([is_idea(i), is_disc(i), is_hold(i), is_research(i),
                                         is_epic(i), is_docs(i), is_blocked(i)])
                            and not has_hold_label(i)
                            and not has_blocked_external_label(i)
                            and not has_needs_review_label(i)
                            and not is_claimed(i)   # exclude in-progress tickets from clipboard copy
                        ]
                    elif tab_now == TAB_WAITING:
                        visible = [
                            i for i in visible
                            if i.get("state") == "open" and not is_claimed(i)
                            and (is_hold(i) or is_blocked(i) or is_disc(i) or is_research(i)
                                 or is_epic(i) or is_idea(i) or is_docs(i)
                                 or has_hold_label(i) or has_blocked_external_label(i)
                                 or has_needs_review_label(i))
                        ]
                    elif tab_now == TAB_ACTIVE:
                        visible = [i for i in visible if i.get("state") == "open" and is_claimed(i)]
                    elif tab_now == TAB_CLOSED:
                        visible = [i for i in visible if i.get("state") == "closed"]
                    if snap_now.get("deep_active") and snap_now.get("deep_results") is not None:
                        deep_nums = {i.get("number") for i in snap_now["deep_results"]}
                        visible = [i for i in visible if i.get("number") in deep_nums]
                    visible = sort_issues(apply_filter(visible, snap_now.get("filter_text", "")))
                    nums = [f"#{i['number']}" for i in visible if i.get("number")]
                    csv_text = ", ".join(nums)
                    if nums:
                        ok = copy_to_clipboard(csv_text)
                        with lock:
                            if ok:
                                n = len(nums)
                                state["message"]      = f"  \u2713  Copied {n} ticket{'s' if n != 1 else ''} to clipboard"
                                state["message_time"] = time.time()
                            else:
                                state["message"]      = "  \u26a0  Clipboard unavailable (pbcopy / xclip / xsel not found)"
                                state["message_time"] = time.time()
            elif key in (ord('o'), ord('O')):        # O — open selected tickets (#753)
                with lock:
                    sel_now = set(state["selected_nums"])
                    issues_snap = list(state["issues"])
                if sel_now:
                    threading.Thread(
                        target=bulk_open_issues,
                        args=(sel_now, issues_snap, state, lock, trigger),
                        daemon=True,
                    ).start()
            elif key in (ord('t'), ord('T')):        # T — open type picker for selected tickets (#753)
                with lock:
                    sel_now = set(state["selected_nums"])
                if sel_now:
                    type_picker_open   = True
                    type_picker_cursor = 0
            elif key in (ord('e'), ord('E')):        # E — epic cleanup: close eligible epics (#898)
                with lock:
                    sel_now     = set(state["selected_nums"])
                    issues_snap = list(state["issues"])
                    cur_idx     = state["cursor_idx"]
                    pg          = state["page"]
                    _tab        = state["tab_mode"]
                    _pt         = state["picker_types"]
                    _ps         = state["picker_statuses"]
                    _da         = state["deep_active"]
                    _dr         = state["deep_results"]
                    _ft         = state["filter_text"]
                target_epics = set()
                if sel_now:
                    # Use selection only when every selected issue is an epic
                    sel_all_epics = all(
                        next((i for i in issues_snap if i.get("number") == n), {})
                        .get("title", "").lower().startswith("epic:")
                        for n in sel_now
                    )
                    if sel_all_epics:
                        target_epics = set(sel_now)
                if not target_epics and cur_idx >= 0:
                    # No eligible selection — try the cursor issue
                    if _tab == TAB_READY:
                        _disp = [i for i in issues_snap if is_eligible_ready(i)]
                    elif _tab == TAB_WAITING:
                        _disp = [
                            i for i in issues_snap
                            if i.get("state") == "open" and not is_claimed(i)
                            and (is_hold(i) or is_blocked(i) or is_disc(i) or is_research(i)
                                 or is_epic(i) or is_idea(i) or is_docs(i)
                                 or has_hold_label(i) or has_blocked_external_label(i)
                                 or has_needs_review_label(i))
                        ]
                    elif _tab == TAB_ACTIVE:
                        _disp = [i for i in issues_snap if i.get("state") == "open" and is_claimed(i)]
                    elif _tab == TAB_CLOSED:
                        _disp = [i for i in issues_snap if i.get("state") == "closed"]
                    elif _tab == TAB_EPICS:
                        _disp = [i for i in issues_snap if i.get("state") == "open" and is_epic(i)]
                    elif _tab == TAB_CUSTOM and (_pt or _ps):
                        _disp = []
                        for _i in issues_snap:
                            _itype  = issue_type(_i)
                            _istate = _i.get("state", "")
                            _ilbls  = [l["name"] for l in _i.get("labels", [])]
                            _ils    = "Done" if _istate == "closed" else ("Claimed" if "claimed" in _ilbls else "Open")
                            if (not _pt or _itype in _pt) and (not _ps or _ils in _ps):
                                _disp.append(_i)
                    else:
                        _disp = list(issues_snap)
                    if _da and _dr is not None:
                        _dns  = {i.get("number") for i in _dr}
                        _disp = [i for i in _disp if i.get("number") in _dns]
                    _disp = sort_issues(apply_filter(_disp, _ft))
                    try:
                        _term_h = os.get_terminal_size().lines
                    except OSError:
                        _term_h = 24
                    _page_size  = max(1, _term_h - HEADER_ROWS - FOOTER_ROWS)
                    _actual_idx = pg * _page_size + cur_idx
                    if 0 <= _actual_idx < len(_disp):
                        _cursor_issue = _disp[_actual_idx]
                        if is_epic(_cursor_issue):
                            target_epics = {_cursor_issue.get("number")}
                if target_epics:
                    threading.Thread(
                        target=epic_cleanup,
                        args=(target_epics, issues_snap, state, lock, trigger),
                        daemon=True,
                    ).start()
                else:
                    with lock:
                        state["message"]      = "  \u2014  No epic target \u2014 move cursor onto an epic: ticket or select only epic: tickets"
                        state["message_time"] = time.time()
            elif key == ord('/'):                    # / — enter deep search mode
                with lock:
                    state["deep_mode"]     = True
                    state["deep_text"]     = ""
                    state["deep_active"]   = False
                    state["deep_results"]  = None
                    state["selected_nums"] = set()   # clear selection on deep search change (#742)
                    state["cursor_idx"]    = -1
                    state["page"]          = 0       # reset page on deep search change (#741)
                deep_pause.clear()                   # pause auto-refresh while in deep mode
            elif key == ord('\t'):
                with lock:
                    # TAB_COUNT is 7 when picker has selections (Custom view available)
                    _has_custom = bool(state["picker_types"] or state["picker_statuses"])
                    _tab_count  = TAB_COUNT_CUSTOM if _has_custom else TAB_COUNT_BASE
                    state["tab_mode"]      = (state["tab_mode"] + 1) % _tab_count
                    state["cursor_idx"]    = -1   # reset cursor on view change (#742)
                    state["selected_nums"] = set()
                    state["page"]          = 0    # reset page on view change (#741)
                    state["loading"]       = True
                trigger.set()
            elif key in (ord('r'), ord('R')):             # R — force refresh (#742)
                with lock:
                    state["loading"] = True
                trigger.set()
            elif key == ord(' '):                         # SPACE — toggle selection (#742)
                with lock:
                    cur  = state["cursor_idx"]
                    _pg  = state["page"]
                    _vis = state["issues"]
                    # Reproduce display_issues to find the issue at cursor
                    _tab = state["tab_mode"]
                    _pt  = state["picker_types"]
                    _ps  = state["picker_statuses"]
                    _da  = state["deep_active"]
                    _dr  = state["deep_results"]
                    _ft  = state["filter_text"]
                if cur >= 0:
                    with lock:
                        _all = list(state["issues"])
                    if _tab == TAB_READY:
                        _vis2 = [i for i in _all if is_eligible_ready(i)]
                    elif _tab == TAB_WAITING:
                        _vis2 = [
                            i for i in _all
                            if i.get("state") == "open" and not is_claimed(i)
                            and (is_hold(i) or is_blocked(i) or is_disc(i) or is_research(i)
                                 or is_epic(i) or is_idea(i) or is_docs(i)
                                 or has_hold_label(i) or has_blocked_external_label(i)
                                 or has_needs_review_label(i))
                        ]
                    elif _tab == TAB_ACTIVE:
                        _vis2 = [i for i in _all if i.get("state") == "open" and is_claimed(i)]
                    elif _tab == TAB_CLOSED:
                        _vis2 = [i for i in _all if i.get("state") == "closed"]
                    elif _tab == TAB_CUSTOM and (_pt or _ps):
                        _vis2 = []
                        for i in _all:
                            _itype = issue_type(i); _istate = i.get("state","")
                            _ilbls = [l["name"] for l in i.get("labels",[])]
                            _ils   = "Done" if _istate=="closed" else ("Claimed" if "claimed" in _ilbls else "Open")
                            if (not _pt or _itype in _pt) and (not _ps or _ils in _ps):
                                _vis2.append(i)
                    else:
                        _vis2 = list(_all)
                    if _da and _dr is not None:
                        _dns = {i.get("number") for i in _dr}
                        _vis2 = [i for i in _vis2 if i.get("number") in _dns]
                    _vis2 = sort_issues(apply_filter(_vis2, _ft))
                    # Apply page offset so SPACE selects the correct row on page 2+ (#758)
                    try:
                        _term_h = os.get_terminal_size().lines
                    except OSError:
                        _term_h = 24
                    _page_size   = max(1, _term_h - HEADER_ROWS - FOOTER_ROWS)
                    _actual_idx  = _pg * _page_size + cur
                    if 0 <= _actual_idx < len(_vis2):
                        num_at_cursor = _vis2[_actual_idx].get("number")
                        with lock:
                            if num_at_cursor in state["selected_nums"]:
                                state["selected_nums"].discard(num_at_cursor)
                            else:
                                state["selected_nums"].add(num_at_cursor)
            elif key == curses.KEY_UP:                    # ↑ — cursor up / prev page (#741/#742)
                with lock:
                    cur      = state["cursor_idx"]
                    pg       = state["page"]
                if cur > 0:
                    with lock:
                        state["cursor_idx"] = cur - 1
                elif cur == 0 and pg > 0:
                    # At first row of a page > 0 — go to previous page, cursor to last row
                    with lock:
                        state["page"]       = pg - 1
                        state["cursor_idx"] = -1   # will be set to last row on next tick
                        state["selected_nums"] = set()
                else:
                    with lock:
                        if cur < 0:
                            state["cursor_idx"] = 0
            elif key == curses.KEY_DOWN:                  # ↓ — cursor down / next page (#741/#742)
                with lock:
                    cur = state["cursor_idx"]
                    pg  = state["page"]
                # We need to know page_size to decide if we wrap to next page.
                # Approximate: use terminal height minus chrome.
                try:
                    term_h = os.get_terminal_size().lines
                except OSError:
                    term_h = 24
                _ps = max(1, term_h - HEADER_ROWS - FOOTER_ROWS)
                new_cur = cur + 1 if cur >= 0 else 0
                if new_cur >= _ps:
                    # At last row of page — advance to next page if one exists
                    # (draw() will determine if next page has content)
                    with lock:
                        state["page"]          = pg + 1
                        state["cursor_idx"]    = 0
                        state["selected_nums"] = set()
                else:
                    with lock:
                        state["cursor_idx"] = new_cur
            elif key in (curses.KEY_NPAGE, ord('>')):     # PgDn or > — next page (#741)
                with lock:
                    state["page"]          = state["page"] + 1
                    state["cursor_idx"]    = 0
                    state["selected_nums"] = set()
            elif key in (curses.KEY_PPAGE, ord('<')):     # PgUp or < — previous page (#741)
                with lock:
                    new_pg = max(0, state["page"] - 1)
                    state["page"]          = new_pg
                    state["cursor_idx"]    = 0
                    state["selected_nums"] = set()
            elif key == curses.KEY_RESIZE:
                with lock:
                    state["loading"] = True
                trigger.set()

        # Auto-clear transient status messages after 10 seconds (#656)
        with lock:
            if state["message"] and state["message_time"] and time.time() - state["message_time"] > 10:
                state["message"]      = ""
                state["message_time"] = 0.0
            snap = dict(state)

        # #644: only one draw per tick — overlays and main view are mutually exclusive.
        if picker_open:
            draw_picker(stdscr, picker_state)
        elif type_picker_open:
            draw_type_picker(stdscr, type_picker_cursor)
        elif config_open:
            draw_config(stdscr, config_state)
        elif help_open:
            draw_help(stdscr, help_tab, help_scroll, builds_scroll)
        else:
            draw(
                stdscr,
                snap["issues"],
                snap["error"],
                snap["loading"],
                snap["last_refresh_t"],
                snap,
            )

        time.sleep(0.1)   # ~10 fps


if __name__ == "__main__":
    curses.wrapper(main)
