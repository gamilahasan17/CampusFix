-- CampusFix schema (SQLite). Safe to run on every start: IF NOT EXISTS.
-- Constraints are a second line of defence; the server validates first.

CREATE TABLE IF NOT EXISTS requests (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  requester_name TEXT    NOT NULL CHECK (length(requester_name) BETWEEN 2 AND 80),
  email          TEXT    NOT NULL CHECK (email LIKE '%@msa.edu.eg'),
  location       TEXT    NOT NULL CHECK (length(location) BETWEEN 2 AND 120),
  category       TEXT    NOT NULL CHECK (category IN ('furniture', 'electrical', 'plumbing', 'internet')),
  description    TEXT    NOT NULL CHECK (length(description) BETWEEN 20 AND 1000),
  status         TEXT    NOT NULL DEFAULT 'Pending'
                         CHECK (status IN ('Pending', 'In Progress', 'Resolved')),
  created_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at     TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

CREATE INDEX IF NOT EXISTS idx_requests_status ON requests (status);
CREATE INDEX IF NOT EXISTS idx_requests_category ON requests (category);

-- Staff / admin accounts. Passwords are never stored: only a random salt and
-- an scrypt-derived hash (Lecture 11).
CREATE TABLE IF NOT EXISTS staff (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  username   TEXT NOT NULL UNIQUE CHECK (length(username) BETWEEN 3 AND 40),
  role       TEXT NOT NULL CHECK (role IN ('staff', 'admin')),
  salt       TEXT NOT NULL,
  hash       TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;

-- Audit trail: one row per accepted status change.
CREATE TABLE IF NOT EXISTS status_history (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  request_id  INTEGER NOT NULL REFERENCES requests (id) ON DELETE CASCADE,
  from_status TEXT    NOT NULL,
  to_status   TEXT    NOT NULL,
  changed_by  TEXT    NOT NULL,
  changed_at  TEXT    NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
) STRICT;
