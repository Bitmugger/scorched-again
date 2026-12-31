"""
ticket_eligibility — unified readiness calculator for GitHub issues
====================================================================

Implements one eligibility calculation usable by both the Issue Monitor
and agent tooling. Accumulates every applicable restriction from both the
legacy title-prefix convention and the new native label/relationship model.

RULES
-----
An issue is eligible for autonomous implementation only when ALL of the
following are true:

  1. State:    open (not closed)
  2. Prefix:   actionable — fix:, feat:, refactor:, test:, chore:
  3. No hold:  "hold" label absent (intentional deferral — user must release)
  4. No external block: "blocked-external" label absent
  5. No review: "needs-review" label absent
  6. Unclaimed: "claimed" label absent (or claimed by this agent and in progress)
  7. No competing agent: at most one agent:* label present (the caller's)
  8. No unresolved prerequisites: all "blocked by #N" referenced issues
     (heuristic from body text) are closed. Only confirmed completed
     prerequisites clear the restriction.
  9. Priority never bypasses a restriction.

USAGE (import)
--------------
  from tools.ticket_eligibility import check_eligibility, EligibilityResult
  from tools.ticket_reader import read_issue

  info   = read_issue(715)
  result = check_eligibility(info)
  if result.eligible:
      print("Ready to work")
  else:
      print("Restricted:", result.reasons)

USAGE (standalone)
------------------
  python3 tools/ticket_eligibility.py 715       # one issue
  python3 tools/ticket_eligibility.py --queue   # all open eligible issues

ACCEPTANCE CRITERIA COVERAGE
-----------------------------
  hold + dependency, both release orders    — Rule 3 and Rule 8 are independent
  external block                            — Rule 4
  needs-review                              — Rule 5
  claimed + competing owner                 — Rules 6 and 7
  planning types (epic:, disc:, etc.)       — Rule 2
  missing data                              — missing_fields → NOT_ELIGIBLE / UNKNOWN
  unknown prefixes                          — UNKNOWN (flagged for triage)
  priority never overrides                  — not a field in this model; documented
"""

import json
import sys
from dataclasses import dataclass, field
from enum import Enum
from typing import Optional

from tools.ticket_reader import (
    IssueInfo,
    ACTIONABLE_PREFIXES,
    NON_ACTIONABLE_PREFIXES,
    ALL_PREFIXES,
    read_issue,
    read_relationships,
)


# ── Result types ──────────────────────────────────────────────────────────────

class Verdict(str, Enum):
    ELIGIBLE     = "ELIGIBLE"      # all restrictions clear — work may begin
    NOT_ELIGIBLE = "NOT_ELIGIBLE"  # one or more restrictions active
    UNKNOWN      = "UNKNOWN"       # could not determine (missing data or unknown prefix)


@dataclass
class EligibilityResult:
    """
    Eligibility verdict and full reason list for one issue.

    Fields
    ------
    number          — issue number
    title           — issue title at time of check
    verdict         — ELIGIBLE, NOT_ELIGIBLE, or UNKNOWN
    eligible        — True only when verdict is ELIGIBLE
    reasons         — ordered list of human-readable restriction strings
                      Empty when eligible.  Non-empty when not.
    restrictions    — dict mapping restriction name → bool (True = active)
    priority        — always None in this model (priority never overrides)
    checked_at_utc  — ISO 8601 UTC timestamp when check was performed
    source          — "legacy" (title prefix) or "native" (labels) or "both"
    data_warnings   — non-fatal issues (heuristic edges, partial data)
    """
    number:        int
    title:         str
    verdict:       Verdict
    eligible:      bool
    reasons:       list[str]
    restrictions:  dict[str, bool]
    priority:      None                 # intentionally always None
    checked_at_utc: str
    source:        str
    data_warnings: list[str]


# ── Prerequisite checker ──────────────────────────────────────────────────────

def _prerequisite_met(prereq_number: int) -> tuple[bool, str]:
    """
    Check whether a prerequisite issue is confirmed closed.
    Returns (met: bool, reason: str).

    "Only confirmed completed prerequisites clear" — a closed issue with
    state_reason="not_planned" is treated as INCOMPLETE (not a completed
    prerequisite). An open issue is always unmet. A fetch error means
    the prerequisite cannot be confirmed and is treated as unmet.
    """
    info = read_issue(prereq_number)
    if info.api_errors or "all" in info.missing_fields:
        return False, (
            f"prerequisite #{prereq_number}: could not verify "
            f"({info.api_errors[0] if info.api_errors else 'missing data'})"
        )
    if info.state != "closed":
        return False, f"prerequisite #{prereq_number} is still open"
    if info.state_reason == "not_planned":
        return False, (
            f"prerequisite #{prereq_number} was closed as not_planned "
            f"(not completed)"
        )
    return True, ""


