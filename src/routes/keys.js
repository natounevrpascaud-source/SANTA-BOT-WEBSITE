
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

function makeKey() {
  const part = () =>
    crypto.randomBytes(2).toString("hex").toUpperCase();

  return `SANTA-${part()}-${part()}-${part()}`;
}

function getExpiry(duration, now) {
  const durations = {
    "1min": 60 * 1000,
    "1h": 60 * 60 * 1000,
    "1d": 24 * 60 * 60 * 1000,
    "1month": 30 * 24 * 60 * 60 * 1000
  };

  if (duration === "lifetime") return null;

  if (!durations[duration]) {
    throw new Error("INVALID_DURATION");
  }

  return now + durations[duration];
}

function getKeyStatus(data) {
  if (data.frozen) return "Frozen";

  if (data.expires_at && Date.now() >= data.expires_at) {
    return "Expired";
  }

  return "Active";
}

// CREATE KEY
router.post("/", (req, res) => {
  try {
    const { discordId, duration = "lifetime" } = req.body;

    if (!discordId) {
      return res.status(400).json({
        message: "DISCORD_ID_REQUIRED"
      });
    }

    const now = Date.now();
    const expiresAt = getExpiry(duration, now);
    const key = makeKey();

    db.prepare(`
      INSERT INTO keys
      (key, discord_id, duration, created_at, expires_at)
      VALUES (?, ?, ?, ?, ?)
    `).run(key, discordId, duration, now, expiresAt);

    res.json({
      success: true,
      key,
      duration,
      expiresAt
    });
  } catch (error) {
    res.status(400).json({
      message: error.message
    });
  }
});

// DELETE USER KEYS
router.post("/revoke-user", (req, res) => {
  const { discordId } = req.body;

  if (!discordId) {
    return res.status(400).json({
      message: "DISCORD_ID_REQUIRED"
    });
  }

  const result = db.prepare(
    "DELETE FROM keys WHERE discord_id = ?"
  ).run(discordId);

  res.json({
    success: true,
    deleted: result.changes
  });
});

// FREEZE KEY
router.post("/freeze", (req, res) => {
  const { key, reason = "MANUAL" } = req.body;

  const result = db.prepare(`
    UPDATE keys
    SET frozen = 1, freeze_reason = ?
    WHERE key = ?
  `).run(reason, key);

  res.json({
    success: result.changes > 0
  });
});

// UNFREEZE KEY
router.post("/unfreeze", (req, res) => {
  const result = db.prepare(`
    UPDATE keys
    SET frozen = 0, freeze_reason = NULL
    WHERE key = ?
  `).run(req.body.key);

  res.json({
    success: result.changes > 0
  });
});

// REDEEM KEY
router.post("/redeem", (req, res) => {
  const { key, discordId } = req.body;

  if (!key || !discordId) {
    return res.status(400).json({
      message: "MISSING_INFORMATION"
    });
  }

  const blocked = db.prepare(
    "SELECT discord_id FROM blacklist WHERE discord_id = ?"
  ).get(discordId);

  if (blocked) {
    return res.status(403).json({
      message: "USER_BLACKLISTED"
    });
  }

  const data = db.prepare(
    "SELECT * FROM keys WHERE key = ?"
  ).get(key);

  if (!data) {
    return res.status(404).json({
      message: "INVALID_KEY"
    });
  }

  if (data.frozen) {
    return res.status(403).json({
      message: "KEY_FROZEN",
      reason: data.freeze_reason
    });
  }

  if (data.discord_id && data.discord_id !== discordId) {
    return res.status(403).json({
      message: "KEY_ALREADY_REDEEMED"
    });
  }

  if (data.expires_at && Date.now() >= data.expires_at) {
    return res.status(403).json({
      message: "KEY_EXPIRED"
    });
  }

  db.prepare(
    "UPDATE keys SET discord_id = ? WHERE key = ?"
  ).run(discordId, key);

  res.json({
    success: true,
    expiresAt: data.expires_at
  });
});

