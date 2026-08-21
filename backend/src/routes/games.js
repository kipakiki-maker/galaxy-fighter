const express = require("express");
const { v4: uuidv4 } = require("uuid");
const db = require("../db");
const {
  INITIAL_CASH,
  GAME_LENGTH_DAYS,
  getCalendar,
  loadGameFull,
  toPublicGame,
  finishGame,
} = require("../lib/game");

const router = express.Router();

function badRequest(res, message) {
  return res.status(400).json({ error: message });
}

// 새 게임 시작: 모든 종목이 공유하는 달력에서 임의 구간을 배정하고,
// 게임 중에는 어떤 종목이든 자유롭게 사고팔 수 있다.
router.post("/", (req, res) => {
  const { playerName } = req.body || {};
  if (!playerName || typeof playerName !== "string" || !playerName.trim()) {
    return badRequest(res, "playerName이 필요합니다.");
  }

  const calendar = getCalendar();
  if (calendar.length < GAME_LENGTH_DAYS + 1) {
    return res.status(500).json({ error: "달력 데이터가 충분하지 않습니다. 시드를 먼저 실행하세요." });
  }
  const stocks = db.prepare("SELECT id FROM stocks").all();
  if (stocks.length === 0) {
    return res.status(500).json({ error: "등록된 종목이 없습니다. 시드를 먼저 실행하세요." });
  }

  const maxStart = calendar.length - GAME_LENGTH_DAYS;
  const startIdx = Math.floor(Math.random() * maxStart);
  const endIdx = startIdx + GAME_LENGTH_DAYS - 1;

  const id = uuidv4();
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO games (id, player_name, start_idx, end_idx, current_idx, cash, initial_cash, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'active', ?)`
  ).run(id, playerName.trim().slice(0, 40), startIdx, endIdx, startIdx, INITIAL_CASH, INITIAL_CASH, now);

  const insertHolding = db.prepare("INSERT INTO holdings (game_id, stock_id, shares) VALUES (?, ?, 0)");
  for (const stock of stocks) insertHolding.run(id, stock.id);

  res.status(201).json(toPublicGame(loadGameFull(id)));
});

router.get("/:id", (req, res) => {
  const loaded = loadGameFull(req.params.id);
  if (!loaded) return res.status(404).json({ error: "게임을 찾을 수 없습니다." });
  res.json(toPublicGame(loaded));
});

// 매수/매도: 지정한 종목의 현재 날짜 종가로만 체결되며, 잔고/보유수량 검증은 전부 서버에서 수행한다.
router.post("/:id/trade", (req, res) => {
  const loaded = loadGameFull(req.params.id);
  if (!loaded) return res.status(404).json({ error: "게임을 찾을 수 없습니다." });
  const { row, stocks, holdings } = loaded;
  if (row.status !== "active") return badRequest(res, "이미 종료된 게임입니다.");

  const { symbol, action, quantity } = req.body || {};
  const qty = Number(quantity);
  if (!Number.isInteger(qty) || qty <= 0) {
    return badRequest(res, "quantity는 양의 정수여야 합니다.");
  }
  if (action !== "buy" && action !== "sell") {
    return badRequest(res, "action은 buy 또는 sell이어야 합니다.");
  }
  const stock = stocks.find((s) => s.symbol === symbol);
  if (!stock) return badRequest(res, "존재하지 않는 종목입니다.");

  const price = stock.prices[row.current_idx].close;
  const currentShares = holdings.get(stock.id) || 0;
  let newCash = row.cash;
  let newShares = currentShares;

  if (action === "buy") {
    const cost = price * qty;
    if (cost > row.cash + 1e-6) return badRequest(res, "현금이 부족합니다.");
    newCash -= cost;
    newShares += qty;
  } else {
    if (qty > currentShares) return badRequest(res, "보유 수량보다 많이 팔 수 없습니다.");
    newCash += price * qty;
    newShares -= qty;
  }

  db.prepare("UPDATE games SET cash = ? WHERE id = ?").run(newCash, row.id);
  db.prepare("UPDATE holdings SET shares = ? WHERE game_id = ? AND stock_id = ?").run(
    newShares,
    row.id,
    stock.id
  );

  res.json(toPublicGame(loadGameFull(row.id)));
});

// 다음 거래일로 진행. 마지막 날에 도달하면 자동으로 게임을 종료하고 리더보드에 기록한다.
router.post("/:id/next-day", (req, res) => {
  const loaded = loadGameFull(req.params.id);
  if (!loaded) return res.status(404).json({ error: "게임을 찾을 수 없습니다." });
  const { row } = loaded;
  if (row.status !== "active") return badRequest(res, "이미 종료된 게임입니다.");

  const nextIdx = row.current_idx + 1;
  db.prepare("UPDATE games SET current_idx = ? WHERE id = ?").run(nextIdx, row.id);

  let updated = loadGameFull(row.id);
  if (nextIdx >= row.end_idx) {
    finishGame(updated);
    updated = loadGameFull(row.id);
  }

  res.json(toPublicGame(updated));
});

// 조기 종료(현금화): 남은 기간을 기다리지 않고 바로 점수판에 기록.
router.post("/:id/cash-out", (req, res) => {
  const loaded = loadGameFull(req.params.id);
  if (!loaded) return res.status(404).json({ error: "게임을 찾을 수 없습니다." });
  if (loaded.row.status !== "active") return badRequest(res, "이미 종료된 게임입니다.");

  finishGame(loaded);
  res.json(toPublicGame(loadGameFull(loaded.row.id)));
});

module.exports = router;
