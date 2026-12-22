ALTER TABLE flowershop.sessions ADD COLUMN session_hash text UNIQUE;
ALTER TABLE flowershop.sessions ADD COLUMN valid_until integer NOT NULL DEFAULT 0;
ALTER TABLE flowershop.images ADD COLUMN bytes integer NOT NULL DEFAULT 8388608 CHECK(bytes BETWEEN 1 AND 8388608);
ALTER TABLE flowershop.images ADD COLUMN uploader text;
UPDATE flowershop.images SET uploader=COALESCE(library,(SELECT account FROM flowershop.sessions WHERE flowershop.sessions.id=flowershop.images.owner));
CREATE INDEX images_uploader ON flowershop.images(uploader);
CREATE TABLE flowershop.usage_limits (
  scope text NOT NULL, subject text NOT NULL, period integer NOT NULL, hits integer NOT NULL,
  PRIMARY KEY(scope,subject)
);
CREATE TABLE flowershop.auto_runs (
  account text NOT NULL, day_number integer NOT NULL, image text NOT NULL,
  PRIMARY KEY(account,day_number)
);
CREATE TABLE flowershop.activity (account text NOT NULL,event text NOT NULL,created integer NOT NULL);
CREATE INDEX activity_account ON flowershop.activity(account,created DESC);

-- Serialize concurrent inserts for the same account. Legacy files count as 8 MiB.
CREATE FUNCTION flowershop.check_bytes() RETURNS trigger LANGUAGE plpgsql
SET search_path=pg_catalog AS $$
BEGIN
  IF NEW.uploader IS NULL THEN RAISE EXCEPTION 'missing_uploader'; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.uploader, 45100720));
  IF COALESCE((SELECT SUM(bytes) FROM flowershop.images WHERE uploader=NEW.uploader),0)+NEW.bytes>209715200 THEN
    RAISE EXCEPTION 'image_quota';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER check_bytes BEFORE INSERT ON flowershop.images
FOR EACH ROW EXECUTE FUNCTION flowershop.check_bytes();

REVOKE ALL ON ALL TABLES IN SCHEMA flowershop FROM PUBLIC,anon,authenticated;
GRANT USAGE ON SCHEMA flowershop TO flowershop_runtime;
GRANT SELECT,INSERT,UPDATE ON flowershop.sessions,flowershop.posts,flowershop.schedules,flowershop.usage_limits TO flowershop_runtime;
GRANT SELECT,INSERT,UPDATE,DELETE ON flowershop.images TO flowershop_runtime;
GRANT SELECT,INSERT ON flowershop.auto_runs TO flowershop_runtime;
GRANT INSERT ON flowershop.activity TO flowershop_runtime;
GRANT SELECT(secret) ON flowershop.scheduler_config TO flowershop_runtime;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA flowershop TO flowershop_runtime;
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['sessions','posts','images','schedules','usage_limits','activity','auto_runs','scheduler_config'] LOOP
    EXECUTE format('ALTER TABLE flowershop.%I ENABLE ROW LEVEL SECURITY',t);
    EXECUTE format('CREATE POLICY runtime_access ON flowershop.%I TO flowershop_runtime USING (true) WITH CHECK (true)',t);
  END LOOP;
END $$;
