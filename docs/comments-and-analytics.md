# Comments and Analytics

GitHub Pages serves the posts. A Cloudflare Worker receives comments and
counts page views. Both go to a D1 database in your Cloudflare account.
Only approved comments can be read through the Worker. The review and
report commands use your Cloudflare login to query D1 directly. Keep
database access limited to your own account.

## One-Time Setup

1. In your [Cloudflare dashboard](https://dash.cloudflare.com/), create a
   [Managed Turnstile widget](https://developers.cloudflare.com/turnstile/get-started/widget-management/dashboard/)
   for `mapuna.github.io`. Keep the site key and secret key separate. The
   site key goes in the page. Only the Worker needs the secret.
2. From the repository root, use Node.js 24 and npm to install Wrangler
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
   npx wrangler secret put TURNSTILE_SECRET
   cd ..
   ```

   Paste the secret at the last prompt. The Worker rejects submissions until
   the secret is set. Save the generated `worker/wrangler.jsonc` privately
   for use on another machine. It contains the database binding. On a new
   machine, restore it, install Wrangler in `worker/` and log in again.
3. In the [repository's Actions variables](https://github.com/mapuna/mapuna.github.io/settings/variables/actions),
   create `BLOG_WORKER_URL` with the HTTPS origin printed by deploy
   (e.g. `https://bits-and-priors.example.workers.dev`, no trailing slash)
   and `TURNSTILE_SITE_KEY` with the public site key. Both values appear
   in the HTML. Keep the secret key out of GitHub and the repository.
4. Publish the site through the usual workflow. Changes to variables take
   effect on the next build. If both are absent, the site omits the script.
   The script also skips local previews. To disable both features, remove
   both variables and rebuild. This leaves the Worker and data in place.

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

The Worker checks a hidden field, limits request sizes and verifies the
[Turnstile token](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)
including its hostname and action. It allows about five submissions per IP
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
node --test tests/*.test.mjs
quarto render
python scripts/check_math.py _site
```

The Worker tests use an in-memory SQLite database and simulated Turnstile
responses. For a separate local D1 database, run
`npx wrangler d1 execute DB --local --file schema.sql` from `worker/` with
the database binding configured. Use `python scripts/blog_admin.py --local report`
from the repository root to inspect it.
