require("dotenv").config();
const db = require("../db");

const SYMBOLS = [
  { symbol: "005930", name: "삼성전자", stooq: "005930.kr", seed: 1001 },
  { symbol: "000660", name: "SK하이닉스", stooq: "000660.kr", seed: 1002 },
  { symbol: "AAPL", name: "Apple", stooq: "aapl.us", seed: 1003 },
  { symbol: "TSLA", name: "Tesla", stooq: "tsla.us", seed: 1004 },
];

const SYNTHETIC_DAYS = 1500; // 약 6년치 평일 (실데이터를 못 받을 때의 대체 기간)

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
  let date = new Date("2016-01-04T00:00:00Z");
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
    prices = generateSyntheticPrices(startPrice, SYNTHETIC_DAYS, seed);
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

// 여러 종목을 한 게임에서 같이 거래하려면 모든 종목이 정확히 같은 날짜 축을 공유해야 한다.
// 종목별로 실제/대체 데이터가 섞이면 거래일이 다를 수 있으므로, 모든 종목에 공통으로 존재하는
// 날짜만 남기고 그 교집합을 달력(calendar)으로 만든다.
function buildSharedCalendar() {
  const stockIds = db.prepare("SELECT id FROM stocks").all().map((r) => r.id);
  if (stockIds.length === 0) return;

  let commonDates = null;
  for (const stockId of stockIds) {
    const dates = new Set(
      db.prepare("SELECT date FROM prices WHERE stock_id = ?").all(stockId).map((r) => r.date)
    );
    commonDates = commonDates ? new Set([...commonDates].filter((d) => dates.has(d))) : dates;
  }

  const sortedDates = [...commonDates].sort();
  if (sortedDates.length === 0) {
    throw new Error("종목들 간에 공통 거래일이 없습니다.");
  }

  db.exec("DELETE FROM calendar");
  const insertDay = db.prepare("INSERT INTO calendar (day_index, date) VALUES (?, ?)");
  db.exec("BEGIN");
  sortedDates.forEach((date, i) => insertDay.run(i, date));
  db.exec("COMMIT");

  // 교집합에 없는 날짜의 시세는 인덱스 정렬이 깨지므로 제거한다.
  const dateSet = new Set(sortedDates);
  for (const stockId of stockIds) {
    const rows = db.prepare("SELECT date FROM prices WHERE stock_id = ?").all(stockId);
    const del = db.prepare("DELETE FROM prices WHERE stock_id = ? AND date = ?");
    db.exec("BEGIN");
    for (const r of rows) {
      if (!dateSet.has(r.date)) del.run(stockId, r.date);
    }
    db.exec("COMMIT");
  }

  console.log(`✔ 공통 거래일 ${sortedDates.length}일로 정렬 완료 (${sortedDates[0]} ~ ${sortedDates[sortedDates.length - 1]})`);
}

(async () => {
  for (const s of SYMBOLS) {
    await seedSymbol(s);
  }
  buildSharedCalendar();
  console.log("시드 완료");
  process.exit(0);
})().catch((err) => {
  console.error("시드 실패:", err);
  process.exit(1);
});
