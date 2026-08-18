const express = require("express");
const { v4: uuidv4 } = require("uuid");
const db = require("../db");
const {
  INITIAL_CASH,
  GAME_LENGTH_DAYS,
  getAllPrices,
  toPublicGame,
  loadGameRow,
  finishGame,
} = require("../lib/game");

const router = express.Router();

function badRequest(res, message) {
  return res.status(400).json({ error: message });
}

// 새 게임 시작: 종목을 고르면 서버가 과거 데이터 중 임의 구간을 배정한다.
router.post("/", (req, res) => {
  const { playerName, symbol } = req.body || {};
  if (!playerName || typeof playerName !== "string" || !playerName.trim()) {
    return badRequest(res, "playerName이 필요합니다.");
  }
  const stock = db.prepare("SELECT * FROM stocks WHERE symbol = ?").get(symbol);
  if (!stock) return badRequest(res, "존재하지 않는 종목입니다.");

  const prices = getAllPrices(stock.id);
  if (prices.length < GAME_LENGTH_DAYS + 1) {
    return res.status(500).json({ error: "해당 종목의 데이터가 충분하지 않습니다." });
  }

  const maxStart = prices.length - GAME_LENGTH_DAYS;
  const startIdx = Math.floor(Math.random() * maxStart);
  const endIdx = startIdx + GAME_LENGTH_DAYS - 1;

  const id = uuidv4();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO games (id, player_name, stock_id, start_idx, end_idx, current_idx, cash, shares, initial_cash, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, 'active', ?)`
  ).run(id, playerName.trim().slice(0, 40), stock.id, startIdx, endIdx, startIdx, INITIAL_CASH, INITIAL_CASH, now);

  const row = db.prepare("SELECT * FROM games WHERE id = ?").get(id);
  res.status(201).json(toPublicGame(row, stock, prices));
});

router.get("/:id", (req, res) => {
  const loaded = loadGameRow(req.params.id);
  if (!loaded) return res.status(404).json({ error: "게임을 찾을 수 없습니다." });
  res.json(toPublicGame(loaded.row, loaded.stock, loaded.prices));
});

// 매수/매도: 현재 날짜의 종가로만 체결되며, 잔고/보유수량 검증은 전부 서버에서 수행한다.
router.post("/:id/trade", (req, res) => {
  const loaded = loadGameRow(req.params.id);
  if (!loaded) return res.status(404).json({ error: "게임을 찾을 수 없습니다." });
  const { row, stock, prices } = loaded;
  if (row.status !== "active") return badRequest(res, "이미 종료된 게임입니다.");

  const { action, quantity } = req.body || {};
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty <= 0) {
    return badRequest(res, "quantity는 양의 정수여야 합니다.");
  }
  if (action !== "buy" && action !== "sell") {
    return badRequest(res, "action은 buy 또는 sell이어야 합니다.");
  }

  const price = prices[row.current_idx].close;
  let newCash = row.cash;
  let newShares = row.shares;

  if (action === "buy") {
    const cost = price * qty;
    if (cost > row.cash + 1e-6) return badRequest(res, "현금이 부족합니다.");
    newCash -= cost;
    newShares += qty;
  } else {
    if (qty > row.shares) return badRequest(res, "보유 수량보다 많이 팔 수 없습니다.");
    newCash += price * qty;
    newShares -= qty;
  }

  db.prepare("UPDATE games SET cash = ?, shares = ? WHERE id = ?").run(
    newCash,
    newShares,
    row.id
  );

  const updatedRow = { ...row, cash: newCash, shares: newShares };
  res.json(toPublicGame(updatedRow, stock, prices));
});

// 다음 거래일로 진행. 마지막 날에 도달하면 자동으로 게임을 종료하고 리더보드에 기록한다.
router.post("/:id/next-day", (req, res) => {
  const loaded = loadGameRow(req.params.id);
  if (!loaded) return res.status(404).json({ error: "게임을 찾을 수 없습니다." });
  const { row, stock, prices } = loaded;
  if (row.status !== "active") return badRequest(res, "이미 종료된 게임입니다.");

  const nextIdx = row.current_idx + 1;
  db.prepare("UPDATE games SET current_idx = ? WHERE id = ?").run(nextIdx, row.id);
  let updatedRow = { ...row, current_idx: nextIdx };

  if (nextIdx >= row.end_idx) {
    finishGame(updatedRow, prices);
    updatedRow = db.prepare("SELECT * FROM games WHERE id = ?").get(row.id);
  }

  res.json(toPublicGame(updatedRow, stock, prices));
});

// 조기 종료(현금화): 남은 기간을 기다리지 않고 바로 점수판에 기록.
router.post("/:id/cash-out", (req, res) => {
  const loaded = loadGameRow(req.params.id);
  if (!loaded) return res.status(404).json({ error: "게임을 찾을 수 없습니다." });
  const { row, stock, prices } = loaded;
  if (row.status !== "active") return badRequest(res, "이미 종료된 게임입니다.");

  finishGame(row, prices);
  const updatedRow = db.prepare("SELECT * FROM games WHERE id = ?").get(row.id);
  res.json(toPublicGame(updatedRow, stock, prices));
});

module.exports = router;
