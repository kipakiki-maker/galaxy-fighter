const express = require("express");
const db = require("../db");

const router = express.Router();

router.get("/", (req, res) => {
  const limit = Math.min(Number(req.query.limit) || 20, 100);
  const rows = db
    .prepare(
      `SELECT player_name AS playerName, stock_symbol AS stockSymbol, initial_cash AS initialCash,
              final_value AS finalValue, return_pct AS returnPct, created_at AS createdAt
       FROM leaderboard
       ORDER BY return_pct DESC
       LIMIT ?`
    )
    .all(limit);
  res.json(rows);
});

module.exports = router;
