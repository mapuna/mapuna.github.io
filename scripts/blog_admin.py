"""Review comments and analyze traffic using the owner's Wrangler login."""

import argparse
import csv
import json
import os
import subprocess
import sys
from datetime import date
from pathlib import Path

WORKER = Path(__file__).resolve().parents[1] / "worker"


def query(sql, local):
    cli = WORKER / "node_modules/.bin/wrangler"
    if not cli.is_file() or not (WORKER / "wrangler.jsonc").is_file():
        sys.exit("Configure Wrangler and D1 first. See docs/comments-and-analytics.md.")
    result = subprocess.run(
        [cli, "d1", "execute", "DB",
         "--local" if local else "--remote", "--json", "--command", sql],
        cwd=WORKER, text=True, stdout=subprocess.PIPE, check=True, timeout=45,
        env={**os.environ, "WRANGLER_SEND_METRICS": "false"},
    )
    return json.loads(result.stdout)[0]["results"]


def report_sql(days, *, end=None):
    if type(days) is not int or not 1 <= days <= 3660:
        raise ValueError("Choose a period of 1 to 3660 days.")
    if end is not None and type(end) is not date:
        raise ValueError("Expected a calendar date.")
    # Wrangler takes a single SQL string. Only interpolate normalized dates
    # and bounded integers, never a request field or a comment.
    until = "'now'" if end is None else f"'{end.isoformat()}'"
    return f"""
        WITH counts AS (
            SELECT day, page, event, count FROM metrics
            WHERE day BETWEEN date({until}, '-{days - 1} days') AND date({until})
            UNION ALL
            SELECT date(created), page, 'comment', 1 FROM comments
            WHERE approved = 1 AND created >= date({until}, '-{days - 1} days')
              AND created < date({until}, '+1 day')
        )
        SELECT day, page,
               SUM(count * (event = 'visit')) AS entries,
               SUM(count * (event IN ('view', 'visit'))) AS views,
               SUM(count * (event = 'minute')) AS visible_60s,
               SUM(count * (event = 'end')) AS reached_end,
               SUM(count * (event = 'comment')) AS comments
        FROM counts GROUP BY day, page ORDER BY day, page
    """


def report(rows, export):
    fields = ["entries", "views", "visible_60s", "reached_end", "comments"]
    if export:
        writer = csv.DictWriter(sys.stdout, fieldnames=["day", "page", *fields])
        writer.writeheader()
        writer.writerows(rows)
        return
    if not rows:
        print("No activity in this period.")
        return
    totals = {}
    for row in rows:
        counts = totals.setdefault(row["page"], [0] * len(fields))
        for i, field in enumerate(fields):
            counts[i] += row[field]
    print(" Entries    Views      60s      End Approved  Page")
    for page, counts in sorted(totals.items(), key=lambda item: -item[1][1]):
        print(" ".join(f"{n:8}" for n in counts), page)
    print(" ".join(f"{sum(col):8}" for col in zip(*totals.values())), "All pages")


def review(local, published):
    rows = query(
        "SELECT id, created, page, author, body FROM comments "
        f"WHERE approved = {int(published)} ORDER BY id", local,
    )
    if not rows:
        print("No comments to review.")
    for row in rows:
        # Escape terminal control characters and keep the prompt separate.
        print(f"\n#{row['id']}  {row['created']} UTC  {row['page']}")
        print("Name   ", repr(row["author"]))
        print("Comment", repr(row["body"]))
        options = "[d]elete" if published else "[a]pprove, [d]elete"
        action = input(f"{options}, [s]kip, [q]uit? ").strip().lower()
        if action == "q":
            return
        if action == "a" and not published:
            command = "UPDATE comments SET approved = 1"
        elif action == "d" and input("Type delete to confirm: ") == "delete":
            command = "DELETE FROM comments"
        else:
            continue
        query(f"{command} WHERE id = {int(row['id'])} AND approved = {int(published)}", local)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--local", action="store_true", help="Use the local test database")
    commands = parser.add_subparsers(dest="command", required=True)
    dashboard = commands.add_parser("dashboard", help="Open the private dashboard on this computer")
    dashboard.add_argument("--no-open", action="store_true", help="Only print the private link")
    stats = commands.add_parser("report")
    stats.add_argument("--days", type=int, default=30)
    stats.add_argument("--csv", action="store_true", help="Export daily counts by page")
    moderate = commands.add_parser("review")
    moderate.add_argument("--published", action="store_true", help="Review published comments")
    args = parser.parse_args()
    if args.command == "dashboard":
        if __package__:
            from .dashboard import serve
        else:
            from dashboard import serve
        serve(args.local, args.no_open)
    elif args.command == "review":
        review(args.local, args.published)
    else:
        try:
            sql = report_sql(args.days)
        except ValueError as exc:
            parser.error(str(exc))
        report(query(sql, args.local), args.csv)


if __name__ == "__main__":
    main()
