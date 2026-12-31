"""
ticket_reader — shared read-only reader for GitHub issue relationships and restriction labels
==============================================================================================

Fetches parent/child sub-issue relationships, blocking/blocked-by dependency
edges, restriction labels (hold, blocked-external, needs-review, claimed,
agent:*), state reasons and ownership for Bitmugger/scorched-again issues.

Preserves all legacy title-prefix and [epic:N] suffix data for comparison.
Makes no issue changes — read only.

USAGE (standalone)
------------------
  python3 tools/ticket_reader.py 715        # inspect one issue
  python3 tools/ticket_reader.py 715 --json # JSON output
  python3 tools/ticket_reader.py --all      # dump all open issues

USAGE (import)
--------------
  from tools.ticket_reader import read_issue, read_relationships, IssueInfo
  info = read_issue(715)
  print(info.restrictions)
  print(info.children)

KNOWN LIMITATIONS
-----------------
- The sub_issues API endpoint requires the GitHub Issues feature enabled.
  On repos where it is unavailable, children will be inferred from title
  suffixes only (empty list from API, [epic:N] still parsed from title).
- Blocking/blocked-by edges are not surfaced by the GitHub REST API.
  This reader scans the body for explicit "blocked by #N" text as a
  heuristic only. It is not authoritative — treat results as advisory.
- Pagination is capped at MAX_PAGES × PER_PAGE issues.
- Unknown data (empty vs absent) is distinguished: missing_fields lists
  any field that could not be read.
"""

import json
import re
import subprocess
import sys
from dataclasses import dataclass, field
from typing import Optional

REPO      = "Bitmugger/scorched-again"
PER_PAGE  = 100
MAX_PAGES = 50
TIMEOUT   = 30

# ── Known label names ──────────────────────────────────────────────────────────
LABEL_HOLD             = "hold"
LABEL_BLOCKED_EXTERNAL = "blocked-external"
LABEL_NEEDS_REVIEW     = "needs-review"
LABEL_CLAIMED          = "claimed"
LABEL_AGENT_PREFIX     = "agent:"   # e.g. agent:claude, agent:codex

# ── Legacy title prefix vocabulary ────────────────────────────────────────────
ACTIONABLE_PREFIXES    = {"fix", "feat", "refactor", "test", "chore"}
NON_ACTIONABLE_PREFIXES = {"blocked", "hold", "research", "disc", "idea", "epic", "docs"}
ALL_PREFIXES           = ACTIONABLE_PREFIXES | NON_ACTIONABLE_PREFIXES


# ── Data classes ──────────────────────────────────────────────────────────────

@dataclass
class IssueInfo:
    """
    Parsed relationships and restrictions for one GitHub issue.

    Fields
    ------
    number          — GitHub issue number
    title           — current title (may have been normalised by the monitor)
    state           — "open" or "closed"
    state_reason    — GitHub state_reason: "completed", "not_planned", or None
    labels          — list of label name strings
    assignees       — list of login strings

    # Legacy prefix data (kept for comparison during migration)
    legacy_prefix   — lowercased prefix extracted from title, or "" if absent
    legacy_epic_parent — integer parent number from [epic:N] suffix, or None
    legacy_is_actionable — True if prefix is in ACTIONABLE_PREFIXES

    # Native relationship data
    parents         — list of parent issue numbers (from sub_issues API)
    children        — list of child issue numbers (from sub_issues API)
    # Note: GitHub sub_issues API returns children; parents must be inferred
    # from title [epic:N] suffix or cross-references until direct parent API
    # is available.

    # Dependency edges (heuristic — from body text only)
    blocked_by_heuristic  — list of issue numbers mentioned as prerequisites
    blocking_heuristic    — empty list (no outbound edge detection implemented)
    heuristic_note        — warning string when heuristic data was used

    # Restriction labels
    has_hold             — True if "hold" label present
    has_blocked_external — True if "blocked-external" label present
    has_needs_review     — True if "needs-review" label present
    is_claimed           — True if "claimed" label present
    agent_labels         — list of "agent:*" label values present

    # Data quality
    missing_fields  — list of field names that could not be read
    api_errors      — list of error strings from failed API calls
    """
    number:                 int
    title:                  str
    state:                  str
    state_reason:           Optional[str]
    labels:                 list[str]
    assignees:              list[str]

    # Legacy
    legacy_prefix:          str
    legacy_epic_parent:     Optional[int]
    legacy_is_actionable:   bool

    # Native relationships
    parents:                list[int]
    children:               list[int]

    # Dependency edges
    blocked_by_heuristic:   list[int]
    blocking_heuristic:     list[int]
    heuristic_note:         str

    # Restriction labels
    has_hold:               bool
    has_blocked_external:   bool
    has_needs_review:       bool
    is_claimed:             bool
    agent_labels:           list[str]

    # Data quality
    missing_fields:         list[str]
    api_errors:             list[str]


