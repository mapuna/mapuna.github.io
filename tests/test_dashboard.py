import json
import sqlite3
import threading
from contextlib import closing
from http.client import HTTPConnection

from scripts.dashboard import Dashboard, ROOT


def test_private_dashboard():
    with Dashboard(local=True) as server, closing(sqlite3.connect(":memory:", check_same_thread=False)) as db:
        db.row_factory = sqlite3.Row
        db.executescript((ROOT / "worker/schema.sql").read_text())
        db.executescript("""
            INSERT INTO metrics VALUES ('2025-01-01', '/', 'visit', 2), ('2025-01-02', '/', 'view', 3);
            INSERT INTO comments(page, author, body, created) VALUES ('/', 'reader', 'hello', '2025-01-01');
        """)
        server.query = lambda sql: [dict(row) for row in db.execute(sql)]
        threading.Thread(target=server.serve_forever, daemon=True).start()

        def post(endpoint, body, **overrides):
            headers = {"Content-Type": "application/json", "Origin": server.origin,
                       "Authorization": server.bearer.decode(), **overrides}
            with closing(HTTPConnection(server.host, timeout=3)) as client:
                client.request("POST", "/api/" + endpoint, json.dumps(body), headers)
                response = client.getresponse()
                assert response.getheader("Cache-Control") == "no-store"
                assert response.getheader("Set-Cookie") is None
                return response.status if response.status != 200 else json.load(response)

        try:
            period = {"start": "2025-01-01", "end": "2025-01-01"}
            assert post("report", period, Authorization="") == 403
            assert post("report", period, Origin="https://example.org") == 403
            assert post("report", period, Host="example.org") == 403
            assert post("report", {**period, "start": "2020-01-01"}) == 400
            row, = post("report", period)["rows"]
            assert (row["views"], row["comments"]) == (2, 0)
            action = {"action": "approve", "id": 1, "published": False}
            assert post("moderate", {**action, "id": "1 OR 1"}) == 400
            assert post("moderate", action)["changed"]
            assert not post("moderate", {**action, "action": "delete"})["changed"]
            assert post("report", period)["rows"][0]["comments"] == 1
            server.expires = 0
            assert post("comments", {"published": True}) == 401
        finally:
            server.shutdown()
