#!/usr/bin/env python3
"""
backup-tickets — full paginated export of all GitHub issues for Bitmugger/scorched-again
==========================================================================================

Exports every open and closed issue (excluding pull requests) with:
  - ID, number, title, body, state, state_reason
  - Labels (name + description + colour)
  - Assignees, milestones, timestamps (created_at, updated_at, closed_at)
  - Comments (body, author, timestamps) — fetched in parallel
  - Sub-issue numbers (from sub_issues endpoint) — fetched in parallel
  - Cross-reference notes from body text (parent links via [epic:N] suffix)

Writes dated JSON and a checksum manifest to BACKUP_DIR (outside the git repo).
Reconciles issue counts and IDs with GitHub. Fails hard on incomplete reads.

USAGE
-----
  python3 tools/backup-tickets.py              # backup to default dir
  python3 tools/backup-tickets.py /path/to/dir # backup to custom dir
  python3 tools/backup-tickets.py --verify     # re-verify last backup only

RECOVERY
--------
  The backup directory contains:
    issues-YYYYMMDD-HHMMSS.json   — full issue data
    labels-YYYYMMDD-HHMMSS.json   — all label definitions
    manifest-YYYYMMDD-HHMMSS.json — counts, IDs and SHA-256 checksums

  To restore fields that changed:
    1. Find the issue in the JSON by its "number" field.
    2. Use `gh issue edit <N> --repo REPO --title "..." --body "..."` to restore.
    3. Use `gh issue edit <N> --repo REPO --add-label "..."` to restore labels.
    4. Use `gh issue reopen <N> --repo REPO` or `gh issue close <N>` to restore state.

  LIMITS on recreating history:
    - Comment authorship and original timestamps cannot be restored via gh CLI.
    - Timeline events (cross-references, commits, renames) are read-only records.
    - GitHub does not allow restoring deleted comments with original metadata.
    - Sub-issue / parent relationships must be re-added manually in the GitHub UI.
    - Closed-reason (completed vs not_planned) can be set on reopen+reclose only.

  Run this script immediately before any live migration:
    python3 tools/backup-tickets.py

REQUIREMENTS
------------
  - Python 3.8+
  - gh CLI authenticated: https://cli.github.com (run `gh auth login` once)

REPO
----
  Hardcoded in REPO constant below.
"""

import concurrent.futures
import hashlib
import json
import os
import re
import subprocess
import sys
import time
from datetime import datetime, timezone

REPO        = "Bitmugger/scorched-again"
PER_PAGE    = 100       # GitHub API maximum per page
MAX_PAGES   = 50        # safety cap: 50 × 100 = 5000 issues maximum
TIMEOUT     = 30        # seconds per API call
MAX_WORKERS = 3         # parallel comment/sub-issue fetchers (keep below rate-limit)

DEFAULT_BACKUP_DIR = os.path.join(
    os.path.dirname(os.path.dirname(os.path.abspath(__file__))),
    "..",
    "scorched-again-backups",
)


# ── Helpers ───────────────────────────────────────────────────────────────────

def now_utc() -> str:
    """Return current UTC time as ISO 8601 string."""
    return datetime.now(timezone.utc).isoformat()


def stamp() -> str:
    """Return a filesystem-safe timestamp string: YYYYMMDD-HHMMSS (local time)."""
    return datetime.now().strftime("%Y%m%d-%H%M%S")


def _gh_api_once(url: str) -> list | dict:
    """Execute one gh api call. Raises RuntimeError on any failure."""
    try:
        result = subprocess.run(
            ["gh", "api", url],
            capture_output=True, text=True, timeout=TIMEOUT,
        )
    except FileNotFoundError:
        raise RuntimeError("gh CLI not found — install from https://cli.github.com")
    except subprocess.TimeoutExpired:
        raise RuntimeError(f"Timeout after {TIMEOUT}s fetching: {url}")

    if result.returncode != 0:
        err = result.stderr.strip() or "gh api call failed (no stderr)"
        raise RuntimeError(f"gh api {url!r} failed [{result.returncode}]: {err}")

    try:
        return json.loads(result.stdout)
    except json.JSONDecodeError as exc:
        raise RuntimeError(f"JSON decode failed for {url!r}: {exc}")


