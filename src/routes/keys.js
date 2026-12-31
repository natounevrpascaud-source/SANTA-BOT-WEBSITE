const express = require("express");
const crypto = require("crypto");
const db = require("../database");

const router = express.Router();

function addColumnIfMissing(table, column, type) {
  const cols = db.prepare(`PRAGMA table_info(${table})`).all().map(c => c.name);
  if (!cols.includes(column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
  }
}
addColumnIfMissing("keys", "hwid", "TEXT");
addColumnIfMissing("keys", "previous_hwid", "TEXT");
addColumnIfMissing("keys", "freeze_reason", "TEXT");
addColumnIfMissing("keys", "hwid_reset_pending", "INTEGER DEFAULT 0");
addColumnIfMissing("keys", "script_name", "TEXT");
addColumnIfMissing("keys", "hwid_cooldown_until", "INTEGER");

function makeKey() {
  const part = () => crypto.randomBytes(2).toString("hex").toUpperCase();
  return `SANTA-${part()}-${part()}-${part()}`;
}

function getExpiry(duration, now) {
  const durations = {
    "1min": 60 * 1000,
    "1h": 60 * 60 * 1000,
    "1d": 24 * 60 * 60 * 1000,
    "3d": 3 * 24 * 60 * 60 * 1000,
    "1month": 30 * 24 * 60 * 60 * 1000,
    "3month": 90 * 24 * 60 * 60 * 1000,
  };
  if (duration === "lifetime") return null;
  if (!durations[duration]) throw new Error("INVALID_DURATION");
  return now + durations[duration];
}

router.post("/", (req, res) => {
  try {
    const { discordId, duration = "lifetime", scriptName = null } = req.body;
    if (!discordId) return res.status(400).json({ message: "DISCORD_ID_REQUIRED" });

    const now = Date.now();
    const expiresAt = getExpiry(duration, now);
    const key = makeKey();

    db.prepare(`
      INSERT INTO keys (key, discord_id, duration, created_at, expires_at, script_name)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(key, discordId, duration, now, expiresAt, scriptName);

    res.json({ success: true, key, duration, expiresAt, scriptName });
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

router.post("/keydrop", (req, res) => {
  try {
    const { count = 1, duration = "1d", scriptName = null } = req.body;
    const n = Math.max(1, Math.min(50, Number(count)));
    const now = Date.now();
    const expiresAt = getExpiry(duration, now);
    const keys = [];

    for (let i = 0; i < n; i++) {
      const key = makeKey();
      db.prepare(`
        INSERT INTO keys (key, discord_id, duration, created_at, expires_at, script_name)
        VALUES (?, NULL, ?, ?, ?, ?)
      `).run(key, duration, now, expiresAt, scriptName);
      keys.push({ key, duration, expiresAt, scriptName });
    }
    res.json({ success: true, keys });
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

router.post("/associate", (req, res) => {
  const { key, discordId, scriptName, duration } = req.body;
  if (!key || !discordId) return res.status(400).json({ message: "MISSING_FIELDS" });

  const cleanKey = String(key).trim().toUpperCase();
  const data = db.prepare("SELECT * FROM keys WHERE key = ?").get(cleanKey);

  if (!data) {
    const now = Date.now();
    let expiresAt = null;
    try { expiresAt = getExpiry(duration || "1d", now); } catch { expiresAt = now + 86400000; }
    db.prepare(`
      INSERT INTO keys (key, discord_id, duration, created_at, expires_at, script_name)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(cleanKey, discordId, duration || "1d", now, expiresAt, scriptName || null);
    return res.json({ success: true, created: true });
  }

  db.prepare(`
    UPDATE keys SET discord_id = ?, script_name = COALESCE(?, script_name)
    WHERE key = ?
  `).run(discordId, scriptName || null, cleanKey);

  res.json({ success: true });
});

router.post("/redeem", (req, res) => {
  const { key, discordId } = req.body;
  if (!key || !discordId) return res.status(400).json({ message: "MISSING_INFORMATION" });

  const cleanKey = String(key).trim().toUpperCase();
  const blocked = db.prepare("SELECT discord_id FROM blacklist WHERE discord_id = ?").get(discordId);
  if (blocked) return res.status(403).json({ message: "USER_BLACKLISTED" });

  let data = db.prepare("SELECT * FROM keys WHERE key = ?").get(cleanKey);
  if (!data) {
    const now = Date.now();
    db.prepare(`
      INSERT INTO keys (key, discord_id, duration, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(cleanKey, discordId, "lifetime", now, null);
    return res.json({ success: true, expiresAt: null, created: true });
  }

  if (data.frozen) return res.status(403).json({ message: "KEY_FROZEN", reason: data.freeze_reason });
  if (data.discord_id && data.discord_id !== discordId) return res.status(403).json({ message: "KEY_ALREADY_REDEEMED" });
  if (data.expires_at && Date.now() >= data.expires_at) return res.status(403).json({ message: "KEY_EXPIRED" });

  db.prepare("UPDATE keys SET discord_id = ? WHERE key = ?").run(discordId, cleanKey);
  res.json({ success: true, expiresAt: data.expires_at });
});

// VERIFY DEVICE — accepte GET (query) et POST (body), renvoie "OK" en texte brut
router.get("/verify-device", (req, res) => {
  const { key, hwid } = req.query;
  if (!key || !hwid) return res.type("text/plain").send("MISSING");

  const cleanKey = String(key).trim().toUpperCase();
  const data = db.prepare("SELECT * FROM keys WHERE key = ?").get(cleanKey);

  if (!data) return res.type("text/plain").send("INVALID");
  if (data.frozen) return res.type("text/plain").send("FROZEN");
  if (data.expires_at && Date.now() >= data.expires_at) return res.type("text/plain").send("EXPIRED");

  if (data.hwid && data.hwid === hwid) {
    return res.type("text/plain").send("OK");
  }

  if (data.previous_hwid && data.previous_hwid === hwid) {
    db.prepare(`UPDATE keys SET frozen = 1, freeze_reason = 'keyshare' WHERE key = ?`).run(cleanKey);
    return res.type("text/plain").send("FROZEN");
  }

  if (!data.hwid) {
    db.prepare("UPDATE keys SET hwid = ? WHERE key = ?").run(hwid, cleanKey);
    return res.type("text/plain").send("OK");
  }

  return res.type("text/plain").send("INVALID");
});

router.post("/verify-device", (req, res) => {
  const key = req.body?.key || req.query?.key;
  const hwid = req.body?.hwid || req.query?.hwid;
  if (!key || !hwid) return res.type("text/plain").send("MISSING");

  const cleanKey = String(key).trim().toUpperCase();
  const data = db.prepare("SELECT * FROM keys WHERE key = ?").get(cleanKey);

  if (!data) return res.type("text/plain").send("INVALID");
  if (data.frozen) return res.type("text/plain").send("FROZEN");
  if (data.expires_at && Date.now() >= data.expires_at) return res.type("text/plain").send("EXPIRED");

  if (data.hwid && data.hwid === hwid) {
    return res.type("text/plain").send("OK");
  }

  if (data.previous_hwid && data.previous_hwid === hwid) {
    db.prepare(`UPDATE keys SET frozen = 1, freeze_reason = 'keyshare' WHERE key = ?`).run(cleanKey);
    return res.type("text/plain").send("FROZEN");
  }

  if (!data.hwid) {
    db.prepare("UPDATE keys SET hwid = ? WHERE key = ?").run(hwid, cleanKey);
    return res.type("text/plain").send("OK");
  }

  return res.type("text/plain").send("INVALID");
});

router.post("/reset-hwid", (req, res) => {
  const { key, discordId } = req.body;
  if (!key && !discordId) return res.status(400).json({ message: "KEY_OR_DISCORD_ID_REQUIRED" });

  let targets = [];
  if (key) {
    const data = db.prepare("SELECT * FROM keys WHERE key = ?").get(key);
    if (data) targets.push(data);
  } else {
    targets = db.prepare("SELECT * FROM keys WHERE discord_id = ?").all(discordId);
  }
  if (!targets.length) return res.status(404).json({ message: "NO_KEY_FOUND" });

  for (const data of targets) {
    if (data.frozen) continue;
    const now = Date.now();
    if (data.hwid_cooldown_until && now < data.hwid_cooldown_until) {
      return res.status(429).json({ message: "COOLDOWN_ACTIVE", until: data.hwid_cooldown_until });
    }
    db.prepare(`
      UPDATE keys
      SET previous_hwid = hwid, hwid = NULL, hwid_cooldown_until = ?
      WHERE key = ?
    `).run(now + 24 * 60 * 60 * 1000, data.key);
  }

  res.json({ success: true, message: "HWID_RESET_DONE" });
});

router.post("/skip-timer-hwid", (req, res) => {
  const { discordId, scriptName } = req.body;
  if (!discordId) return res.status(400).json({ message: "DISCORD_ID_REQUIRED" });

  let result;
  if (scriptName) {
    result = db.prepare(
      "UPDATE keys SET hwid_cooldown_until = NULL WHERE discord_id = ? AND script_name = ?"
    ).run(discordId, scriptName);
  } else {
    result = db.prepare(
      "UPDATE keys SET hwid_cooldown_until = NULL WHERE discord_id = ?"
    ).run(discordId);
  }

  res.json({ success: result.changes > 0 });
});

router.post("/freeze", (req, res) => {
  const { key, reason = "MANUAL" } = req.body;
  const result = db.prepare(`UPDATE keys SET frozen = 1, freeze_reason = ? WHERE key = ?`).run(reason, key);
  res.json({ success: result.changes > 0 });
});

router.post("/unfreeze", (req, res) => {
  const result = db.prepare(`UPDATE keys SET frozen = 0, freeze_reason = NULL WHERE key = ?`).run(req.body.key);
  res.json({ success: result.changes > 0 });
});

router.post("/revoke-user", (req, res) => {
  const { discordId } = req.body;
  if (!discordId) return res.status(400).json({ message: "DISCORD_ID_REQUIRED" });
  const result = db.prepare("DELETE FROM keys WHERE discord_id = ?").run(discordId);
  res.json({ success: true, deleted: result.changes });
});

router.get("/", (req, res) => {
  const keys = db.prepare("SELECT * FROM keys ORDER BY created_at DESC").all();
  res.json({ keys });
});

module.exports = router;