@dataclass
class RelationshipsSnapshot:
    """
    A complete snapshot of all relationships in the repo (read-only).
    Maps issue_number → IssueInfo.
    """
    issues:         dict[int, IssueInfo]   # number → IssueInfo
    errors:         list[str]              # repo-level errors
    partial:        bool                   # True if any reads failed


# ── API helpers ───────────────────────────────────────────────────────────────

def _gh_api(url: str) -> tuple[object, Optional[str]]:
    """
    Call gh api URL. Returns (parsed_data, error_string).
    error_string is None on success.
    """
    try:
        result = subprocess.run(
            ["gh", "api", url],
            capture_output=True, text=True, timeout=TIMEOUT,
        )
    except FileNotFoundError:
        return None, "gh CLI not found — install from https://cli.github.com"
    except subprocess.TimeoutExpired:
        return None, f"Timeout after {TIMEOUT}s: {url}"

    if result.returncode != 0:
        err = result.stderr.strip() or "gh api call failed"
        return None, f"gh api {url!r} error: {err}"

    try:
        return json.loads(result.stdout), None
    except json.JSONDecodeError as exc:
        return None, f"JSON decode error for {url!r}: {exc}"


def _gh_api_paginated(path: str) -> tuple[list, Optional[str]]:
    """
    Fetch all pages of a paginated endpoint. Returns (combined_list, error_or_None).
    Returns the first error encountered; partial results are returned up to that page.
    """
    separator = "&" if "?" in path else "?"
    results = []
    for page in range(1, MAX_PAGES + 1):
        url  = f"repos/{REPO}/{path}{separator}per_page={PER_PAGE}&page={page}"
        data, err = _gh_api(url)
        if err:
            return results, err
        if not isinstance(data, list):
            return results, f"Expected list at {url}, got {type(data).__name__}"
        results.extend(data)
        if len(data) < PER_PAGE:
            break
    return results, None


# ── Parsing helpers ───────────────────────────────────────────────────────────

_EPIC_SUFFIX_RE = re.compile(r'\[epic:(\d+)\]', re.IGNORECASE)
_BLOCKED_BY_RE  = re.compile(
    r'\bblocked[\s-]+by\s+#(\d+)', re.IGNORECASE | re.MULTILINE
)


def _parse_legacy_prefix(title: str) -> str:
    """Return lowercase prefix if title starts with a known prefix:, else ''."""
    tl = title.lower()
    for p in ALL_PREFIXES:
        if tl.startswith(p + ":"):
            return p
    return ""


def _parse_epic_parent(title: str) -> Optional[int]:
    """Return parent issue number from [epic:N] suffix, or None."""
    m = _EPIC_SUFFIX_RE.search(title)
    return int(m.group(1)) if m else None


def _parse_blocked_by(body: str) -> list[int]:
    """
    Scan body text for explicit 'blocked by #N' mentions.
    Returns a deduplicated sorted list of referenced issue numbers.
    This is a heuristic — not authoritative.
    """
    if not body:
        return []
    nums = {int(m.group(1)) for m in _BLOCKED_BY_RE.finditer(body)}
    return sorted(nums)


def _extract_labels(raw_labels: list[dict]) -> list[str]:
    """Extract label name strings from raw GitHub label dicts."""
    return [l.get("name", "") for l in raw_labels if l.get("name")]


def _extract_assignees(raw_assignees: list[dict]) -> list[str]:
    return [a.get("login", "") for a in raw_assignees if a.get("login")]


# ── Sub-issues API ─────────────────────────────────────────────────────────────

def fetch_children(issue_number: int) -> tuple[list[int], Optional[str]]:
    """
    Fetch child issue numbers from the sub_issues endpoint.
    Returns (child_number_list, error_or_None).
    Returns ([], advisory_note) when the endpoint returns empty — this is
    normal for non-parent issues and is NOT treated as an error.
    """
    data, err = _gh_api_paginated(f"issues/{issue_number}/sub_issues")
    if err:
        # Distinguish permission/API errors from "no children"
        if "404" in str(err) or "Not Found" in str(err):
            return [], None   # endpoint not supported — empty, not error
        return [], err
    children = [item.get("number") for item in data if item.get("number")]
    return children, None


# ── Single-issue reader ───────────────────────────────────────────────────────

