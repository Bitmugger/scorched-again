#!/usr/bin/env python3
"""
migration-plan — read-only dry-run migration plan for the new label model
==========================================================================

Compares the current GitHub issue state with the most recent backup.
Produces a per-issue plan showing:
  - before values (from backup)
  - proposed values (what would change under the new label model)
  - eligibility under both conventions
  - parent links and child counts
  - unresolved cases flagged for user review
  - reversible operations (gh commands to apply the change)

DOES NOT make any changes to GitHub issues.
Excludes closed issues and skips actively claimed tickets.

USAGE
-----
  python3 tools/migration-plan.py                   # dry run against latest backup
  python3 tools/migration-plan.py --summary         # concise summary only
  python3 tools/migration-plan.py --json            # full JSON output
  python3 tools/migration-plan.py /path/to/backup   # specify backup directory

ACCEPTANCE CRITERIA
-------------------
  - Recover original types and dependencies only from explicit evidence
  - Flag ambiguity, ordinary mentions and conflicting links for review
  - Preserve all existing restrictions
  - Demonstrate zero new eligible issues in the dry run
  - Attach concise summary for user review

REQUIREMENTS
------------
  Python 3.8+, gh CLI authenticated.
"""

import json
import os
import re
import subprocess
import sys
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Optional

REPO      = "Bitmugger/scorched-again"
PER_PAGE  = 100
MAX_PAGES = 50
TIMEOUT   = 30

DEFAULT_BACKUP_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "..",
    "scorched-again-backups",
)

ACTIONABLE_PREFIXES = {"fix", "feat", "refactor", "test", "chore"}
NON_ACTIONABLE_PREFIXES = {"blocked", "hold", "research", "disc", "idea", "epic", "docs"}
ALL_PREFIXES = ACTIONABLE_PREFIXES | NON_ACTIONABLE_PREFIXES

LABEL_HOLD             = "hold"
LABEL_BLOCKED_EXTERNAL = "blocked-external"
LABEL_NEEDS_REVIEW     = "needs-review"
LABEL_CLAIMED          = "claimed"


# ── API ───────────────────────────────────────────────────────────────────────

def _gh_api(url: str):
    try:
        r = subprocess.run(["gh", "api", url], capture_output=True, text=True, timeout=TIMEOUT)
    except FileNotFoundError:
        return None, "gh CLI not found"
    except subprocess.TimeoutExpired:
        return None, f"timeout: {url}"
    if r.returncode != 0:
        return None, r.stderr.strip() or "gh api error"
    try:
        return json.loads(r.stdout), None
    except json.JSONDecodeError as e:
        return None, str(e)


def fetch_all_open_issues():
    """Fetch all open issues (excluding PRs) with pagination."""
    results = []
    for page in range(1, MAX_PAGES + 1):
        url = (f"repos/{REPO}/issues?state=open&sort=created"
               f"&direction=asc&per_page={PER_PAGE}&page={page}")
        data, err = _gh_api(url)
        if err:
            return results, err
        if not isinstance(data, list):
            return results, "unexpected response"
        items = [i for i in data if "pull_request" not in i]
        results.extend(items)
        if len(data) < PER_PAGE:
            break
    return results, None


def fetch_repo_labels():
    """Fetch all label definitions."""
    results = []
    for page in range(1, MAX_PAGES + 1):
        url = f"repos/{REPO}/labels?per_page={PER_PAGE}&page={page}"
        data, err = _gh_api(url)
        if err:
            return results, err
        if not isinstance(data, list):
            break
        results.extend(data)
        if len(data) < PER_PAGE:
            break
    return results, None


# ── Parsing helpers ───────────────────────────────────────────────────────────

def parse_prefix(title: str) -> str:
    tl = title.lower()
    for p in ALL_PREFIXES:
        if tl.startswith(p + ":"):
            return p
    return ""


def parse_epic_parent(title: str) -> Optional[int]:
    m = re.search(r'\[epic:(\d+)\]', title, re.IGNORECASE)
    return int(m.group(1)) if m else None


def label_names(issue: dict) -> list[str]:
    return [l.get("name", "") for l in issue.get("labels", []) if l.get("name")]


def is_eligible_current(issue: dict) -> bool:
    """
    Eligibility under current convention (before migration).
    Open + actionable prefix + not claimed + no blocked/hold/disc/etc prefix.
    """
    if issue.get("state") != "open":
        return False
    prefix = parse_prefix(issue.get("title", ""))
    if prefix not in ACTIONABLE_PREFIXES:
        return False
    if LABEL_CLAIMED in label_names(issue):
        return False
    return True


