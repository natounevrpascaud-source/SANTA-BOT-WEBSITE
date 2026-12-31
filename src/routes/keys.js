const express = require("express");
const crypto = require("crypto");
const db = require("../database");

const router = express.Router();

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

router.post("/freeze", (req, res) => {
  const result = db.prepare(
    "UPDATE keys SET frozen = 1 WHERE key = ?"
  ).run(req.body.key);

  res.json({ success: result.changes > 0 });
});

router.post("/unfreeze", (req, res) => {
  const result = db.prepare(
    "UPDATE keys SET frozen = 0 WHERE key = ?"
  ).run(req.body.key);

  res.json({ success: result.changes > 0 });
});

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
      message: "KEY_FROZEN"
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

router.get("/", (req, res) => {
  const keys = db.prepare(
    "SELECT * FROM keys ORDER BY created_at DESC"
  ).all();

  res.json({
    keys: keys.map(k => ({
      ...k,
      status: k.frozen
        ? "Frozen"
        : k.expires_at && Date.now() >= k.expires_at
          ? "Expired"
          : "Active",
      remaining: k.expires_at
        ? Math.max(0, k.expires_at - Date.now())
        : null
    }))
  });
});

module.exports = router;
