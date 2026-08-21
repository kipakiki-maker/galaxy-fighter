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

  CREATE TABLE IF NOT EXISTS prices (
    stock_id INTEGER NOT NULL REFERENCES stocks(id),
    date TEXT NOT NULL,
    close REAL NOT NULL,
    PRIMARY KEY (stock_id, date)
  );

  CREATE TABLE IF NOT EXISTS games (
    id TEXT PRIMARY KEY,
    player_name TEXT NOT NULL,
    stock_id INTEGER NOT NULL REFERENCES stocks(id),
    start_idx INTEGER NOT NULL,
    end_idx INTEGER NOT NULL,
    current_idx INTEGER NOT NULL,
    cash REAL NOT NULL,
    shares INTEGER NOT NULL DEFAULT 0,
    initial_cash REAL NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    created_at TEXT NOT NULL,
    finished_at TEXT
  );

  CREATE TABLE IF NOT EXISTS leaderboard (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    player_name TEXT NOT NULL,
    stock_symbol TEXT NOT NULL,
    initial_cash REAL NOT NULL,
    final_value REAL NOT NULL,
    return_pct REAL NOT NULL,
    created_at TEXT NOT NULL
  );
`);

module.exports = db;
