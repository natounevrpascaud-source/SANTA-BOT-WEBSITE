const express = require("express");
const db = require("../database");

const router = express.Router();

// List all scripts
router.get("/", (req, res) => {
  const scripts = db.prepare(
    "SELECT name FROM scripts ORDER BY name ASC"
  ).all();

  res.json({ scripts });
});

// Create / update script
router.post("/", (req, res) => {
  const { name, code } = req.body;

  if (!name || typeof code !== "string") {
    return res.status(400).json({ message: "NAME_AND_CODE_REQUIRED" });
  }

  try {
    db.prepare(`
      INSERT INTO scripts (name, code, created_at)
      VALUES (?, ?, ?)
      ON CONFLICT(name) DO UPDATE SET code = excluded.code
    `).run(name, code, Date.now());

    res.json({ success: true });
  } catch (err) {
    res.status(409).json({ message: "SCRIPT_ALREADY_EXISTS" });
  }
});

router.post("/delete", (req, res) => {
  const result = db.prepare(
    "DELETE FROM scripts WHERE name = ?"
  ).run(req.body.name);

  res.json({ success: result.changes > 0 });
});

router.post("/access", (req, res) => {
  const { discordId, scriptName } = req.body;

  const key = db.prepare(`
    SELECT * FROM keys
    WHERE discord_id = ?
    ORDER BY created_at DESC
  `).all(discordId).find(k =>
    !k.frozen &&
    (!k.expires_at || Date.now() < k.expires_at) &&
    (!k.script_name || k.script_name === scriptName)
  );

  if (!key) {
    return res.status(403).json({ message: "NO_ACTIVE_KEY" });
  }

  const script = db.prepare(
    "SELECT name, code FROM scripts WHERE name = ?"
  ).get(scriptName);

  if (!script) {
    return res.status(404).json({ message: "SCRIPT_NOT_FOUND" });
  }

  res.json({ success: true, script });
});

module.exports = router;