// VERIFY AND BIND DEVICE
router.post("/verify-device", (req, res) => {
  const { key, discordId, hwid } = req.body;

  if (!key || !discordId || !hwid) {
    return res.status(400).json({
      message: "MISSING_INFORMATION"
    });
  }

  const data = db.prepare(
    "SELECT * FROM keys WHERE key = ?"
  ).get(key);

  if (!data) {
    return res.status(403).json({
      message: "INVALID_KEY"
    });
  }

  if (data.frozen) {
    return res.status(403).json({
      message: "KEY_FROZEN",
      reason: data.freeze_reason
    });
  }

  if (data.discord_id !== discordId) {
    return res.status(403).json({
      message: "NOT_YOUR_KEY"
    });
  }

  if (data.expires_at && Date.now() >= data.expires_at) {
    return res.status(403).json({
      message: "KEY_EXPIRED"
    });
  }

  if (data.hwid && data.hwid === hwid) {
    return res.json({
      success: true,
      message: "DEVICE_AUTHORIZED"
    });
  }

  // A retired device attempting to reuse a transferred key
  // freezes the key for administrator review.
  if (data.previous_hwid && data.previous_hwid === hwid) {
    db.prepare(`
      UPDATE keys
      SET frozen = 1, freeze_reason = 'keyshare'
      WHERE key = ?
    `).run(key);

    return res.status(403).json({
      message: "KEYSHARE",
      reason: "keyshare"
    });
  }

  // First device binding.
  if (!data.hwid) {
    db.prepare(`
      UPDATE keys
      SET hwid = ?
      WHERE key = ?
    `).run(hwid, key);

    return res.json({
      success: true,
      message: "DEVICE_BOUND"
    });
  }

  // A different device cannot use an already bound key.
  return res.status(403).json({
    message: "KEY_INVALID_OR_EXPIRED_OR_NOT_YOUR_KEY"
  });
});

// REQUEST HWID RESET
// This does not immediately remove the old device.
// An authorized administrator must approve the transfer.
router.post("/reset-hwid", (req, res) => {
  const { key } = req.body;

  if (!key) {
    return res.status(400).json({
      message: "KEY_REQUIRED"
    });
  }

  const data = db.prepare(
    "SELECT key FROM keys WHERE key = ?"
  ).get(key);

  if (!data) {
    return res.status(404).json({
      message: "INVALID_KEY"
    });
  }

  if (data.frozen) {
    return res.status(403).json({
      message: "KEY_FROZEN"
    });
  }

  db.prepare(`
    UPDATE keys
    SET hwid_reset_pending = 1
    WHERE key = ?
  `).run(key);

  res.json({
    success: true,
    message: "RESET_REQUESTED"
  });
});

// APPROVE HWID RESET
// Call this only from an authenticated administrator action.
router.post("/approve-hwid-reset", (req, res) => {
  const { key } = req.body;

  if (!key) {
    return res.status(400).json({
      message: "KEY_REQUIRED"
    });
  }

  const data = db.prepare(
    "SELECT * FROM keys WHERE key = ?"
  ).get(key);

  if (!data || !data.hwid_reset_pending) {
    return res.status(400).json({
      message: "NO_RESET_REQUEST"
    });
  }

  db.prepare(`
    UPDATE keys
    SET previous_hwid = hwid,
        hwid = NULL,
        hwid_reset_pending = 0
    WHERE key = ?
  `).run(key);

  res.json({
    success: true,
    message: "HWID_RESET_APPROVED"
  });
});

// LIST KEYS
router.get("/", (req, res) => {
  const keys = db.prepare(
    "SELECT * FROM keys ORDER BY created_at DESC"
  ).all();

  res.json({
    keys: keys.map(k => ({
      ...k,
      status: getKeyStatus(k),
      remaining: k.expires_at
        ? Math.max(0, k.expires_at - Date.now())
        : null
    }))
  });
});

module.exports = router;