def read_issue(number: int) -> IssueInfo:
    """
    Read all relationship and restriction data for one issue.
    Never raises; populates missing_fields and api_errors on failure.
    """
    missing_fields: list[str] = []
    api_errors:     list[str] = []

    # ── Fetch issue detail ──
    raw, err = _gh_api(f"repos/{REPO}/issues/{number}")
    if err or not isinstance(raw, dict):
        api_errors.append(f"issue fetch: {err or 'unexpected response'}")
        # Return minimal stub so callers can handle gracefully
        return IssueInfo(
            number=number, title="", state="unknown", state_reason=None,
            labels=[], assignees=[],
            legacy_prefix="", legacy_epic_parent=None, legacy_is_actionable=False,
            parents=[], children=[],
            blocked_by_heuristic=[], blocking_heuristic=[],
            heuristic_note="",
            has_hold=False, has_blocked_external=False, has_needs_review=False,
            is_claimed=False, agent_labels=[],
            missing_fields=["all"], api_errors=api_errors,
        )

    title        = raw.get("title", "")
    state        = raw.get("state", "unknown")
    state_reason = raw.get("state_reason")   # "completed", "not_planned", or null
    body         = raw.get("body") or ""
    raw_labels   = raw.get("labels", [])
    raw_assignees = raw.get("assignees", [])

    if state_reason is None and state == "open":
        # state_reason is only meaningful on closed issues; None is correct here
        pass
    if state_reason is None:
        state_reason = None   # explicit: empty vs absent both map to None

    labels    = _extract_labels(raw_labels)
    assignees = _extract_assignees(raw_assignees)

    # ── Legacy data ──
    legacy_prefix       = _parse_legacy_prefix(title)
    legacy_epic_parent  = _parse_epic_parent(title)
    legacy_is_actionable = legacy_prefix in ACTIONABLE_PREFIXES

    # ── Restriction labels ──
    has_hold             = LABEL_HOLD             in labels
    has_blocked_external = LABEL_BLOCKED_EXTERNAL in labels
    has_needs_review     = LABEL_NEEDS_REVIEW     in labels
    is_claimed           = LABEL_CLAIMED          in labels
    agent_labels         = [l for l in labels if l.startswith(LABEL_AGENT_PREFIX)]

    # ── Children (sub-issues API) ──
    children, child_err = fetch_children(number)
    if child_err:
        api_errors.append(f"sub_issues: {child_err}")
        missing_fields.append("children")

    # ── Parents: inferred from legacy [epic:N] suffix ──
    # The GitHub REST API does not expose a direct "parent" endpoint.
    # We use the legacy title suffix as the best available source.
    parents = [legacy_epic_parent] if legacy_epic_parent else []

    # ── Dependency edges (heuristic) ──
    blocked_by_heuristic = _parse_blocked_by(body)
    heuristic_note = ""
    if blocked_by_heuristic:
        heuristic_note = (
            "blocked_by_heuristic: inferred from body text only. "
            "Not authoritative — verify before acting."
        )

    return IssueInfo(
        number=number,
        title=title,
        state=state,
        state_reason=state_reason,
        labels=labels,
        assignees=assignees,
        legacy_prefix=legacy_prefix,
        legacy_epic_parent=legacy_epic_parent,
        legacy_is_actionable=legacy_is_actionable,
        parents=parents,
        children=children,
        blocked_by_heuristic=blocked_by_heuristic,
        blocking_heuristic=[],   # not implemented — no outbound edge detection
        heuristic_note=heuristic_note,
        has_hold=has_hold,
        has_blocked_external=has_blocked_external,
        has_needs_review=has_needs_review,
        is_claimed=is_claimed,
        agent_labels=agent_labels,
        missing_fields=missing_fields,
        api_errors=api_errors,
    )


# ── Repo-wide snapshot ────────────────────────────────────────────────────────

