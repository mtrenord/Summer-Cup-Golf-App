CREATE TABLE registration_email_alerts (
 registration_id INTEGER NOT NULL,
 admin_id INTEGER NOT NULL REFERENCES players(id),
 submitted INTEGER NOT NULL,
 claim TEXT,
 claim_until INTEGER,
 sent INTEGER,
 PRIMARY KEY (registration_id,admin_id)
);
--> statement-breakpoint
CREATE TRIGGER queue_registration_email_alerts
AFTER INSERT ON registrations
BEGIN
 INSERT INTO registration_email_alerts(registration_id,admin_id,submitted)
 SELECT NEW.id,id,NEW.submitted FROM players WHERE admin=1 AND active=1;
END;