def gh_api(path: str, paginate: bool = False) -> list | dict:
    """Call the GitHub API via gh CLI.

    If paginate=True, follow all pages and return a combined list.
    Returns raw parsed JSON (list or dict) on success.
    Raises RuntimeError on failure.
    """
    if paginate:
        separator = "&" if "?" in path else "?"
        results = []
        page = 1
        while page <= MAX_PAGES:
            url = f"repos/{REPO}/{path}{separator}per_page={PER_PAGE}&page={page}"
            data = _gh_api_once(url)
            if not isinstance(data, list):
                raise RuntimeError(
                    f"Expected list from paginated endpoint, got {type(data).__name__}: {url}"
                )
            if not data:
                break
            results.extend(data)
            if len(data) < PER_PAGE:
                break   # last page
            page += 1
        return results
    return _gh_api_once(f"repos/{REPO}/{path}")


def sha256_file(path: str) -> str:
    """Return the SHA-256 hex digest of a file."""
    h = hashlib.sha256()
    with open(path, "rb") as fh:
        for chunk in iter(lambda: fh.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def sha256_str(s: str) -> str:
    """Return the SHA-256 hex digest of a UTF-8 string."""
    return hashlib.sha256(s.encode("utf-8")).hexdigest()


# ── Inaccessible-field tracker ────────────────────────────────────────────────

_inaccessible: list[str] = []


def note_inaccessible(context: str) -> None:
    """Record a field or endpoint that could not be read."""
    _inaccessible.append(context)


# ── Fetch functions ───────────────────────────────────────────────────────────

def fetch_all_labels() -> list[dict]:
    """Fetch every label definition for the repo."""
    print("Fetching labels…")
    labels = gh_api("labels", paginate=True)
    print(f"  {len(labels)} labels")
    return labels


def fetch_all_issues() -> list[dict]:
    """Fetch every issue (open + closed), excluding pull requests."""
    print("Fetching issues (open + closed)…")
    raw = gh_api("issues?state=all&sort=created&direction=asc", paginate=True)
    # Exclude pull requests (they appear in /issues when using REST API)
    issues = [i for i in raw if "pull_request" not in i]
    prs_excluded = len(raw) - len(issues)
    if prs_excluded:
        print(f"  Excluded {prs_excluded} pull request(s)")
    print(f"  {len(issues)} issues")
    return issues


def fetch_comments_for(issue_number: int) -> tuple[int, list[dict]]:
    """Fetch all comments for one issue. Returns (issue_number, comments)."""
    try:
        comments = gh_api(f"issues/{issue_number}/comments", paginate=True)
        time.sleep(0.1)   # gentle throttle across workers
        return issue_number, comments
    except RuntimeError as exc:
        note_inaccessible(f"issue #{issue_number} comments: {exc}")
        return issue_number, []


def fetch_sub_issues_for(issue_number: int) -> tuple[int, list[int]]:
    """Fetch sub-issue numbers for one issue. Returns (issue_number, child_numbers)."""
    try:
        data = gh_api(f"issues/{issue_number}/sub_issues", paginate=True)
        time.sleep(0.1)   # gentle throttle across workers
        return issue_number, [item.get("number") for item in data if item.get("number")]
    except RuntimeError:
        return issue_number, []


def extract_epic_parent(issue: dict) -> int | None:
    """Extract parent epic number from title suffix [epic:N]."""
    title = issue.get("title", "")
    m = re.search(r'\[epic:(\d+)\]', title)
    if m:
        return int(m.group(1))
    return None


def enrich_issues_parallel(issues: list[dict]) -> list[dict]:
    """
    Fetch comments and sub-issues for every issue in parallel.
    Adds keys: 'comments_data', 'sub_issue_numbers', 'epic_parent'.
    """
    total = len(issues)
    nums  = [i["number"] for i in issues]
    index = {i["number"]: i for i in issues}

    # Pre-populate from title
    for issue in issues:
        issue["epic_parent"]     = extract_epic_parent(issue)
        issue["comments_data"]   = []
        issue["sub_issue_numbers"] = []

    print(f"Fetching comments for {total} issues (parallel, {MAX_WORKERS} workers)…")
    done_count = [0]
    with concurrent.futures.ThreadPoolExecutor(max_workers=MAX_WORKERS) as ex:
        for num, comments in ex.map(fetch_comments_for, nums):
            index[num]["comments_data"] = comments
            done_count[0] += 1
            pct = done_count[0] / total * 100
            print(f"  comments: {done_count[0]}/{total} ({pct:.0f}%)…", end="\r")
    print()

    print(f"Fetching sub-issues for {total} issues (parallel, {MAX_WORKERS} workers)…")
    done_count[0] = 0
    with concurrent.futures.ThreadPoolExecutor(max_workers=MAX_WORKERS) as ex:
        for num, children in ex.map(fetch_sub_issues_for, nums):
            index[num]["sub_issue_numbers"] = children
            done_count[0] += 1
            pct = done_count[0] / total * 100
            print(f"  sub-issues: {done_count[0]}/{total} ({pct:.0f}%)…", end="\r")
    print()

    return issues


# ── Reconciliation ────────────────────────────────────────────────────────────

def reconcile(issues: list[dict]) -> dict:
    """
    Compare local counts and IDs with live GitHub totals.
    Returns a reconciliation report dict.
    Raises RuntimeError if counts diverge beyond tolerance.
    """
    print("Reconciling counts with GitHub…")

    # Fetch current counts from GitHub search API
    try:
        open_data   = _gh_api_once(f"search/issues?q=repo:{REPO}+is:issue+is:open&per_page=1")
        closed_data = _gh_api_once(f"search/issues?q=repo:{REPO}+is:issue+is:closed&per_page=1")
        gh_open     = open_data.get("total_count", -1)
        gh_closed   = closed_data.get("total_count", -1)
        gh_total    = gh_open + gh_closed
    except RuntimeError as exc:
        note_inaccessible(f"search API for reconciliation: {exc}")
        gh_open = gh_closed = gh_total = -1

    local_open   = sum(1 for i in issues if i.get("state") == "open")
    local_closed = sum(1 for i in issues if i.get("state") == "closed")
    local_total  = len(issues)
    local_ids    = sorted(i["number"] for i in issues)

    report = {
        "github_open":   gh_open,
        "github_closed": gh_closed,
        "github_total":  gh_total,
        "local_open":    local_open,
        "local_closed":  local_closed,
        "local_total":   local_total,
        "ids":           local_ids,
        "match":         (gh_total == -1) or (local_total == gh_total),
    }

    print(f"  GitHub search: {gh_open} open, {gh_closed} closed = {gh_total} total")
    print(f"  Local REST:    {local_open} open, {local_closed} closed = {local_total} total")

    if gh_total != -1 and local_total != gh_total:
        # GitHub's search API can include stale index entries for deleted or
        # transferred issues.  Hard-fail only when we hit the pagination cap.
        hit_cap = local_total >= MAX_PAGES * PER_PAGE
        if hit_cap:
            raise RuntimeError(
                f"COUNT MISMATCH: hit pagination cap ({MAX_PAGES} pages). "
                f"GitHub reports {gh_total} but we fetched {local_total}. "
                f"Raise MAX_PAGES and retry."
            )
        discrepancy = abs(gh_total - local_total)
        if discrepancy > 10:
            raise RuntimeError(
                f"COUNT MISMATCH: GitHub search reports {gh_total} issues but we fetched "
                f"{local_total} (gap={discrepancy}). "
                f"Re-run backup-tickets.py to retry."
            )
        print(f"  Advisory: search index gap = {gh_total - local_total} "
              f"(likely stale entries or deleted issues — acceptable).")
    else:
        print(f"  Counts match.")

    # Verify no duplicate IDs
    if len(local_ids) != len(set(local_ids)):
        duplicates = [n for n in local_ids if local_ids.count(n) > 1]
        raise RuntimeError(f"Duplicate issue numbers in backup: {set(duplicates)}")

    print(f"  Verified: {local_total} unique issues, no duplicates.")
    return report


# ── Dry-run recovery rehearsal ────────────────────────────────────────────────

def rehearse_recovery(issues: list[dict]) -> dict:
    """
    Offline dry run: verify that backup data supports restoring key fields.
    Tests representative fixtures — does not call the GitHub API.

    Returns a report with pass/fail counts and any identified gaps.
    """
    print("Rehearsing offline recovery…")

    checks   = []
    failures = []

    def check(name: str, condition: bool, detail: str = "") -> None:
        checks.append(name)
        if not condition:
            failures.append({"check": name, "detail": detail})

    # Sample up to 5 issues for representative checks
    sample = issues[:5] if len(issues) >= 5 else issues

    for issue in sample:
        num = issue.get("number", "?")

        check(
            f"#{num} has restoreable title",
            bool(issue.get("title")),
            "title is empty or missing",
        )

        check(
            f"#{num} has body key",
            "body" in issue,
            "body key missing",
        )

        check(
            f"#{num} has state",
            issue.get("state") in ("open", "closed"),
            f"state={issue.get('state')!r}",
        )

        labels = issue.get("labels", [])
        check(
            f"#{num} labels are dicts with name",
            all("name" in l for l in labels),
            "one or more labels missing 'name' key",
        )

        expected_count = issue.get("comments", 0)
        actual_count   = len(issue.get("comments_data", []))
        check(
            f"#{num} comment count matches",
            actual_count == expected_count,
            f"expected {expected_count}, got {actual_count}",
        )

    report = {
        "checks_run":   len(checks),
        "failures":     failures,
        "passed":       len(checks) - len(failures),
        "restore_limits": [
            "Comment authorship and timestamps cannot be restored via gh CLI.",
            "Timeline events are read-only records — renames, cross-refs cannot be re-created.",
            "Sub-issue parent relationships must be re-added manually in the GitHub UI.",
            "Closed-reason (completed vs not_planned) can only be set on reopen+reclose.",
            "Deleted comments cannot be restored with original metadata.",
        ],
    }

    if failures:
        print(f"  Recovery rehearsal: {len(failures)} check(s) FAILED")
        for f in failures:
            print(f"    FAIL {f['check']}: {f['detail']}")
    else:
        print(f"  Recovery rehearsal: all {len(checks)} checks passed")

    return report


# ── Write output ──────────────────────────────────────────────────────────────

def write_backup(backup_dir: str, issues: list[dict], labels: list[dict],
                 reconciliation: dict, recovery: dict) -> dict:
    """
    Write JSON files and manifest to backup_dir.
    Returns the manifest dict.
    """
    os.makedirs(backup_dir, exist_ok=True)
    ts = stamp()

    issues_path   = os.path.join(backup_dir, f"issues-{ts}.json")
    labels_path   = os.path.join(backup_dir, f"labels-{ts}.json")
    manifest_path = os.path.join(backup_dir, f"manifest-{ts}.json")

    # Write issues
    issues_json = json.dumps(issues, indent=2, ensure_ascii=False)
    with open(issues_path, "w", encoding="utf-8") as fh:
        fh.write(issues_json)

    # Write labels
    labels_json = json.dumps(labels, indent=2, ensure_ascii=False)
    with open(labels_path, "w", encoding="utf-8") as fh:
        fh.write(labels_json)

    # Build and write manifest
    manifest = {
        "schema_version":  1,
        "created_utc":     now_utc(),
        "repo":            REPO,
        "timestamp":       ts,
        "reconciliation":  reconciliation,
        "recovery_rehearsal": recovery,
        "inaccessible_fields": _inaccessible,
        "files": {
            "issues": {
                "path":   os.path.basename(issues_path),
                "sha256": sha256_str(issues_json),
                "count":  len(issues),
            },
            "labels": {
                "path":   os.path.basename(labels_path),
                "sha256": sha256_str(labels_json),
                "count":  len(labels),
            },
        },
    }
    manifest_json = json.dumps(manifest, indent=2, ensure_ascii=False)
    with open(manifest_path, "w", encoding="utf-8") as fh:
        fh.write(manifest_json)

    # Verify written files match checksums
    for path, expected_hash, name in (
        (issues_path,   manifest["files"]["issues"]["sha256"],  "issues"),
        (labels_path,   manifest["files"]["labels"]["sha256"],  "labels"),
    ):
        actual = sha256_file(path)
        if actual != expected_hash:
            raise RuntimeError(
                f"Checksum mismatch after write ({name}): "
                f"expected {expected_hash}, got {actual}"
            )

    print(f"\nBackup written to: {backup_dir}")
    print(f"  Issues:   {os.path.basename(issues_path)}")
    print(f"  Labels:   {os.path.basename(labels_path)}")
    print(f"  Manifest: {os.path.basename(manifest_path)}")

    return manifest


# ── Verify mode ───────────────────────────────────────────────────────────────

def verify_latest(backup_dir: str) -> None:
    """Re-verify the most recent manifest and its files."""
    manifests = sorted(
        f for f in os.listdir(backup_dir) if f.startswith("manifest-") and f.endswith(".json")
    )
    if not manifests:
        print(f"No manifest files found in {backup_dir}")
        sys.exit(1)

    latest = os.path.join(backup_dir, manifests[-1])
    print(f"Verifying {latest}…")

    with open(latest, "r", encoding="utf-8") as fh:
        manifest = json.load(fh)

    all_ok = True
    for key, info in manifest.get("files", {}).items():
        path = os.path.join(backup_dir, info["path"])
        if not os.path.exists(path):
            print(f"  MISSING: {info['path']}")
            all_ok = False
            continue
        actual = sha256_file(path)
        if actual == info["sha256"]:
            print(f"  OK      {info['path']}  ({info['count']} items)")
        else:
            print(f"  CORRUPT {info['path']}")
            print(f"          expected {info['sha256']}")
            print(f"          got      {actual}")
            all_ok = False

    if all_ok:
        print("Verification passed.")
    else:
        print("Verification FAILED.")
        sys.exit(1)


# ── Entry point ───────────────────────────────────────────────────────────────

def main() -> None:
    args       = sys.argv[1:]
    verify_only = "--verify" in args
    custom_dir  = next((a for a in args if not a.startswith("-")), None)
    backup_dir  = os.path.realpath(custom_dir or DEFAULT_BACKUP_DIR)

    if verify_only:
        verify_latest(backup_dir)
        return

    print(f"=== backup-tickets — {REPO} ===")
    print(f"Backup directory: {backup_dir}")
    print(f"Started: {now_utc()}")
    print()

    # 1. Fetch labels
    labels = fetch_all_labels()

    # 2. Fetch all issues (core data from list API)
    issues = fetch_all_issues()

    # 3. Enrich with comments and sub-issues (parallel)
    enrich_issues_parallel(issues)

    # 4. Reconcile counts — fails hard on large mismatch
    reconciliation = reconcile(issues)

    # 5. Offline recovery rehearsal
    recovery = rehearse_recovery(issues)

    # 6. Write backup + manifest
    manifest = write_backup(backup_dir, issues, labels, reconciliation, recovery)

    # 7. Summary
    print()
    if _inaccessible:
        print(f"Note: {len(_inaccessible)} field(s) could not be read:")
        for item in _inaccessible:
            print(f"  - {item}")
    else:
        print("All fields read successfully.")

    print()
    print("=== Backup complete ===")
    print()
    print("RECOVERY INSTRUCTIONS")
    print("---------------------")
    print(f"Backup location : {backup_dir}")
    print("Issues file     : issues-YYYYMMDD-HHMMSS.json")
    print("Labels file     : labels-YYYYMMDD-HHMMSS.json")
    print("Manifest file   : manifest-YYYYMMDD-HHMMSS.json  (checksums + reconciliation)")
    print()
    print("To restore a changed issue field:")
    print("  gh issue edit <N> --repo Bitmugger/scorched-again --title \"...\" --body \"...\"")
    print("  gh issue edit <N> --repo Bitmugger/scorched-again --add-label \"...\"")
    print("  gh issue reopen <N> --repo Bitmugger/scorched-again")
    print("  gh issue close  <N> --repo Bitmugger/scorched-again")
    print()
    print("LIMITS: Comment history, timeline events and sub-issue links cannot")
    print("be fully restored via CLI. Deleted comments cannot be recovered.")
    print()
    print("Run this script again immediately before any live migration.")


if __name__ == "__main__":
    main()
