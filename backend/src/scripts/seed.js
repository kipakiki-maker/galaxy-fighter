require("dotenv").config();
const db = require("../db");

const SYMBOLS = [
  { symbol: "005930", name: "삼성전자", stooq: "005930.kr", seed: 1001 },
  { symbol: "000660", name: "SK하이닉스", stooq: "000660.kr", seed: 1002 },
  { symbol: "AAPL", name: "Apple", stooq: "aapl.us", seed: 1003 },
  { symbol: "TSLA", name: "Tesla", stooq: "tsla.us", seed: 1004 },
];

// Deterministic PRNG (mulberry32) so synthetic data is stable across re-seeds.
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function generateSyntheticPrices(startPrice, days, seed) {
  const rand = mulberry32(seed);
  const prices = [];
  let price = startPrice;
  let date = new Date("2021-01-04T00:00:00Z");
  while (prices.length < days) {
    const day = date.getUTCDay();
    if (day !== 0 && day !== 6) {
      // daily drift + noise, occasional larger moves to keep it interesting
      const shock = rand() < 0.05 ? (rand() - 0.5) * 0.12 : 0;
      const dailyReturn = (rand() - 0.48) * 0.03 + shock;
      price = Math.max(1, price * (1 + dailyReturn));
      prices.push({
        date: date.toISOString().slice(0, 10),
        close: Math.round(price * 100) / 100,
      });
    }
    date.setUTCDate(date.getUTCDate() + 1);
  }
  return prices;
}

async function fetchRealPrices(stooqSymbol) {
  const url = `https://stooq.com/q/d/l/?s=${stooqSymbol}&i=d`;
  const res = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!res.ok) throw new Error(`stooq HTTP ${res.status}`);
  const text = await res.text();
  const lines = text.trim().split("\n");
  if (lines.length < 30 || !lines[0].startsWith("Date")) {
    throw new Error("unexpected stooq response");
  }
  const prices = [];
  for (const line of lines.slice(1)) {
    const [date, , , , close] = line.split(",");
    const c = parseFloat(close);
    if (date && !Number.isNaN(c)) prices.push({ date, close: c });
  }
  if (prices.length < 30) throw new Error("too few rows from stooq");
  return prices;
}

async function seedSymbol({ symbol, name, stooq, seed }) {
  let prices;
  let source = "real (stooq)";
  try {
    prices = await fetchRealPrices(stooq);
  } catch (err) {
    source = `synthetic (stooq unavailable: ${err.message})`;
    const startPrice = symbol === "AAPL" ? 150 : symbol === "TSLA" ? 220 : symbol === "005930" ? 70000 : 130000;
    prices = generateSyntheticPrices(startPrice, 500, seed);
  }

  const insertStock = db.prepare(
    "INSERT INTO stocks (symbol, name) VALUES (?, ?) ON CONFLICT(symbol) DO UPDATE SET name=excluded.name RETURNING id"
  );
  const { id: stockId } = insertStock.get(symbol, name);

  const delPrices = db.prepare("DELETE FROM prices WHERE stock_id = ?");
  delPrices.run(stockId);

  const insertPrice = db.prepare(
    "INSERT INTO prices (stock_id, date, close) VALUES (?, ?, ?)"
  );
  db.exec("BEGIN");
  try {
    for (const p of prices) insertPrice.run(stockId, p.date, p.close);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }

  console.log(`✔ ${symbol} (${name}): ${prices.length}일 데이터 저장 [${source}]`);
}

(async () => {
  for (const s of SYMBOLS) {
    await seedSymbol(s);
  }
  console.log("시드 완료");
  process.exit(0);
})().catch((err) => {
  console.error("시드 실패:", err);
  process.exit(1);
});
