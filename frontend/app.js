const API_BASE = window.API_BASE;

const screens = {
  start: document.getElementById("screen-start"),
  game: document.getElementById("screen-game"),
  result: document.getElementById("screen-result"),
  leaderboard: document.getElementById("screen-leaderboard"),
};

let currentGame = null;
let selectedSymbol = null;

function showScreen(name) {
  Object.values(screens).forEach((el) => el.classList.add("hidden"));
  screens[name].classList.remove("hidden");
}

function formatKRW(n) {
  return Math.round(n).toLocaleString("ko-KR") + "원";
}

function formatPct(n) {
  const sign = n > 0 ? "+" : "";
  return `${sign}${n.toFixed(2)}%`;
}

async function api(path, options) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.error || "요청 실패");
  return data;
}

function drawChart(priceHistory) {
  const canvas = document.getElementById("chart");
  const ctx = canvas.getContext("2d");
  const w = canvas.width;
  const h = canvas.height;
  ctx.clearRect(0, 0, w, h);

  if (priceHistory.length < 2) {
    ctx.fillStyle = "#8b93a7";
    ctx.font = "13px sans-serif";
    ctx.fillText("데이터 수집 중...", 12, h / 2);
    return;
  }

  const prices = priceHistory.map((p) => p.close);
  const min = Math.min(...prices);
  const max = Math.max(...prices);
  const pad = 16;
  const range = max - min || 1;

  const xStep = (w - pad * 2) / (prices.length - 1);
  const toY = (v) => h - pad - ((v - min) / range) * (h - pad * 2);

  const up = prices[prices.length - 1] >= prices[0];
  ctx.strokeStyle = up ? "#ff5b5b" : "#4d8dff";
  ctx.lineWidth = 2;
  ctx.beginPath();
  prices.forEach((p, i) => {
    const x = pad + i * xStep;
    const y = toY(p);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  ctx.fillStyle = "#8b93a7";
  ctx.font = "11px sans-serif";
  ctx.fillText(max.toLocaleString("ko-KR"), 4, 12);
  ctx.fillText(min.toLocaleString("ko-KR"), 4, h - 6);
}

function renderStockList(game) {
  const list = document.getElementById("stock-list");
  list.innerHTML = game.stocks
    .map(
      (s) => `
      <div class="stock-card ${s.symbol === selectedSymbol ? "active" : ""}" data-symbol="${s.symbol}">
        <div class="name">${s.name}</div>
        <div class="price">${formatKRW(s.currentPrice)}</div>
        ${s.shares > 0 ? `<div class="shares">${s.shares}주 보유</div>` : ""}
      </div>`
    )
    .join("");

  list.querySelectorAll(".stock-card").forEach((el) => {
    el.addEventListener("click", () => {
      selectedSymbol = el.dataset.symbol;
      renderGame(currentGame);
    });
  });
}

function renderGame(game) {
  currentGame = game;
  if (!selectedSymbol || !game.stocks.find((s) => s.symbol === selectedSymbol)) {
    selectedSymbol = game.stocks[0].symbol;
  }
  showScreen("game");

  document.getElementById("day-progress").textContent =
    `${game.dayNumber}/${game.totalDays}일 · ${game.currentDate}`;

  document.getElementById("stat-portfolio").textContent = formatKRW(game.portfolioValue);
  document.getElementById("stat-cash").textContent = formatKRW(game.cash);

  const returnEl = document.getElementById("stat-return");
  returnEl.textContent = formatPct(game.returnPct);
  returnEl.className = "value " + (game.returnPct >= 0 ? "pos" : "neg");

  renderStockList(game);

  const selected = game.stocks.find((s) => s.symbol === selectedSymbol);
  document.getElementById("selected-stock-label").textContent = `${selected.name} 현재가`;
  document.getElementById("stat-price").textContent = formatKRW(selected.currentPrice);
  document.getElementById("stat-shares").textContent = `${selected.shares}주`;
  drawChart(selected.priceHistory);

  document.getElementById("trade-error").classList.add("hidden");

  if (game.status === "finished") {
    renderResult(game);
  }
}

function renderResult(game) {
  showScreen("result");
  document.getElementById("result-summary").innerHTML = `
    <strong>${game.playerName}</strong>님의 투자 결과<br/>
    최종 평가금액: <strong>${formatKRW(game.portfolioValue)}</strong><br/>
    수익률: <strong style="color:${game.returnPct >= 0 ? "#ff5b5b" : "#4d8dff"}">${formatPct(game.returnPct)}</strong>
  `;
}

async function loadLeaderboard() {
  const rows = await api("/api/leaderboard?limit=20");
  const tbody = document.getElementById("leaderboard-body");
  tbody.innerHTML = rows
    .map(
      (r, i) => `
      <tr>
        <td>${i + 1}</td>
        <td>${r.playerName}</td>
        <td class="${r.returnPct >= 0 ? "pos" : "neg"}">${formatPct(r.returnPct)}</td>
        <td>${formatKRW(r.finalValue)}</td>
      </tr>`
    )
    .join("");
  showScreen("leaderboard");
}

document.getElementById("btn-start").addEventListener("click", async () => {
  const errEl = document.getElementById("start-error");
  errEl.classList.add("hidden");
  const playerName = document.getElementById("player-name").value.trim();
  if (!playerName) {
    errEl.textContent = "닉네임을 입력해주세요.";
    errEl.classList.remove("hidden");
    return;
  }
  try {
    selectedSymbol = null;
    const game = await api("/api/games", {
      method: "POST",
      body: JSON.stringify({ playerName }),
    });
    renderGame(game);
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove("hidden");
  }
});

async function trade(action) {
  const errEl = document.getElementById("trade-error");
  errEl.classList.add("hidden");
  const quantity = Number(document.getElementById("qty").value);
  try {
    const game = await api(`/api/games/${currentGame.id}/trade`, {
      method: "POST",
      body: JSON.stringify({ symbol: selectedSymbol, action, quantity }),
    });
    renderGame(game);
  } catch (err) {
    errEl.textContent = err.message;
    errEl.classList.remove("hidden");
  }
}

document.getElementById("btn-buy").addEventListener("click", () => trade("buy"));
document.getElementById("btn-sell").addEventListener("click", () => trade("sell"));

document.getElementById("btn-next-day").addEventListener("click", async () => {
  const game = await api(`/api/games/${currentGame.id}/next-day`, { method: "POST" });
  renderGame(game);
});

document.getElementById("btn-cash-out").addEventListener("click", async () => {
  const game = await api(`/api/games/${currentGame.id}/cash-out`, { method: "POST" });
  renderGame(game);
});

document.getElementById("btn-play-again").addEventListener("click", () => {
  selectedSymbol = null;
  showScreen("start");
});

document.getElementById("btn-show-leaderboard").addEventListener("click", loadLeaderboard);
document.getElementById("btn-show-leaderboard-from-start").addEventListener("click", loadLeaderboard);
document.getElementById("btn-back-to-start").addEventListener("click", () => showScreen("start"));
