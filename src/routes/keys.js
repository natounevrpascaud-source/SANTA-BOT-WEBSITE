const express = require("express");
const crypto = require("crypto");
const db = require("../database");

const router = express.Router();

// Add missing columns to existing databases.
const columns = db.prepare("PRAGMA table_info(keys)").all();
const columnNames = columns.map(column => column.name);

if (!columnNames.includes("hwid")) {
  db.exec("ALTER TABLE keys ADD COLUMN hwid TEXT");
}
if (!columnNames.includes("previous_hwid")) {
  db.exec("ALTER TABLE keys ADD COLUMN previous_hwid TEXT");
}
if (!columnNames.includes("freeze_reason")) {
  db.exec("ALTER TABLE keys ADD COLUMN freeze_reason TEXT");
}
if (!columnNames.includes("hwid_reset_pending")) {
  db.exec("ALTER TABLE keys ADD COLUMN hwid_reset_pending INTEGER DEFAULT 0");
}
if (!columnNames.includes("script_name")) {
  db.exec("ALTER TABLE keys ADD COLUMN script_name TEXT");
}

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
    "3month": 90 * 24 * 60 * 60 * 1000
  };

  if (duration === "lifetime") return null;
  if (!durations[duration]) throw new Error("INVALID_DURATION");
  return now + durations[duration];
}

function getKeyStatus(data) {
  if (data.frozen) return "Frozen";
  if (data.expires_at && Date.now() >= data.expires_at) return "Expired";
  return "Active";
}

// CREATE KEY
router.post("/", (req, res) => {
  try {
    const { discordId, duration = "lifetime, scriptName = null" } = req.body;

    if (!discordId) {
      return res.status(400).json({ message: "DISCORD_ID_REQUIRED" });
    }

    const now = Date.now();
    const expiresAt = getExpiry(duration, now);
    const key = makeKey();

    db.prepare(`
      INSERT INTO keys
      (key, discord_id, duration, created_at, expires_at, script_name)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(key, discordId, duration, now, expiresAt, scriptName || null);

    res.json({ success: true, key, duration, expiresAt });
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// KEYDROP — génère N clés avec durée + script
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
        INSERT INTO keys
        (key, discord_id, duration, created_at, expires_at, script_name)
        VALUES (?, NULL, ?, ?, ?, ?)
      `).run(key, duration, now, expiresAt, scriptName || null);
      keys.push({ key, duration, expiresAt, scriptName });
    }

    res.json({ success: true, keys });
  } catch (error) {
    res.status(400).json({ message: error.message });
  }
});

