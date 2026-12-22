-- Run once on a fresh project after creating the private bucket in Storage.
BEGIN;
SELECT pg_advisory_xact_lock(45100719);
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM storage.buckets
    WHERE id = 'flowershop-images' AND public = false
      AND file_size_limit = 8388608
      AND allowed_mime_types @> ARRAY['image/jpeg','image/png']::text[]
      AND cardinality(allowed_mime_types) = 2
  ) THEN
    RAISE EXCEPTION 'Check flowershop-images bucket: private, 8 MiB, image/jpeg and image/png';
  END IF;
END $$;

CREATE SCHEMA flowershop;
REVOKE ALL ON SCHEMA flowershop FROM PUBLIC, anon, authenticated;

CREATE TABLE flowershop.sessions (
  id text PRIMARY KEY, state text, state_until integer, account text, username text, token text, expires integer
);
CREATE TABLE flowershop.images (
  id text PRIMARY KEY, owner text NOT NULL REFERENCES flowershop.sessions(id), mime text NOT NULL, readable_until integer NOT NULL DEFAULT 0
);
CREATE TABLE flowershop.posts (
  id text PRIMARY KEY REFERENCES flowershop.images(id), owner text NOT NULL REFERENCES flowershop.sessions(id),
  account text NOT NULL, caption text NOT NULL, stage text NOT NULL DEFAULT 'queued', container text, media text, permalink text,
  message text, lease text, lease_until integer NOT NULL DEFAULT 0, created integer NOT NULL,
  rowid bigint GENERATED ALWAYS AS IDENTITY
);
CREATE INDEX posts_owner ON flowershop.posts(owner, created DESC, rowid DESC);

CREATE SCHEMA IF NOT EXISTS flowershop_migrations;
CREATE TABLE IF NOT EXISTS flowershop_migrations.applied (name text PRIMARY KEY);
INSERT INTO flowershop_migrations.applied (name) VALUES ('0001_flowershop.sql');
COMMIT;

SELECT table_name FROM information_schema.tables
WHERE table_schema = 'flowershop' ORDER BY table_name;
