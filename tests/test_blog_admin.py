import sqlite3
from contextlib import closing

import pytest

from scripts import blog_admin as admin


@pytest.fixture
def db(monkeypatch):
    with closing(sqlite3.connect(":memory:")) as db:
        db.row_factory = sqlite3.Row
        db.executescript((admin.WORKER / "schema.sql").read_text())
        db.execute("INSERT INTO comments(page, author, body) VALUES ('/', 'reader', 'hello')")
        monkeypatch.setattr(admin, "query", lambda sql, local: db.execute(sql).fetchall())
        yield db


def test_review_and_delete(db, monkeypatch):
    def review(*actions, published=False):
        answers = iter(actions)
        monkeypatch.setattr("builtins.input", lambda prompt: next(answers))
        admin.review(True, published)

    review("")
    assert db.execute("SELECT approved FROM comments").fetchone()[0] == 0
    review("a")
    assert db.execute("SELECT approved FROM comments").fetchone()[0] == 1
    review("d", "n", published=True)
    assert db.execute("SELECT COUNT(*) FROM comments").fetchone()[0] == 1
    review("d", "delete", published=True)
    assert not db.execute("SELECT * FROM comments").fetchall()


def test_daily_report_counts_entries_once_and_omits_pending_comments(db):
    db.executescript("""
        INSERT INTO metrics(page, event, count) VALUES ('/', 'visit', 2), ('/', 'view', 3);
        INSERT INTO metrics(day, page, event) VALUES (date('now','-1 day'), '/', 'visit');
    """)
    rows = db.execute(admin.report_sql(1)).fetchall()
    assert len(rows) == 1
    assert (rows[0]["entries"], rows[0]["views"], rows[0]["comments"]) == (2, 5, 0)
    db.execute("UPDATE comments SET approved = 1")
    assert db.execute(admin.report_sql(1)).fetchone()["comments"] == 1
    assert len(db.execute(admin.report_sql(2)).fetchall()) == 2
