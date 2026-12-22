CREATE TABLE sessions (
 id TEXT PRIMARY KEY, state TEXT, state_until INTEGER, account TEXT, username TEXT, token TEXT, expires INTEGER
);
CREATE TABLE images (
 id TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES sessions(id), mime TEXT NOT NULL, readable_until INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE posts (
 id TEXT PRIMARY KEY REFERENCES images(id), owner TEXT NOT NULL REFERENCES sessions(id), account TEXT NOT NULL,
 caption TEXT NOT NULL, stage TEXT NOT NULL DEFAULT 'queued', container TEXT, media TEXT, permalink TEXT,
 message TEXT, lease TEXT, lease_until INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL
);
CREATE INDEX posts_owner ON posts(owner,created DESC);


ALTER TABLE images ADD COLUMN library TEXT;
CREATE INDEX images_library ON images(library);
CREATE TABLE schedules (
  account TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES sessions(id),
  due INTEGER NOT NULL, daily INTEGER NOT NULL, image TEXT REFERENCES images(id),
  lease TEXT, retry INTEGER NOT NULL DEFAULT 0, message TEXT, last_run INTEGER,
  turn INTEGER NOT NULL DEFAULT 0
);

ALTER TABLE sessions ADD COLUMN session_hash text;
CREATE UNIQUE INDEX session_keys ON sessions(session_hash);
ALTER TABLE sessions ADD COLUMN valid_until integer NOT NULL DEFAULT 0;
ALTER TABLE images ADD COLUMN bytes integer NOT NULL DEFAULT 8388608 CHECK(bytes BETWEEN 1 AND 8388608);
ALTER TABLE images ADD COLUMN uploader text;
UPDATE images SET uploader=COALESCE(library,(SELECT account FROM sessions WHERE sessions.id=images.owner));
CREATE INDEX images_uploader ON images(uploader);
CREATE TABLE usage_limits (
  scope text NOT NULL, subject text NOT NULL, period integer NOT NULL, hits integer NOT NULL,
  PRIMARY KEY(scope,subject)
);
CREATE TABLE auto_runs (
  account text NOT NULL, day_number integer NOT NULL, image text NOT NULL,
  PRIMARY KEY(account,day_number)
);
CREATE TABLE activity (account text NOT NULL,event text NOT NULL,created integer NOT NULL);
CREATE INDEX activity_account ON activity(account,created DESC);
CREATE TRIGGER check_bytes BEFORE INSERT ON images WHEN NEW.uploader IS NOT NULL
  AND COALESCE((SELECT SUM(bytes) FROM images WHERE uploader=NEW.uploader),0)+NEW.bytes>209715200
BEGIN SELECT RAISE(ABORT,'image_quota'); END;
