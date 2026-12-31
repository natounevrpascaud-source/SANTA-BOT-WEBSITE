const express = require("express");
const db = require("../database");

const router = express.Router();

router.post("/next-number", (req, res) => {
  const { type } = req.body;

  if (!["purchase", "help"].includes(type)) {
    return res.status(400).json({
      message: "INVALID_TICKET_TYPE"
    });
  }

  const transaction = db.transaction(() => {
    const current = db.prepare(
      "SELECT number FROM ticket_counters WHERE type = ?"
    ).get(type);

    const next = (current?.number || 0) + 1;

    db.prepare(`
      INSERT INTO ticket_counters (type, number)
      VALUES (?, ?)
      ON CONFLICT(type)
      DO UPDATE SET number = excluded.number
    `).run(type, next);

    return next;
  });

  res.json({
    success: true,
    number: transaction()
  });
});

module.exports = router;
