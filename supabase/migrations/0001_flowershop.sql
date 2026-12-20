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
INSERT INTO storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
VALUES ('flowershop-images','flowershop-images',false,8388608,ARRAY['image/jpeg','image/png']);

