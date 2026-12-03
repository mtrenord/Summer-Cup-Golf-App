CREATE TABLE golf_course_catalog (
 provider_id TEXT PRIMARY KEY,
 body TEXT NOT NULL,
 refreshed INTEGER NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX records_golf_course_tee ON records(
 json_extract(body,'$.provider.id'),json_extract(body,'$.provider.teeKey')
) WHERE kind='course' AND json_extract(body,'$.provider.id') IS NOT NULL;
--> statement-breakpoint
CREATE TABLE golf_course_requests (
 id INTEGER PRIMARY KEY AUTOINCREMENT,
 provider_id TEXT NOT NULL,
 tee_key TEXT NOT NULL,
 course_name TEXT NOT NULL,
 tee_name TEXT NOT NULL,
 rating_group TEXT NOT NULL,
 requested INTEGER NOT NULL,
 status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','declined')),
 resolved INTEGER,
 resolved_by INTEGER,
 course_id INTEGER
);
--> statement-breakpoint
CREATE UNIQUE INDEX golf_course_requests_pending ON golf_course_requests(provider_id,tee_key) WHERE status='pending';
--> statement-breakpoint
CREATE TABLE golf_course_cache (key TEXT PRIMARY KEY, body TEXT NOT NULL, expires INTEGER NOT NULL);
--> statement-breakpoint
CREATE TABLE golf_course_limits (scope TEXT PRIMARY KEY, bucket INTEGER NOT NULL, count INTEGER NOT NULL);
