const express = require("express");
const db = require("../database");

const router = express.Router();

router.post("/info", (req, res) => {
  const { discordId } = req.body;

  const keys = db.prepare(
    "SELECT * FROM keys WHERE discord_id = ?"
  ).all(discordId);

  const blacklist = db.prepare(
    "SELECT * FROM blacklist WHERE discord_id = ?"
  ).get(discordId);

  const activeKey = keys.find(k =>
    !k.frozen &&
    (!k.expires_at || Date.now() < k.expires_at)
  );

  res.json({
    status: blacklist
      ? "Blacklisted"
      : activeKey
        ? "Active"
        : "No active key",
    keys: keys.length,
    expiresAt: activeKey?.expires_at || null,
    remaining: activeKey?.expires_at
      ? Math.max(0, activeKey.expires_at - Date.now())
      : null
  });
});

router.post("/blacklist", (req, res) => {
  const { discordId, reason } = req.body;

  db.prepare(`
    INSERT OR REPLACE INTO blacklist
    (discord_id, reason, created_at)
    VALUES (?, ?, ?)
  `).run(discordId, reason || "", Date.now());

  res.json({ success: true });
});

router.post("/blacklist/remove", (req, res) => {
  db.prepare(
    "DELETE FROM blacklist WHERE discord_id = ?"
  ).run(req.body.discordId);

  res.json({ success: true });
});

router.post("/whitelist", (req, res) => {
  const { discordId, reason } = req.body;

  db.prepare(`
    INSERT OR REPLACE INTO whitelist
    (discord_id, reason, created_at)
    VALUES (?, ?, ?)
  `).run(discordId, reason || "", Date.now());

  res.json({ success: true });
});

router.post("/whitelist/remove", (req, res) => {
  db.prepare(
    "DELETE FROM whitelist WHERE discord_id = ?"
  ).run(req.body.discordId);

  res.json({ success: true });
});

module.exports = router;
