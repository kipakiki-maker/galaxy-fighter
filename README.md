# 주식 투자 게임

과거 주가 데이터를 기반으로 하루씩 진행하며 매수/매도를 체험하는 가상 투자 게임입니다.
**시세 진행, 매수/매도 체결, 잔고 계산은 전부 서버(backend)에서 처리**하고, 프론트엔드는 화면(인터페이스) 역할만 합니다.

## 구조

```
backend/   Node.js + Express + SQLite API 서버 (주가 데이터, 게임 상태, 리더보드)
frontend/  정적 HTML/JS/CSS (백엔드 API만 호출하는 화면)
```

### 게임 규칙
- 가상 시드머니 1,000만원으로 시작
- 게임을 시작하면 서버가 모든 종목이 공유하는 과거 날짜 축에서 60거래일 구간을 무작위로 배정
- 게임 중에는 등록된 종목(삼성전자, SK하이닉스, Apple, Tesla) 아무거나 자유롭게 매수/매도 가능 — 종목 카드를 클릭해서 전환
- "다음 날" 버튼으로 하루씩 진행하며, 그날 종가로만 매수/매도 가능 (미래 시세는 클라이언트에 노출되지 않음)
- 마지막 날에 도달하거나 "지금 종료하기"를 누르면 보유 종목 전체를 현금화한 최종 평가금액과 수익률이 리더보드에 저장됨
- 리더보드는 수익률(%) 순으로 정렬

### 주가 데이터
`backend/src/scripts/seed.js`가 [stooq.com](https://stooq.com) 무료 CSV에서 실제 과거 주가(삼성전자, SK하이닉스, Apple, Tesla)를 가져옵니다.
네트워크가 막혀 있거나 요청이 실패하면 자동으로 동일한 통계적 특성을 가진 대체(synthetic) 데이터를 생성하므로, 오프라인 환경에서도 항상 동작합니다 (대체 데이터는 약 6년치, 1500거래일).
한 게임에서 여러 종목을 동시에 거래하려면 모든 종목의 날짜가 정확히 일치해야 하므로, 시드 스크립트가 모든 종목에 공통으로 존재하는 날짜만 골라 `calendar` 테이블로 정렬한 뒤 나머지는 잘라냅니다.
다른 종목을 추가하려면 `SYMBOLS` 배열에 `{ symbol, name, stooq, seed }`를 추가하고 다시 시드하면 됩니다.

## 로컬 실행

```bash
cd backend
npm install
npm run seed      # 주가 데이터 채우기 (최초 1회, 이후 시세 갱신 시 재실행)
npm start         # http://localhost:4000
```

다른 터미널에서 프론트엔드 정적 서버 실행:

```bash
cd frontend
python3 -m http.server 8080   # 또는 npx serve .
```

브라우저에서 `http://localhost:8080` 접속. `frontend/config.js`의 `API_BASE`가 기본적으로 `http://localhost:4000`을 가리킵니다.

> 이전 버전(종목별 게임)으로 만들어둔 `backend/data/game.db` 파일이 있다면 스키마가 달라 오류가 날 수 있습니다. 삭제 후 `npm run seed`를 다시 실행하세요.

## 무료로 배포하기

### 백엔드: Render (무료 웹서비스)
1. 이 저장소를 GitHub에 push
2. [render.com](https://render.com)에서 New → Web Service, 이 저장소 연결
3. Root Directory: `backend`
4. Build Command: `npm install && npm run seed`
5. Start Command: `npm start`
6. 배포되면 `https://xxxx.onrender.com` 같은 URL이 생성됨

> ⚠️ Render 무료 플랜은 디스크가 재배포 시 초기화됩니다. 즉, 새로 배포할 때마다 리더보드 기록이 초기화될 수 있습니다.
> 리더보드를 영구 보존하고 싶다면 [Supabase](https://supabase.com) 무료 Postgres로 `games`/`leaderboard` 테이블만 옮기는 방법을 추천합니다 (주가 데이터는 어차피 코드에 포함되므로 그대로 두어도 무방).
> 개인용/데모 용도로는 SQLite 그대로 사용해도 충분합니다.

### 프론트엔드: Netlify / Vercel / GitHub Pages (모두 무료)
1. `frontend/config.js`에서 `API_BASE`를 배포한 Render URL로 변경
   ```js
   window.API_BASE = "https://xxxx.onrender.com";
   ```
2. `frontend` 폴더를 정적 사이트로 배포 (드래그 앤 드롭 또는 저장소 연결)

배포 후에는 프론트엔드 URL만 공유하면, 접속한 모든 사람이 같은 서버의 리더보드를 공유하게 됩니다.

## API 요약

| Method | Path | 설명 |
|---|---|---|
| GET | `/api/stocks` | 등록된 종목 목록 |
| POST | `/api/games` | 새 게임 시작 `{ playerName }` (모든 종목을 함께 배정) |
| GET | `/api/games/:id` | 게임 상태 조회 (보유 종목 전체 포함) |
| POST | `/api/games/:id/trade` | 매수/매도 `{ symbol, action: 'buy'|'sell', quantity }` |
| POST | `/api/games/:id/next-day` | 다음 거래일로 진행 |
| POST | `/api/games/:id/cash-out` | 조기 종료 및 리더보드 등록 |
| GET | `/api/leaderboard?limit=20` | 리더보드 조회 |
