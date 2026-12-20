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

