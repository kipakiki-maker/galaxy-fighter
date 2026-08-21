const db = require("../db");

const INITIAL_CASH = 10_000_000; // 가상 시드머니 (원 단위 기준)
const GAME_LENGTH_DAYS = 60; // 한 게임에서 진행할 거래일 수

function getCalendar() {
  return db.prepare("SELECT date FROM calendar ORDER BY day_index ASC").all().map((r) => r.date);
}

// 모든 종목의 시세를 달력 인덱스와 1:1로 맞춰서 반환한다 (seed.js가 이미 정렬을 보장함).
function getAllStocksWithPrices() {
  const stocks = db.prepare("SELECT * FROM stocks ORDER BY name").all();
  return stocks.map((stock) => ({
    ...stock,
    prices: db
      .prepare("SELECT date, close FROM prices WHERE stock_id = ? ORDER BY date ASC")
      .all(stock.id),
  }));
}

function getHoldingsMap(gameId) {
  const rows = db.prepare("SELECT stock_id, shares FROM holdings WHERE game_id = ?").all(gameId);
  const map = new Map();
  for (const r of rows) map.set(r.stock_id, r.shares);
  return map;
}

function loadGameFull(gameId) {
  const row = db.prepare("SELECT * FROM games WHERE id = ?").get(gameId);
  if (!row) return null;
  const stocks = getAllStocksWithPrices();
  const holdings = getHoldingsMap(gameId);
  return { row, stocks, holdings };
}

function portfolioValueAt(row, stocks, holdings) {
  let value = row.cash;
  for (const stock of stocks) {
    const shares = holdings.get(stock.id) || 0;
    if (shares > 0) value += shares * stock.prices[row.current_idx].close;
  }
  return value;
}

function toPublicGame({ row, stocks, holdings }) {
  const portfolioValue = portfolioValueAt(row, stocks, holdings);
  return {
    id: row.id,
    playerName: row.player_name,
    dayNumber: row.current_idx - row.start_idx + 1,
    totalDays: row.end_idx - row.start_idx + 1,
    currentDate: stocks[0].prices[row.current_idx].date,
    cash: row.cash,
    initialCash: row.initial_cash,
    portfolioValue,
    returnPct: ((portfolioValue - row.initial_cash) / row.initial_cash) * 100,
    status: row.status,
    stocks: stocks.map((stock) => {
      const shares = holdings.get(stock.id) || 0;
      const currentPrice = stock.prices[row.current_idx].close;
      return {
        symbol: stock.symbol,
        name: stock.name,
        currentPrice,
        shares,
        value: shares * currentPrice,
        priceHistory: stock.prices.slice(row.start_idx, row.current_idx + 1),
      };
    }),
  };
}

function finishGame({ row, stocks, holdings }) {
  const finalValue = portfolioValueAt(row, stocks, holdings);
  const returnPct = ((finalValue - row.initial_cash) / row.initial_cash) * 100;
  const now = new Date().toISOString();

  db.prepare("UPDATE games SET status = 'finished', finished_at = ? WHERE id = ?").run(now, row.id);

  db.prepare(
    `INSERT INTO leaderboard (player_name, initial_cash, final_value, return_pct, created_at)
     VALUES (?, ?, ?, ?, ?)`
  ).run(row.player_name, row.initial_cash, finalValue, returnPct, now);
}

module.exports = {
  INITIAL_CASH,
  GAME_LENGTH_DAYS,
  getCalendar,
  getAllStocksWithPrices,
  getHoldingsMap,
  loadGameFull,
  toPublicGame,
  finishGame,
};
