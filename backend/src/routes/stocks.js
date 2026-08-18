const express = require("express");
const db = require("../db");

const router = express.Router();

router.get("/", (req, res) => {
  const stocks = db.prepare("SELECT symbol, name FROM stocks ORDER BY name").all();
  res.json(stocks);
});

module.exports = router;
