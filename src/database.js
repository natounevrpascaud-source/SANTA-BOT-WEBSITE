const Database = require("better-sqlite3");
const fs = require("fs");

fs.mkdirSync("data", { recursive: true });

const db = new Database("data/santa.db");

db.pragma("journal_mode = WAL");

db.exec(`
CREATE TABLE IF NOT EXISTS keys (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  key TEXT UNIQUE NOT NULL,
  discord_id TEXT,
  duration TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  expires_at INTEGER,
  frozen INTEGER DEFAULT 0
);

CREATE TABLE IF NOT EXISTS scripts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL,
  code TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS blacklist (
  discord_id TEXT PRIMARY KEY,
  reason TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS whitelist (
  discord_id TEXT PRIMARY KEY,
  reason TEXT,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS ticket_counters (
  type TEXT PRIMARY KEY,
  number INTEGER NOT NULL
);
`);

module.exports = db;
