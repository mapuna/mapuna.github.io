"""Private, loopback-only UI for the blog owner's Wrangler session."""

import json
import secrets
import subprocess
import threading
import time
import webbrowser
from datetime import date, datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

if __package__:
    from . import blog_admin
    from .build_manifest import collect_posts
else:
    import blog_admin
    from build_manifest import collect_posts

ROOT = Path(__file__).resolve().parents[1]
UI = ROOT / "scripts/dashboard_ui"
ASSETS = {
    "/": (UI / "index.html", "text/html; charset=utf-8"),
    "/app.js": (UI / "app.js", "text/javascript; charset=utf-8"),
    "/style.css": (UI / "style.css", "text/css; charset=utf-8"),
    **{"/" + name: (ROOT / "fonts" / name, "font/woff2") for name in (
        "source-serif-4-600.woff2", "jetbrains-mono-400.woff2",
        "inter-400.woff2", "inter-600.woff2",
    )},
}
IDLE_SECONDS = 30 * 60
PAGE_SIZE = 25


def require(condition):
    if not condition:
        raise ValueError("Invalid selection")


def valid_id(value):
    return type(value) is int and 0 < value < 2**53


def dispatch(path, data, query):
    """Select a fixed operation. The browser has no general SQL interface."""
    require(isinstance(data, dict))
    if path == "/api/report":
        start = date.fromisoformat(data["start"])
        end = date.fromisoformat(data["end"])
        days = (end - start).days + 1
        require(1 <= days <= 366 and end <= datetime.now(timezone.utc).date())
        rows = query(blog_admin.report_sql(days, end=end))
        titles = {"/": "Home", "/about.html": "About"}
        titles.update({p["href"]: p["title"] for p in collect_posts(ROOT)})
        return {"rows": rows, "titles": titles}

    published = data["published"]
    require(type(published) is bool)
    state = int(published)
    if path == "/api/comments":
        before = data.get("before", 2**53 - 1)
        require(valid_id(before))
        items = query(
            "SELECT id, page, author, created, body FROM comments "
            f"WHERE approved = {state} AND id < {before} "
            f"ORDER BY id DESC LIMIT {PAGE_SIZE + 1}"
        )
        return {"items": items[:PAGE_SIZE], "more": len(items) > PAGE_SIZE}
    require(path == "/api/moderate")
    ident = data["id"]
    require(valid_id(ident))
    if data["action"] == "approve" and not published:
        operation = "UPDATE comments SET approved = 1"
    elif data["action"] == "delete":
        operation = "DELETE FROM comments"
    else:
        raise ValueError("Invalid operation")
    rows = query(f"{operation} WHERE id = {ident} AND approved = {state} RETURNING id")
    return {"changed": bool(rows)}


class Handler(BaseHTTPRequestHandler):
    timeout = 8

    def log_message(self, *args):
        # Even invalid URLs and requests should stay out of terminal logs.
        pass

    def reply(self, status, body=b"", content_type="application/json"):
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("Referrer-Policy", "no-referrer")
        self.send_header("Cross-Origin-Resource-Policy", "same-origin")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.send_header("X-Frame-Options", "DENY")
        self.send_header("Content-Security-Policy",
                         "default-src 'none'; script-src 'self'; style-src 'self'; "
                         "font-src 'self'; connect-src 'self'; img-src 'self' data:; "
                         "base-uri 'none'; frame-ancestors 'none'; form-action 'none'")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.headers.get_all("Host") != [self.server.host]:
            return self.reply(403)
        if self.path not in ASSETS:
            return self.reply(404)
        asset, mime = ASSETS[self.path]
        self.reply(200, asset.read_bytes(), mime)

    def do_POST(self):
        server = self.server
        if (self.headers.get_all("Host") != [server.host]
                or self.headers.get_all("Origin") != [server.origin]
                or self.headers.get("Sec-Fetch-Site", "same-origin") != "same-origin"
                or not secrets.compare_digest(self.headers.get("Authorization", "").encode(),
                                              server.bearer)):
            return self.reply(403)
        if self.path not in ("/api/report", "/api/comments", "/api/moderate"):
            return self.reply(404)
        if self.headers.get_content_type() != "application/json" or "Transfer-Encoding" in self.headers:
            return self.reply(415)
        try:
            size = int(self.headers.get("Content-Length", "0"))
            require(0 < size <= 1024)
            data = json.loads(self.rfile.read(size))
        except (ValueError, RecursionError):
            return self.reply(400)
        if not server.busy.acquire(blocking=False):
            return self.reply(409)
        try:
            if time.monotonic() >= server.expires:
                return self.reply(401)
            result = dispatch(self.path, data, server.query)
            server.expires = time.monotonic() + IDLE_SECONDS
            self.reply(200, json.dumps({**result, "local": server.local}).encode())
        except (json.JSONDecodeError, OSError, subprocess.SubprocessError, SystemExit):
            self.reply(502)
        except (KeyError, ValueError, TypeError):
            self.reply(400)
        finally:
            server.busy.release()


class Dashboard(ThreadingHTTPServer):
    def __init__(self, local=False):
        super().__init__(("127.0.0.1", 0), Handler)
        self.host = f"127.0.0.1:{self.server_port}"
        self.origin = "http://" + self.host
        self.local = local
        # ponytail: One Wrangler query at a time. Queue requests if several tabs need access.
        self.busy = threading.Lock()
        self.expires = time.monotonic() + IDLE_SECONDS
        self.bearer = ("Bearer " + secrets.token_urlsafe(32)).encode()

    def query(self, sql):
        return blog_admin.query(sql, self.local)


def serve(local, no_open):
    with Dashboard(local) as server:
        url = server.origin + "/#" + server.bearer.decode().removeprefix("Bearer ")
        print("Private dashboard ·", "Local test database" if local else "Cloudflare D1")
        print("Keep this link private. Reopen it if you reload the tab.")
        print(url, flush=True)
        print("Press Ctrl+C to stop. The session closes after 30 minutes without a data request.")
        if not no_open:
            webbrowser.open(url)
        server.timeout = 1
        try:
            while time.monotonic() < server.expires:
                server.handle_request()
        except KeyboardInterrupt:
            pass
        print("Dashboard closed.")