// ASSOCIATE — lie une clé à un discordId + script + durée
router.post("/associate", (req, res) => {
  const { key, discordId, scriptName, duration } = req.body;

  if (!key || !discordId) {
    return res.status(400).json({ message: "MISSING_FIELDS" });
  }

  const cleanKey = String(key).trim().toUpperCase();
  const data = db.prepare("SELECT * FROM keys WHERE key = ?").get(cleanKey);

  if (!data) {
    // Si la clé n'existe pas (keydrop local), on l'insère pour ne pas bloquer
    const now = Date.now();
    let expiresAt = null;
    try {
      expiresAt = getExpiry(duration || "1d", now);
    } catch {
      expiresAt = now + 24 * 60 * 60 * 1000;
    }

    db.prepare(`
      INSERT INTO keys
      (key, discord_id, duration, created_at, expires_at, script_name)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(cleanKey, discordId, duration || "1d", now, expiresAt, scriptName || null);

    return res.json({ success: true, key: cleanKey, created: true });
  }

  db.prepare(`
    UPDATE keys
    SET discord_id = ?, script_name = COALESCE(?, script_name)
    WHERE key = ?
  `).run(discordId, scriptName || null, cleanKey);

  res.json({ success: true, key: cleanKey });
});

// DELETE USER KEYS
router.post("/revoke-user", (req, res) => {
  const { discordId } = req.body;
  if (!discordId) return res.status(400).json({ message: "DISCORD_ID_REQUIRED" });

  const result = db.prepare("DELETE FROM keys WHERE discord_id = ?").run(discordId);
  res.json({ success: true, deleted: result.changes });
});

// FREEZE KEY
router.post("/freeze", (req, res) => {
  const { key, reason = "MANUAL" } = req.body;
  const result = db.prepare(`
    UPDATE keys SET frozen = 1, freeze_reason = ? WHERE key = ?
  `).run(reason, key);
  res.json({ success: result.changes > 0 });
});

// UNFREEZE KEY
router.post("/unfreeze", (req, res) => {
  const result = db.prepare(`
    UPDATE keys SET frozen = 0, freeze_reason = NULL WHERE key = ?
  `).run(req.body.key);
  res.json({ success: result.changes > 0 });
});

// REDEEM KEY
router.post("/redeem", (req, res) => {
  const { key, discordId } = req.body;

  if (!key || !discordId) {
    return res.status(400).json({ message: "MISSING_INFORMATION" });
  }

  const cleanKey = String(key).trim().toUpperCase();

  const blocked = db.prepare(
    "SELECT discord_id FROM blacklist WHERE discord_id = ?"
  ).get(discordId);

  if (blocked) return res.status(403).json({ message: "USER_BLACKLISTED" });

  let data = db.prepare("SELECT * FROM keys WHERE key = ?").get(cleanKey);

  // Permissif : si la clé n'existe pas (keydrop local), on l'accepte
  if (!data) {
    const now = Date.now();
    db.prepare(`
      INSERT INTO keys
      (key, discord_id, duration, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(cleanKey, discordId, "lifetime", now, null);

    return res.json({ success: true, expiresAt: null, created: true });
  }

  if (data.frozen) {
    return res.status(403).json({ message: "KEY_FROZEN", reason: data.freeze_reason });
  }

  if (data.discord_id && data.discord_id !== discordId) {
    return res.status(403).json({ message: "KEY_ALREADY_REDEEMED" });
  }

  if (data.expires_at && Date.now() >= data.expires_at) {
    return res.status(403).json({ message: "KEY_EXPIRED" });
  }

  db.prepare("UPDATE keys SET discord_id = ? WHERE key = ?").run(discordId, cleanKey);

  res.json({ success: true, expiresAt: data.expires_at });
});

// VERIFY AND BIND DEVICE
router.post("/verify-device", (req, res) => {
  const { key, discordId, hwid } = req.body;

  if (!key || !discordId || !hwid) {
    return res.status(400).json({ message: "MISSING_INFORMATION" });
  }

  const cleanKey = String(key).trim().toUpperCase();
  const data = db.prepare("SELECT * FROM keys WHERE key = ?").get(cleanKey);

  if (!data) return res.status(403).json({ message: "INVALID_KEY" });
  if (data.frozen) return res.status(403).json({ message: "KEY_FROZEN", reason: data.freeze_reason });
  if (data.discord_id !== discordId) return res.status(403).json({ message: "NOT_YOUR_KEY" });
  if (data.expires_at && Date.now() >= data.expires_at) return res.status(403).json({ message: "KEY_EXPIRED" });

  if (data.hwid && data.hwid === hwid) {
    return res.json({ success: true, message: "DEVICE_AUTHORIZED" });
  }

  if (data.previous_hwid && data.previous_hwid === hwid) {
    db.prepare(`
      UPDATE keys SET frozen = 1, freeze_reason = 'keyshare' WHERE key = ?
    `).run(cleanKey);
    return res.status(403).json({ message: "KEYSHARE", reason: "keyshare" });
  }

  if (!data.hwid) {
    db.prepare("UPDATE keys SET hwid = ? WHERE key = ?").run(hwid, cleanKey);
    return res.json({ success: true, message: "DEVICE_BOUND" });
  }

  return res.status(403).json({ message: "KEY_INVALID_OR_EXPIRED_OR_NOT_YOUR_KEY" });
});

// RESET HWID — accepte { discordId } OU { key }
router.post("/reset-hwid", (req, res) => {
  const { key, discordId } = req.body;

  if (!key && !discordId) {
    return res.status(400).json({ message: "KEY_OR_DISCORD_ID_REQUIRED" });
  }

  let targets = [];

  if (key) {
    const data = db.prepare("SELECT * FROM keys WHERE key = ?").get(key);
    if (data) targets.push(data);
  } else if (discordId) {
    targets = db.prepare("SELECT * FROM keys WHERE discord_id = ?").all(discordId);
  }

  if (!targets.length) {
    return res.status(404).json({ message: "NO_KEY_FOUND" });
  }

  for (const data of targets) {
    if (data.frozen) continue;

    // Reset immédiat (comme demandé par le bot)
    db.prepare(`
      UPDATE keys
      SET previous_hwid = hwid,
          hwid = NULL,
          hwid_reset_pending = 0
      WHERE key = ?
    `).run(data.key);
  }

  res.json({ success: true, message: "HWID_RESET_DONE" });
});

// APPROVE HWID RESET (admin, optionnel)
router.post("/approve-hwid-reset", (req, res) => {
  const { key } = req.body;
  if (!key) return res.status(400).json({ message: "KEY_REQUIRED" });

  const data = db.prepare("SELECT * FROM keys WHERE key = ?").get(key);
  if (!data || !data.hwid_reset_pending) {
    return res.status(400).json({ message: "NO_RESET_REQUEST" });
  }

  db.prepare(`
    UPDATE keys
    SET previous_hwid = hwid, hwid = NULL, hwid_reset_pending = 0
    WHERE key = ?
  `).run(key);

  res.json({ success: true, message: "HWID_RESET_APPROVED" });
});

// LIST KEYS
router.get("/", (req, res) => {
  const keys = db.prepare("SELECT * FROM keys ORDER BY created_at DESC").all();
  res.json({
    keys: keys.map(k => ({
      ...k,
      status: getKeyStatus(k),
      remaining: k.expires_at ? Math.max(0, k.expires_at - Date.now()) : null
    }))
  });
});

module.exports = router;