# ── Core eligibility check ────────────────────────────────────────────────────

def check_eligibility(
    info: IssueInfo,
    caller_agent_label: Optional[str] = None,
) -> EligibilityResult:
    """
    Evaluate eligibility for one issue.

    Parameters
    ----------
    info               — IssueInfo from ticket_reader.read_issue()
    caller_agent_label — optional "agent:*" label for the calling agent.
                         If provided, that agent's own claim is not treated
                         as a competing owner.

    Returns
    -------
    EligibilityResult with full verdict and reasons.
    """
    import datetime
    now_utc = datetime.datetime.now(datetime.timezone.utc).isoformat()

    reasons:        list[str] = []
    data_warnings:  list[str] = []
    restrictions:   dict[str, bool] = {}

    # ── 0. Data quality: missing fields → UNKNOWN ──
    if info.api_errors or ("all" in info.missing_fields):
        return EligibilityResult(
            number=info.number,
            title=info.title,
            verdict=Verdict.UNKNOWN,
            eligible=False,
            reasons=["Could not read issue data: " + "; ".join(info.api_errors or ["missing fields"])],
            restrictions={"data_unavailable": True},
            priority=None,
            checked_at_utc=now_utc,
            source="unknown",
            data_warnings=info.missing_fields,
        )

    # ── 1. State: must be open ──
    r_closed = info.state != "open"
    restrictions["closed"] = r_closed
    if r_closed:
        reasons.append(f"issue is {info.state} (state_reason={info.state_reason!r})")

    # ── 2. Prefix: must be actionable ──
    # Legacy convention: check title prefix
    legacy_prefix = info.legacy_prefix
    if not legacy_prefix:
        # No recognised prefix — flag for triage
        restrictions["unknown_prefix"] = True
        return EligibilityResult(
            number=info.number,
            title=info.title,
            verdict=Verdict.UNKNOWN,
            eligible=False,
            reasons=["Title has no recognised prefix — flag for triage"],
            restrictions=restrictions,
            priority=None,
            checked_at_utc=now_utc,
            source="legacy",
            data_warnings=data_warnings,
        )

    r_non_actionable = legacy_prefix in NON_ACTIONABLE_PREFIXES
    restrictions["non_actionable_prefix"] = r_non_actionable
    if r_non_actionable:
        reasons.append(
            f"prefix '{legacy_prefix}:' is non-actionable "
            f"(planning/discussion/hold type — not eligible for autonomous work)"
        )

    # ── 3. Hold label ──
    r_hold = info.has_hold
    restrictions["hold_label"] = r_hold
    if r_hold:
        reasons.append(
            "has 'hold' label — intentionally deferred; only the user can release this"
        )

    # ── 4. External blocker ──
    r_ext = info.has_blocked_external
    restrictions["blocked_external"] = r_ext
    if r_ext:
        reasons.append("has 'blocked-external' label — blocked by an external dependency")

    # ── 5. Needs review ──
    r_review = info.has_needs_review
    restrictions["needs_review"] = r_review
    if r_review:
        reasons.append("has 'needs-review' label — awaiting user verification")

    # ── 6. Claimed (ownership) ──
    r_claimed = info.is_claimed
    restrictions["claimed"] = r_claimed
    if r_claimed:
        reasons.append("has 'claimed' label — already in progress by another agent")

    # ── 7. Competing agent label ──
    competing_agents = [
        a for a in info.agent_labels
        if a != caller_agent_label
    ]
    r_competing = bool(competing_agents)
    restrictions["competing_agent"] = r_competing
    if r_competing:
        reasons.append(
            f"has agent label(s) {competing_agents} — another agent owns this ticket"
        )

    # ── 8. Unresolved prerequisites (heuristic blocked-by) ──
    r_prereqs = False
    if info.blocked_by_heuristic:
        data_warnings.append(info.heuristic_note)
        for prereq_num in info.blocked_by_heuristic:
            met, reason = _prerequisite_met(prereq_num)
            if not met:
                r_prereqs = True
                reasons.append(f"unresolved prerequisite: {reason}")
    restrictions["unresolved_prerequisites"] = r_prereqs

    # Note if children field was not fetched (advisory only — not a restriction)
    if "children" in info.missing_fields:
        data_warnings.append(
            "children not fetched — sub-issue count unverified for this check"
        )

    # ── Verdict ──
    any_active = any(restrictions.values())
    if any_active:
        verdict  = Verdict.NOT_ELIGIBLE
        eligible = False
    else:
        verdict  = Verdict.ELIGIBLE
        eligible = True
        reasons  = []   # clear — no restrictions

    source = "legacy"   # currently all checks are prefix-based + labels
    return EligibilityResult(
        number=info.number,
        title=info.title,
        verdict=verdict,
        eligible=eligible,
        reasons=reasons,
        restrictions=restrictions,
        priority=None,       # priority never overrides restrictions
        checked_at_utc=now_utc,
        source=source,
        data_warnings=data_warnings,
    )