def read_relationships(include_closed: bool = False) -> RelationshipsSnapshot:
    """
    Read relationships for all open (and optionally closed) issues.
    Returns a RelationshipsSnapshot.  Never raises.

    Parameters
    ----------
    include_closed : bool
        If True, also read closed issues.
    """
    state_param = "all" if include_closed else "open"
    raw_issues, err = _gh_api_paginated(
        f"issues?state={state_param}&sort=created&direction=desc"
    )

    repo_errors: list[str] = []
    if err:
        repo_errors.append(f"issues list: {err}")

    # Exclude pull requests
    raw_issues = [i for i in raw_issues if "pull_request" not in i]

    snapshot_issues: dict[int, IssueInfo] = {}
    partial = False

    for raw in raw_issues:
        num = raw.get("number")
        if num is None:
            continue

        # Build a lightweight IssueInfo from list data (no extra API calls)
        # to avoid hammering the API.  For full enrichment, call read_issue(num).
        title        = raw.get("title", "")
        state        = raw.get("state", "unknown")
        state_reason = raw.get("state_reason")
        raw_labels   = raw.get("labels", [])
        raw_assignees = raw.get("assignees", [])

        labels    = _extract_labels(raw_labels)
        assignees = _extract_assignees(raw_assignees)

        legacy_prefix        = _parse_legacy_prefix(title)
        legacy_epic_parent   = _parse_epic_parent(title)
        legacy_is_actionable = legacy_prefix in ACTIONABLE_PREFIXES

        has_hold             = LABEL_HOLD             in labels
        has_blocked_external = LABEL_BLOCKED_EXTERNAL in labels
        has_needs_review     = LABEL_NEEDS_REVIEW     in labels
        is_claimed           = LABEL_CLAIMED          in labels
        agent_labels         = [l for l in labels if l.startswith(LABEL_AGENT_PREFIX)]

        parents = [legacy_epic_parent] if legacy_epic_parent else []
        body    = raw.get("body") or ""
        blocked_by_heuristic = _parse_blocked_by(body)
        heuristic_note = (
            "blocked_by_heuristic: inferred from body text only."
            if blocked_by_heuristic else ""
        )

        # Children are NOT fetched here (too slow for a full-list scan).
        # Callers wanting child data should call read_issue(num) individually.
        children = []
        missing  = ["children"]   # note that children were not fetched

        info = IssueInfo(
            number=num,
            title=title,
            state=state,
            state_reason=state_reason,
            labels=labels,
            assignees=assignees,
            legacy_prefix=legacy_prefix,
            legacy_epic_parent=legacy_epic_parent,
            legacy_is_actionable=legacy_is_actionable,
            parents=parents,
            children=children,
            blocked_by_heuristic=blocked_by_heuristic,
            blocking_heuristic=[],
            heuristic_note=heuristic_note,
            has_hold=has_hold,
            has_blocked_external=has_blocked_external,
            has_needs_review=has_needs_review,
            is_claimed=is_claimed,
            agent_labels=agent_labels,
            missing_fields=missing,
            api_errors=[],
        )
        snapshot_issues[num] = info
        if info.api_errors:
            partial = True

    return RelationshipsSnapshot(
        issues=snapshot_issues,
        errors=repo_errors,
        partial=partial or bool(repo_errors),
    )


# ── Formatting helpers ────────────────────────────────────────────────────────

def format_info(info: IssueInfo, json_output: bool = False) -> str:
    """Format one IssueInfo as human-readable or JSON text."""
    if json_output:
        import dataclasses
        return json.dumps(dataclasses.asdict(info), indent=2)

    lines = [
        f"Issue #{info.number}: {info.title}",
        f"  State:        {info.state}" + (f" ({info.state_reason})" if info.state_reason else ""),
        f"  Labels:       {', '.join(info.labels) or '(none)'}",
        f"  Assignees:    {', '.join(info.assignees) or '(none)'}",
        "",
        f"  Legacy prefix:  {info.legacy_prefix or '(none)'}",
        f"  Legacy parent:  {info.legacy_epic_parent or '(none)'}",
        f"  Is actionable:  {info.legacy_is_actionable}",
        "",
        f"  Native parents:  {info.parents or '(none)'}",
        f"  Native children: {info.children or '(none — may be unfetched)'}",
        "",
        f"  Restrictions:",
        f"    hold label:            {info.has_hold}",
        f"    blocked-external label:{info.has_blocked_external}",
        f"    needs-review label:    {info.has_needs_review}",
        f"    claimed:               {info.is_claimed}",
        f"    agent labels:          {info.agent_labels or '(none)'}",
        "",
        f"  Blocked-by (heuristic): {info.blocked_by_heuristic or '(none)'}",
    ]
    if info.heuristic_note:
        lines.append(f"  Note: {info.heuristic_note}")
    if info.missing_fields:
        lines.append(f"  Missing fields: {info.missing_fields}")
    if info.api_errors:
        lines.append(f"  API errors: {info.api_errors}")
    return "\n".join(lines)


# ── Standalone CLI ────────────────────────────────────────────────────────────

def _cli_main() -> None:
    args = sys.argv[1:]
    if not args:
        print("Usage: ticket_reader.py <number> [--json]")
        print("       ticket_reader.py --all [--json]")
        sys.exit(1)

    json_output = "--json" in args
    args = [a for a in args if a != "--json"]

    if "--all" in args:
        print("Reading all open issues…", file=sys.stderr)
        snapshot = read_relationships(include_closed=False)
        if json_output:
            import dataclasses
            print(json.dumps(
                {str(k): dataclasses.asdict(v) for k, v in snapshot.issues.items()},
                indent=2
            ))
        else:
            for num in sorted(snapshot.issues):
                info = snapshot.issues[num]
                print(format_info(info))
                print()
        if snapshot.errors:
            print(f"Repo-level errors: {snapshot.errors}", file=sys.stderr)
        return

    try:
        number = int(args[0])
    except (ValueError, IndexError):
        print(f"Invalid issue number: {args[0]!r}", file=sys.stderr)
        sys.exit(1)

    info = read_issue(number)
    print(format_info(info, json_output=json_output))


if __name__ == "__main__":
    _cli_main()
