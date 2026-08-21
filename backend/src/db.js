const path = require("path");
const fs = require("fs");
const { DatabaseSync } = require("node:sqlite");

const DATA_DIR = path.join(__dirname, "..", "data");
if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });

const DB_PATH = process.env.DB_PATH || path.join(DATA_DIR, "game.db");
const db = new DatabaseSync(DB_PATH);
db.exec("PRAGMA journal_mode = WAL");

db.exec(`
  CREATE TABLE IF NOT EXISTS stocks (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    symbol TEXT UNIQUE NOT NULL,
    name TEXT NOT NULL
  );

  -- 모든 종목이 공유하는 거래일 달력. day_index가 각 종목 prices 배열의 인덱스와 일치한다.
  CREATE TABLE IF NOT EXISTS calendar (
    day_index INTEGER PRIMARY KEY,
    date TEXT UNIQUE NOT NULL
  );

  CREATE TABLE IF NOT EXISTS prices (
    stock_id INTEGER NOT NULL REFERENCES stocks(id),
    date TEXT NOT NULL,
    close REAL NOT NULL,
    PRIMARY KEY (stock_id, date)
  );

  CREATE TABLE IF NOT EXISTS games (
    id TEXT PRIMARY KEY,
    player_name TEXT NOT NULL,
    start_idx INTEGER NOT NULL,
    end_idx INTEGER NOT NULL,
    current_idx INTEGER NOT NULL,
    cash REAL NOT NULL,
    initial_cash REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL,
    finished_at TEXT
  );

  -- 게임 하나에서 여러 종목을 동시에 보유할 수 있도록 게임별 종목별 보유 수량을 저장한다.
  CREATE TABLE IF NOT EXISTS holdings (
    game_id TEXT NOT NULL REFERENCES games(id),
    stock_id INTEGER NOT NULL REFERENCES stocks(id),
    shares INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (game_id, stock_id)
  );

  CREATE TABLE IF NOT EXISTS leaderboard (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_name TEXT NOT NULL,
    initial_cash REAL NOT NULL,
    final_value REAL NOT NULL,
    return_pct REAL NOT NULL,
    created_at TEXT NOT NULL
  );
`);

module.exports = db;
