# Comments and Analytics

GitHub Pages serves the posts. A Cloudflare Worker receives comments and
counts page views. Both go to a D1 database in your Cloudflare account.
Only approved comments can be read through the Worker. The dashboard and
command-line tools use your Wrangler login to query D1 directly. Keep
database access limited to your own account.

## Private Dashboard

After setup, run this from the repository root.

```bash
.venv/bin/python scripts/blog_admin.py dashboard
```

The dashboard opens in your browser. Choose a date range and select a page
in **Page Rankings** to see its traffic and engagement. **Export CSV** uses
the selected dates and page. Visits estimate sessions, so one reader can
account for several visits.

**Comments** shows the queue across all dates. Approving a comment makes
it public immediately. Deleting one removes it permanently. To practise
with a local database, put `--local` before `dashboard`.

The server listens only on `127.0.0.1`. Wrangler runs on your computer
and keeps your Cloudflare credentials out of the browser. The dashboard
uses a fresh private link on each launch and sets no cookies. Keep the
link private and reopen it from the terminal if you reload the tab.
Add `--no-open` after `dashboard` to choose a browser yourself.

Close the tab and press Ctrl+C in the terminal when finished. The server
also stops after 30 minutes without a data request. Leave the port private.
There is no public admin route to protect with nginx.

## One-Time Setup

1. From the repository root, use Node.js 24 and npm to install Wrangler
   locally. Choose your own Cloudflare account at login. If prompted,
   register a workers.dev subdomain.

   ```bash
   cd worker
   npm install --prefix . --no-save --package-lock=false wrangler@4
   cp wrangler.example.jsonc wrangler.jsonc
   npx wrangler login
   npx wrangler d1 create bits-and-priors --binding DB --update-config
   npx wrangler d1 execute DB --remote --file schema.sql
   npx wrangler deploy
   cd ..
   ```

   Save the generated `worker/wrangler.jsonc` privately for use on another
   machine. It contains the database binding. On a new machine, restore it,
   install Wrangler in `worker/` and log in again.
2. In the [repository's Actions variables](https://github.com/mapuna/mapuna.github.io/settings/variables/actions),
   set `BLOG_WORKER_URL` to the HTTPS origin printed by deploy
   (e.g. `https://bits-and-priors.mapuna.workers.dev`, no trailing slash).
3. Publish through the usual workflow. Removing this variable and rebuilding
   disables comments and analytics on the blog. Local previews skip both.
   The Worker and data remain in your account.

Future posts need no additional metadata. Keep slugs to lowercase ASCII
letters, digits and hyphens, starting with a letter or digit, up to 120
characters. The URL identifies the thread. Changing the slug starts a
new thread and a separate row in the report. To publish changes to the
Worker itself, run `npx wrangler deploy` from `worker/`.

## Comment Review

Run these commands from the repository root.

```bash
python scripts/blog_admin.py review
python scripts/blog_admin.py review --published
```

The first command lists pending comments. Enter `a` to approve, `s` to
defer, `d` to delete or `q` to quit. The second lets you remove published
comments. Deletion requires confirmation. Check the queue periodically.
There are no email notifications. Author names are self-reported.

For the first live check, submit a short comment under a pseudonym and
reload in a second browser. It should appear only in the review queue.
Approve it, refresh the post, then remove it with `review --published`.
No rebuild is needed.

The Worker checks a hidden field and rejects oversized requests, control
characters, common spam markup and more than three links. It suppresses
duplicate comments on the same post for 24 hours. Both the embedded form and
the separate HTML page use these checks. The separate page needs no
JavaScript. Readers must be able to reach the Worker to use either form.

It allows about five submissions per IP
per minute and 120 other requests per IP per minute. Cloudflare applies
[these limits](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/)
per location. Readers on the same network may share a limit. The browser
displays approved comments as plain text, so URLs remain unlinked.

## Private Reports

```bash
python scripts/blog_admin.py report
python scripts/blog_admin.py report --days 7
python scripts/blog_admin.py report --days 90 --csv > "$HOME/bits-and-priors.csv"
```

The default report covers 30 UTC calendar days including today. It lists
pages by views. The CSV has one row per day and page with activity. Keep
exports outside the repository.

| Column | Meaning |
| --- | --- |
| Entries | Estimated visits starting on this page. A tab starts a visit on its first page view or after 30 minutes between page views. |
| Views | Page loads, including entries and reloads. With session storage blocked, only views count toward traffic. |
| 60s | Post views that accumulated a minute in a visible tab. Time in a hidden tab is excluded. |
| End | Post views where the navigation below the post came into view. |
| Approved | Currently approved comments grouped by submission date. |

For a post with 200 views and 80 end events, 40% of views reached the
navigation. Someone scrolling straight to the comments counts, too. The
minute and end events can come from different readers. Each event counts
at most once per page load, on the day it occurs. These counts cannot
identify unique people or reconstruct reading histories.

Browsers with Global Privacy Control or Do Not Track skip traffic counts.
Disabled JavaScript and blockers can reduce counts. Automated traffic can
inflate them because a public page can submit events. Comment moderation
works independently of traffic measurement.

## Local Checks

```bash
python -m pytest tests/
npm ci --ignore-scripts
node --test tests/*.test.mjs
quarto render
python scripts/check_math.py _site
```

The Worker tests use an in-memory SQLite database. For a separate local D1 database, run
`npx wrangler d1 execute DB --local --file schema.sql` from `worker/` with
the database binding configured. Use `python scripts/blog_admin.py --local report`
from the repository root to inspect it.