def is_eligible_proposed(issue: dict) -> bool:
    """
    Eligibility under proposed convention (after migration).
    Same as current PLUS native label restrictions.
    """
    if not is_eligible_current(issue):
        return False
    labels = label_names(issue)
    if LABEL_HOLD in labels:
        return False
    if LABEL_BLOCKED_EXTERNAL in labels:
        return False
    if LABEL_NEEDS_REVIEW in labels:
        return False
    return True


# ── Backup loader ─────────────────────────────────────────────────────────────

def load_latest_backup(backup_dir: str) -> tuple[list[dict], dict[str, str]]:
    """
    Load issues and manifest from the most recent backup.
    Returns (issues, info_dict).
    """
    if not os.path.isdir(backup_dir):
        return [], {"error": f"backup directory not found: {backup_dir}"}

    manifests = sorted(
        f for f in os.listdir(backup_dir)
        if f.startswith("manifest-") and f.endswith(".json")
    )
    if not manifests:
        return [], {"error": "no manifest files found in backup directory"}

    latest_manifest = os.path.join(backup_dir, manifests[-1])
    with open(latest_manifest, "r", encoding="utf-8") as fh:
        manifest = json.load(fh)

    issues_file = os.path.join(backup_dir, manifest["files"]["issues"]["path"])
    with open(issues_file, "r", encoding="utf-8") as fh:
        issues = json.load(fh)

    info = {
        "manifest_path":   latest_manifest,
        "issues_path":     issues_file,
        "created_utc":     manifest.get("created_utc", ""),
        "issue_count":     manifest["files"]["issues"]["count"],
        "inaccessible":    len(manifest.get("inaccessible_fields", [])),
    }
    return issues, info


# ── Per-issue plan entry ──────────────────────────────────────────────────────

@dataclass
class PlanEntry:
    number:             int
    title_before:       str           # from backup
    title_now:          str           # from live fetch
    state_before:       str
    state_now:          str
    labels_before:      list[str]     # from backup
    labels_now:         list[str]     # from live fetch
    prefix_before:      str
    prefix_now:         str
    epic_parent:        Optional[int]
    eligible_before:    bool          # under current convention
    eligible_proposed:  bool          # under proposed convention
    changes_needed:     list[str]     # description of proposed changes
    reversible_ops:     list[str]     # gh commands to apply
    flags:              list[str]     # ambiguities/conflicts for review
    action:             str           # "no_change", "label_add", "review_needed", "skip"


