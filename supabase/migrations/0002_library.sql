ALTER TABLE flowershop.images ADD COLUMN library TEXT;
CREATE INDEX images_library ON flowershop.images(library);
CREATE TABLE flowershop.schedules (
  account TEXT PRIMARY KEY, owner TEXT NOT NULL REFERENCES flowershop.sessions(id),
  due INTEGER NOT NULL, daily INTEGER NOT NULL, image TEXT REFERENCES flowershop.images(id),
  lease TEXT, retry INTEGER NOT NULL DEFAULT 0, message TEXT, last_run INTEGER,
  turn INTEGER NOT NULL DEFAULT 0
);
ALTER TABLE flowershop.schedules ENABLE ROW LEVEL SECURITY;
CREATE TABLE flowershop.scheduler_config (
  singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
  secret text NOT NULL DEFAULT gen_random_uuid()::text,
  endpoint text NOT NULL
);
ALTER TABLE flowershop.scheduler_config ENABLE ROW LEVEL SECURITY;
