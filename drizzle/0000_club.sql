CREATE TABLE players (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, subject TEXT UNIQUE, name TEXT NOT NULL, hcp INTEGER NOT NULL, admin INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE TABLE records (id INTEGER PRIMARY KEY, kind TEXT NOT NULL, body TEXT NOT NULL, revision INTEGER NOT NULL DEFAULT 0);
--> statement-breakpoint
CREATE INDEX records_kind ON records(kind);
--> statement-breakpoint
CREATE TABLE settings (k TEXT PRIMARY KEY, value INTEGER);
