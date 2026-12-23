CREATE TABLE IF NOT EXISTS pictures (
  id INTEGER PRIMARY KEY,
  chat INTEGER NOT NULL,
  image TEXT NOT NULL,
  reserved INTEGER NOT NULL,
  UNIQUE(chat, image)
);
CREATE INDEX IF NOT EXISTS pictures_recent ON pictures(chat, id DESC);
