CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    page TEXT NOT NULL,
    created TEXT NOT NULL DEFAULT (datetime('now')),
    author TEXT NOT NULL,
    body TEXT NOT NULL,
    approved INTEGER NOT NULL DEFAULT 0 CHECK (approved IN (0, 1))
);
CREATE INDEX IF NOT EXISTS thread ON comments(approved, page, id);

CREATE TABLE IF NOT EXISTS metrics (
    day TEXT NOT NULL DEFAULT (date('now')),
    page TEXT NOT NULL,
    event TEXT NOT NULL,
    count INTEGER NOT NULL DEFAULT 1,
    PRIMARY KEY (day, page, event)
) WITHOUT ROWID;