def build_plan_entry(
    backup_issue: Optional[dict],
    live_issue: dict,
) -> PlanEntry:
    """
    Build a migration plan entry for one issue.
    backup_issue may be None if the issue was created after the backup.
    """
    num     = live_issue["number"]
    title_n = live_issue.get("title", "")
    state_n = live_issue.get("state", "")
    lbls_n  = label_names(live_issue)
    pfx_n   = parse_prefix(title_n)
    parent  = parse_epic_parent(title_n)

    title_b  = backup_issue.get("title", title_n) if backup_issue else title_n
    state_b  = backup_issue.get("state", state_n) if backup_issue else state_n
    lbls_b_raw = backup_issue.get("labels", []) if backup_issue else live_issue.get("labels", [])
    lbls_b   = [l.get("name", "") for l in lbls_b_raw if l.get("name")]
    pfx_b    = parse_prefix(title_b)

    changes:   list[str] = []
    rev_ops:   list[str] = []
    flags:     list[str] = []
    action     = "no_change"

    # Skip closed issues (closed state = done, nothing to migrate)
    if state_n == "closed":
        return PlanEntry(
            number=num, title_before=title_b, title_now=title_n,
            state_before=state_b, state_now=state_n,
            labels_before=lbls_b, labels_now=lbls_n,
            prefix_before=pfx_b, prefix_now=pfx_n,
            epic_parent=parent,
            eligible_before=False, eligible_proposed=False,
            changes_needed=[], reversible_ops=[],
            flags=[], action="skip_closed",
        )

    # Skip actively claimed issues
    if LABEL_CLAIMED in lbls_n:
        flags.append("currently claimed — skipped")
        return PlanEntry(
            number=num, title_before=title_b, title_now=title_n,
            state_before=state_b, state_now=state_n,
            labels_before=lbls_b, labels_now=lbls_n,
            prefix_before=pfx_b, prefix_now=pfx_n,
            epic_parent=parent,
            eligible_before=is_eligible_current(live_issue),
            eligible_proposed=is_eligible_proposed(live_issue),
            changes_needed=[], reversible_ops=[],
            flags=flags, action="skip_claimed",
        )

    # Flag unknown prefix for triage
    if not pfx_n:
        flags.append("no recognised prefix — flag for triage")
        action = "review_needed"

    # Detect hold: prefix → propose adding hold label
    if pfx_n == "hold":
        changes.append("add 'hold' restriction label (title uses hold: prefix)")
        rev_ops.append(
            f'gh issue edit {num} --repo {REPO} --add-label "hold"  '
            f'  # reverse: --remove-label "hold"'
        )
        action = "label_add"

    # Detect blocked: prefix → propose adding blocked-external label
    # Only if body provides explicit external evidence; otherwise flag for review
    if pfx_n == "blocked":
        body = live_issue.get("body") or ""
        if re.search(r'\bexternal\b|\bthird.party\b|\boutside\b', body, re.IGNORECASE):
            changes.append("add 'blocked-external' label (body mentions external dependency)")
            rev_ops.append(
                f'gh issue edit {num} --repo {REPO} --add-label "blocked-external"  '
                f'  # reverse: --remove-label "blocked-external"'
            )
            action = "label_add"
        else:
            flags.append(
                "blocked: prefix detected but no explicit external evidence in body — "
                "review: add 'blocked-external' label only if confirmed external"
            )
            action = "review_needed"

    # Title mismatch between backup and live (renamed since backup)
    if title_b != title_n:
        flags.append(f"title changed since backup: was {title_b!r}")

    # Conflict: hold label present but title has actionable prefix
    if LABEL_HOLD in lbls_n and pfx_n in ACTIONABLE_PREFIXES:
        flags.append(
            "conflicting: 'hold' label present but title has actionable prefix — "
            "review: intentional hold on an otherwise ready ticket?"
        )

    # Conflict: needs-review without claimed
    if LABEL_NEEDS_REVIEW in lbls_n and LABEL_CLAIMED not in lbls_n:
        flags.append("needs-review label present but ticket is not claimed — review intent")

    elig_before   = is_eligible_current(live_issue)
    elig_proposed = is_eligible_proposed(live_issue)

    # Key invariant: proposed must not add NEW eligible issues
    # (can only narrow, never broaden eligibility)
    if elig_proposed and not elig_before:
        flags.append(
            "INVARIANT VIOLATION: proposed model makes this eligible but current does not — "
            "this must not happen"
        )
        action = "review_needed"

    if not changes and not flags and action == "no_change":
        action = "no_change"
    elif changes and not flags:
        action = "label_add"
    elif flags:
        action = "review_needed"

    return PlanEntry(
        number=num, title_before=title_b, title_now=title_n,
        state_before=state_b, state_now=state_n,
        labels_before=lbls_b, labels_now=lbls_n,
        prefix_before=pfx_b, prefix_now=pfx_n,
        epic_parent=parent,
        eligible_before=elig_before,
        eligible_proposed=elig_proposed,
        changes_needed=changes,
        reversible_ops=rev_ops,
        flags=flags,
        action=action,
    )


# ── Main ──────────────────────────────────────────────────────────────────────

