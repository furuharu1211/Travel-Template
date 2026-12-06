CREATE TABLE IF NOT EXISTS expense_trips (
 trip_id TEXT PRIMARY KEY,
 version INTEGER NOT NULL DEFAULT 0,
 payload TEXT NOT NULL DEFAULT '{"rates":{},"expenses":[],"payments":[]}'
);
