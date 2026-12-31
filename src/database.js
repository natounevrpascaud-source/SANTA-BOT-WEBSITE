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
  frozen INTEGER DEFAULT 0,
  freeze_reason TEXT,
  hwid TEXT,
  previous_hwid TEXT,
  hwid_reset_pending INTEGER DEFAULT 0,
  script_name TEXT
);

CREATE TABLE IF NOT EXISTS scripts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT UNIQUE NOT NULL,
  code TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS blacklist (
  discord_id TEXT NOT NULL,
  script_name TEXT,
  reason TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (discord_id, script_name)
);

CREATE TABLE IF NOT EXISTS whitelist (
  discord_id TEXT NOT NULL,
  script_name TEXT,
  reason TEXT,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (discord_id, script_name)
);

CREATE TABLE IF NOT EXISTS ticket_counters (
  type TEXT PRIMARY KEY,
  number INTEGER NOT NULL
);
`);

// Migration auto pour les anciennes bases (ajoute les colonnes manquantes)
function addColumnIfMissing(table, column, type) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
}

addColumnIfMissing("keys", "script_name", "TEXT");
addColumnIfMissing("keys", "freeze_reason", "TEXT");
addColumnIfMissing("keys", "hwid", "TEXT");
addColumnIfMissing("keys", "previous_hwid", "TEXT");
addColumnIfMissing("keys", "hwid_reset_pending", "INTEGER DEFAULT 0");

addColumnIfMissing("blacklist", "script_name", "TEXT");
addColumnIfMissing("whitelist", "script_name", "TEXT");

module.exports = db;
