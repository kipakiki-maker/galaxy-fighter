require("dotenv").config();
const express = require("express");
const cors = require("cors");

const stocksRouter = require("./routes/stocks");
const gamesRouter = require("./routes/games");
const leaderboardRouter = require("./routes/leaderboard");

const app = express();
app.use(cors());
app.use(express.json());

app.get("/api/health", (req, res) => res.json({ ok: true }));
app.use("/api/stocks", stocksRouter);
app.use("/api/games", gamesRouter);
app.use("/api/leaderboard", leaderboardRouter);

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: "서버 오류가 발생했습니다." });
});

const PORT = process.env.PORT || 4000;
app.listen(PORT, () => {
  console.log(`Stock game API listening on port ${PORT}`);
});