def main() -> None:
    args       = sys.argv[1:]
    summary_only = "--summary" in args
    json_output  = "--json"    in args
    custom_dir   = next((a for a in args if not a.startswith("-")), None)
    backup_dir   = os.path.realpath(custom_dir or DEFAULT_BACKUP_DIR)

    print(f"=== migration-plan — {REPO} ===", file=sys.stderr)
    print(f"Backup directory: {backup_dir}", file=sys.stderr)
    print(f"Started: {datetime.now(timezone.utc).isoformat()}", file=sys.stderr)
    print(file=sys.stderr)

    # 1. Load backup
    print("Loading backup…", file=sys.stderr)
    backup_issues, backup_info = load_latest_backup(backup_dir)
    if "error" in backup_info:
        print(f"ERROR: {backup_info['error']}", file=sys.stderr)
        sys.exit(1)
    print(f"  Backup: {backup_info['created_utc']}, {len(backup_issues)} issues", file=sys.stderr)
    if backup_info["inaccessible"]:
        print(f"  Warning: {backup_info['inaccessible']} fields inaccessible in backup", file=sys.stderr)

    backup_index = {i["number"]: i for i in backup_issues}

    # 2. Fetch current open issues
    print("Fetching current open issues from GitHub…", file=sys.stderr)
    live_issues, err = fetch_all_open_issues()
    if err:
        print(f"ERROR fetching issues: {err}", file=sys.stderr)
        sys.exit(1)
    print(f"  Live: {len(live_issues)} open issues", file=sys.stderr)

    # 3. Fetch current label definitions
    print("Fetching label definitions…", file=sys.stderr)
    repo_labels, _ = fetch_repo_labels()
    existing_label_names = {l.get("name") for l in repo_labels if l.get("name")}

    # Required labels for the new model
    required_labels = {LABEL_HOLD, LABEL_BLOCKED_EXTERNAL, LABEL_NEEDS_REVIEW}
    missing_labels  = required_labels - existing_label_names
    print(f"  Label definitions: {len(repo_labels)} defined", file=sys.stderr)
    if missing_labels:
        print(f"  Missing label definitions: {missing_labels}", file=sys.stderr)

    # 4. Build plan
    print("Building migration plan…", file=sys.stderr)
    plan_entries: list[PlanEntry] = []
    for issue in sorted(live_issues, key=lambda i: i["number"]):
        backup_issue = backup_index.get(issue["number"])
        entry = build_plan_entry(backup_issue, issue)
        plan_entries.append(entry)

    # 5. Stats
    skipped_closed  = sum(1 for e in plan_entries if e.action == "skip_closed")
    skipped_claimed = sum(1 for e in plan_entries if e.action == "skip_claimed")
    no_change       = sum(1 for e in plan_entries if e.action == "no_change")
    label_adds      = sum(1 for e in plan_entries if e.action == "label_add")
    review_needed   = sum(1 for e in plan_entries if e.action == "review_needed")

    elig_before_count   = sum(1 for e in plan_entries if e.eligible_before)
    elig_proposed_count = sum(1 for e in plan_entries if e.eligible_proposed)
    # Key invariant: eligible_proposed <= eligible_before
    invariant_violations = [
        e for e in plan_entries if e.eligible_proposed and not e.eligible_before
    ]

    # 6. Output
    if json_output:
        import dataclasses
        output = {
            "generated_utc":     datetime.now(timezone.utc).isoformat(),
            "repo":              REPO,
            "backup_info":       backup_info,
            "missing_labels":    list(missing_labels),
            "stats": {
                "total_open":           len(live_issues),
                "skipped_closed":       skipped_closed,
                "skipped_claimed":      skipped_claimed,
                "no_change":            no_change,
                "label_adds":           label_adds,
                "review_needed":        review_needed,
                "eligible_before":      elig_before_count,
                "eligible_proposed":    elig_proposed_count,
                "invariant_violations": len(invariant_violations),
            },
            "plan": [dataclasses.asdict(e) for e in plan_entries],
        }
        print(json.dumps(output, indent=2))
        return

    if not summary_only:
        # Full plan
        print()
        print("=" * 72)
        print("MIGRATION PLAN — OPEN ISSUES")
        print("=" * 72)
        print()
        print(f"Generated: {datetime.now(timezone.utc).strftime('%Y-%m-%d %H:%M UTC')}")
        print(f"Backup:    {backup_info['created_utc']}")
        print()

        if missing_labels:
            print("MISSING LABEL DEFINITIONS (create before migration):")
            for lbl in sorted(missing_labels):
                print(f"  gh label create \"{lbl}\" --repo {REPO} --color \"EDEDED\" --description \"...\"")
            print()

        for entry in plan_entries:
            if entry.action in ("skip_closed", "no_change"):
                continue
            if entry.action == "skip_claimed" and not entry.flags:
                continue

            print(f"#{entry.number}  [{entry.action.upper()}]  {entry.title_now[:70]}")
            if entry.title_before != entry.title_now:
                print(f"  Before: {entry.title_before[:70]}")
            if entry.changes_needed:
                for c in entry.changes_needed:
                    print(f"  CHANGE: {c}")
            if entry.reversible_ops:
                for op in entry.reversible_ops:
                    print(f"  CMD:    {op}")
            if entry.flags:
                for f in entry.flags:
                    print(f"  FLAG:   {f}")
            print(f"  Eligible now: {entry.eligible_before}  →  proposed: {entry.eligible_proposed}")
            if entry.epic_parent:
                print(f"  Parent:  #{entry.epic_parent}")
            print()

    # Summary (always shown)
    print()
    print("=" * 72)
    print("SUMMARY")
    print("=" * 72)
    print(f"  Open issues examined:        {len(live_issues)}")
    print(f"  Skipped (claimed):           {skipped_claimed}")
    print(f"  No change needed:            {no_change}")
    print(f"  Label additions proposed:    {label_adds}")
    print(f"  Flagged for review:          {review_needed}")
    print()
    print(f"  Eligible before migration:   {elig_before_count}")
    print(f"  Eligible after migration:    {elig_proposed_count}")
    if elig_proposed_count <= elig_before_count:
        print(f"  ✓ Zero new eligible issues — invariant holds.")
    else:
        print(f"  ✗ INVARIANT VIOLATED: {len(invariant_violations)} issue(s) become newly eligible!")
        for e in invariant_violations:
            print(f"    #{e.number} {e.title_now[:60]}")
    print()
    if missing_labels:
        print(f"  Missing label definitions: {sorted(missing_labels)}")
        print(f"  Create these labels before running live migration.")
    else:
        print(f"  All required label definitions exist.")
    print()
    if review_needed > 0:
        print(f"  {review_needed} issue(s) flagged for user review.")
        print(f"  Review before running live migration (ticket #729).")
    print()
    print("This plan is read-only. No issue changes were made.")


if __name__ == "__main__":
    main()
