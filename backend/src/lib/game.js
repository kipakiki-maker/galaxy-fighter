const db = require("../db");

const INITIAL_CASH = 10_000_000; // 가상 시드머니 (원 단위 기준)
const GAME_LENGTH_DAYS = 60; // 한 게임에서 진행할 거래일 수

function getAllPrices(stockId) {
  return db
    .prepare("SELECT date, close FROM prices WHERE stock_id = ? ORDER BY date ASC")
    .all(stockId);
}

function toPublicGame(row, stock, prices) {
  const visiblePrices = prices.slice(row.start_idx, row.current_idx + 1);
  const currentPrice = prices[row.current_idx].close;
  const portfolioValue = row.cash + row.shares * currentPrice;
  return {
    id: row.id,
    playerName: row.player_name,
    stock: { symbol: stock.symbol, name: stock.name },
    dayNumber: row.current_idx - row.start_idx + 1,
    totalDays: row.end_idx - row.start_idx + 1,
    currentDate: prices[row.current_idx].date,
    currentPrice,
    cash: row.cash,
    shares: row.shares,
    portfolioValue,
    initialCash: row.initial_cash,
    returnPct: ((portfolioValue - row.initial_cash) / row.initial_cash) * 100,
    status: row.status,
    priceHistory: visiblePrices,
  };
}

function loadGameRow(gameId) {
  const row = db.prepare("SELECT * FROM games WHERE id = ?").get(gameId);
  if (!row) return null;
  const stock = db.prepare("SELECT * FROM stocks WHERE id = ?").get(row.stock_id);
  const prices = getAllPrices(row.stock_id);
  return { row, stock, prices };
}

function finishGame(row, prices) {
  const currentPrice = prices[row.current_idx].close;
  const finalValue = row.cash + row.shares * currentPrice;
  const returnPct = ((finalValue - row.initial_cash) / row.initial_cash) * 100;
  const now = new Date().toISOString();

  db.prepare(
    "UPDATE games SET status = 'finished', finished_at = ? WHERE id = ?"
  ).run(now, row.id);

  const stock = db.prepare("SELECT * FROM stocks WHERE id = ?").get(row.stock_id);
  db.prepare(
    `INSERT INTO leaderboard (player_name, stock_symbol, initial_cash, final_value, return_pct, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(row.player_name, stock.symbol, row.initial_cash, finalValue, returnPct, now);
}

module.exports = {
  INITIAL_CASH,
  GAME_LENGTH_DAYS,
  getAllPrices,
  toPublicGame,
  loadGameRow,
  finishGame,
};