# ── Queue query ───────────────────────────────────────────────────────────────

def eligible_queue(
    caller_agent_label: Optional[str] = None,
    include_closed: bool = False,
) -> list[EligibilityResult]:
    """
    Return all eligible open issues, sorted by number (oldest first).
    Uses the lightweight snapshot from read_relationships() — no per-issue
    API calls for children (noted in data_warnings).

    Parameters
    ----------
    caller_agent_label — optional agent label to exclude from competing check
    include_closed     — if True, also evaluate closed issues

    Returns
    -------
    List of EligibilityResult where verdict == ELIGIBLE.
    """
    snapshot = read_relationships(include_closed=include_closed)
    results  = []
    for num in sorted(snapshot.issues):
        info   = snapshot.issues[num]
        result = check_eligibility(info, caller_agent_label)
        results.append(result)
    return [r for r in results if r.eligible]


def all_results(
    caller_agent_label: Optional[str] = None,
    include_closed: bool = False,
) -> list[EligibilityResult]:
    """
    Evaluate all issues and return ALL EligibilityResults (eligible and not).
    Useful for the Issue Monitor's display.
    """
    snapshot = read_relationships(include_closed=include_closed)
    results  = []
    for num in sorted(snapshot.issues):
        info   = snapshot.issues[num]
        result = check_eligibility(info, caller_agent_label)
        results.append(result)
    return results


# ── Standalone CLI ────────────────────────────────────────────────────────────

def _fmt_result(r: EligibilityResult) -> str:
    verdict_str = {
        Verdict.ELIGIBLE:     "ELIGIBLE    ",
        Verdict.NOT_ELIGIBLE: "NOT ELIGIBLE",
        Verdict.UNKNOWN:      "UNKNOWN     ",
    }[r.verdict]

    lines = [f"#{r.number:4d}  {verdict_str}  {r.title[:70]}"]
    for reason in r.reasons:
        lines.append(f"            » {reason}")
    if r.data_warnings:
        for w in r.data_warnings:
            lines.append(f"            [warn] {w}")
    return "\n".join(lines)


def _cli_main() -> None:
    args = sys.argv[1:]
    if not args:
        print("Usage: ticket_eligibility.py <number>")
        print("       ticket_eligibility.py --queue")
        print("       ticket_eligibility.py --all")
        sys.exit(1)

    if "--queue" in args:
        print("Fetching all open issues and calculating eligibility…")
        results = eligible_queue()
        if not results:
            print("No eligible issues found.")
        else:
            print(f"{len(results)} eligible issue(s):\n")
            for r in results:
                print(_fmt_result(r))
        return

    if "--all" in args:
        print("Fetching all open issues…")
        results = all_results()
        for r in results:
            print(_fmt_result(r))
        return

    try:
        number = int(args[0])
    except (ValueError, IndexError):
        print(f"Invalid issue number: {args[0]!r}", file=sys.stderr)
        sys.exit(1)

    info   = read_issue(number)
    result = check_eligibility(info)
    print(_fmt_result(result))
    if result.restrictions:
        active = {k: v for k, v in result.restrictions.items() if v}
        inactive = {k: v for k, v in result.restrictions.items() if not v}
        print(f"\n  Active restrictions:   {list(active.keys()) or '(none)'}")
        print(f"  Inactive restrictions: {list(inactive.keys()) or '(none)'}")
    if result.data_warnings:
        print(f"\n  Data warnings: {result.data_warnings}")


if __name__ == "__main__":
    _cli_main()
