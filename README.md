# 📊 MetaTrader 5 Personal Trading Journal & Analytics Dashboard

A premium, modern, and high-fidelity personal trading journal and analytics dashboard designed specifically for day traders executing on **MetaTrader 5 (MT5)**. Inspired by leading analytics platforms like TradeZella, TradesViz, and TraderSync, this local application automatically synchronizes closed trades/deals, compiles them into structured positions in MongoDB, and presents real-time analytics in a fully responsive, SaaS-style React client.

> 🚀 **Quick start (Windows):** after the one-time setup, double-click `start.bat` in the project root. It opens MetaTrader 5, starts the server and the site, and opens the journal in your browser.

> 📖 **User guide (Hebrew):** open [`docs/user-guide.html`](docs/user-guide.html) in your browser for step-by-step setup, connecting an MT5 account, a tour of every page and troubleshooting.

## 🎬 Demo

![Trading Journal demo: dashboard, trades log, trade replay and calendar](screenshots/demo_preview.webp)

A one-minute walkthrough: performance dashboard, merged vs. per-position trades log, trade replay with the journal review, and the monthly P&L calendar. Shown with demo data.

▶️ **[Watch the full-quality video (MP4)](screenshots/TradingJournal_demo.mp4)**

---

## 🤖 TradeMind: AI Trading Analyst (Claude API)

TradeMind is an AI layer on top of the journal. It answers questions about *your own* trades and writes a weekly coaching review, and it is built so the model cannot make numbers up.

### AI Analyst chat (agent with tools)
Ask in Hebrew or English, e.g. *"On which weekdays do I lose money?"* or *"Compare this month with last month"*.
*   **Tool use:** Claude (`claude-opus-5-5`) runs an agent loop over 5 read-only tools: journal overview, performance summary, breakdown by weekday / hour / session / symbol / strategy / mistake tag / emotion / rule-following, list trades (with your notes), and compare periods.
*   **Same numbers as the dashboard:** the tools read trades through the same grouping layer the dashboard uses (`backend/src/ai/stats.ts`). The model only sees validated tool inputs and outputs, never the database.
*   **Streaming UI:** answers stream over Server-Sent Events (`POST /api/ai/chat`). The page shows each tool call live, renders markdown tables, and shows tokens and latency per answer.
*   **Multi-turn:** follow-up questions keep the conversation server-side, replayed exactly as the API returned it.
*   **Production details:** prompt caching on the system prompt, server-side fallback on safety declines, retry on dropped connections, and a guard for tool calls cut off by `max_tokens`.

### Weekly Review (structured output + grounding check)
A one-click review of any Monday-Sunday week: a grade, a headline, key metrics, what worked, what hurt, rule breaks, and 1-3 process goals for next week.
*   **Workflow, not agent:** the code computes every statistic for the week (and the week before) into a flat fact sheet, then makes **one** Claude call whose output must match a Zod schema (structured outputs).
*   **Every number is checked:** each metric must cite the fact key it came from. `verifyReview()` checks every cited number and trade id against the fact sheet, with no second model call, and the page shows an "all numbers verified" badge.
*   **Bilingual in one call:** every text field is written in English and Hebrew, so switching the UI language is instant and free.
*   **Cost:** about 6-8 cents per review. Reviews are cached per week (`GET /api/ai/weekly-review`).

### Tests and evals
*   `npm run ai:test`: offline checks of the statistics and of the review grounding check. No database, no API calls, no cost.
*   `npm run ai:selftest`: runs every agent tool against the real database and compares the totals with the dashboard.
*   `npm run ai:eval`: asks the agent questions whose answers are computed in code and checks that each answer states the right number and used a tool. This one calls the model.
*   CLI: `npm run ask -- "your question"` and `npm run review -- 2026-11-23`.

```
 React page ──SSE──► Express /api/ai/chat ──► Claude tool runner ──► read-only tools ──► trade grouping ──► MongoDB
 React page ──GET──► /api/ai/weekly-review ──► fact sheet (code) ──► 1 structured call ──► verifyReview() ──► cached JSON
```

Code: [`backend/src/ai/`](backend/src/ai) (agent, tools, stats, weekly review, evals), [`backend/src/routes/ai.ts`](backend/src/routes/ai.ts), [`frontend/src/pages/AiAnalyst.tsx`](frontend/src/pages/AiAnalyst.tsx), [`frontend/src/pages/WeeklyReview.tsx`](frontend/src/pages/WeeklyReview.tsx).

To turn it on, add `ANTHROPIC_API_KEY` to `backend/.env` (see step 2 below). The rest of the journal works without it.

---

## 🏗️ Architecture & System Design

The application consists of three main components running in a local environment:

```
                  ┌────────────────────────────────────────┐
                  │      MetaTrader 5 Desktop (Windows)    │
                  └───────────────────┬────────────────────┘
                                      │
                                      ▼ (Python MetaTrader5 API)
                  ┌────────────────────────────────────────┐
                  │          Python Sync Worker            │
                  │   - Daemon polling every 60 seconds    │
                  │   - Fast-response manual sync trigger  │
                  └───────────────────┬────────────────────┘
                                      │
                                      ▼ (HTTP REST API Import)
                  ┌────────────────────────────────────────┐
                  │       Node.js Express API Server       │
                  │             (TypeScript)               │
                  └───────────────────┬────────────────────┘
                                      │
                                      ▼ (Mongoose ODM)
                  ┌────────────────────────────────────────┐
                  │             MongoDB Atlas              │
                  │       (Database: trading_journal)      │
                  └───────────────────▲────────────────────┘
                                      │
                                      │ (REST Client Fetching)
                  ┌───────────────────┴────────────────────┘
                  │          React SPA Dashboard           │
                  │      (Vite + TS + Tailwind CSS)        │
                  └────────────────────────────────────────┘
```

---

## 📸 Screenshots & Example Output

### 📈 Personal Trading Dashboard & Equity Curve
![Dashboard Screenshot](screenshots/dashboard.png)

### 📋 Interactive Trade Ledger & Multi-Sort Filters
![Trades Ledger Screenshot](screenshots/trades_log.png)

---

## 🛠️ Complete Technology Stack

The project is built entirely on modern, type-safe languages and scalable libraries:

### 1. Frontend (React Client SPA)
*   **Core Framework:** React 18 (TypeScript)
*   **Build Tool & Dev Server:** Vite
*   **Routing:** React Router DOM v6 (Client-side page navigation)
*   **Data Visualization:** Recharts (High-performance SVG charts for equity curve, drawdowns, and daily distributions)
*   **Icons:** Lucide React
*   **Styling:** Tailwind CSS (Curated SaaS dark mode UI, glassmorphic card overlays, responsive layouts)

### 2. Backend (Node.js REST API)
*   **Runtime:** Node.js
*   **API Framework:** Express.js (TypeScript)
*   **Mongoose ODM:** MongoDB connection, schema validation, indexing, and indexing optimizations
*   **Development Tools:** `ts-node-dev` for fast reload, TypeScript compiler
*   **Validation:** Zod Schema Validation
*   **AI:** Anthropic TypeScript SDK (Claude tool runner, streaming, structured outputs, prompt caching)

### 3. Sync Daemon (Python Worker)
*   **Integration Core:** `MetaTrader5` (Desktop terminal connector package)
*   **Data Manipulation:** Pandas (High-speed table manipulation, calculations, date parsing)
*   **HTTP Communication:** Requests (Posting payload array to `/api/trades/import` endpoint)
*   **Configuration:** python-dotenv (Multi-environment configuration support)

---

## ⚡ Key Features

*   **Automated Background Synchronization:** Python worker daemon automatically scans your MT5 account history every 60 seconds and updates your journal.
*   **Manual Override Sync:** Click the "Sync Now" button directly in the React client to trigger an instant synchronization process (worker polls and responds within 5 seconds).
*   **Advanced Trade Aggregation:** Groups raw entry and exit deals into composite Positions using MT5 `position_id` tracking. Computes exit-weighted average prices, net profits, and hold duration.
*   **Interactive Multi-Timeframe Analytics:** Displays dynamic statistics (Win Rate, Profit Factor, Risk-to-Reward, Max Drawdown) computed client-side using custom filters (Week, Month, Quarter, Year, All).
*   **Full Journal Workshop:** Track mental/emotional trade tags (e.g. FOMO, Greedy, Calm), rate executions (1-10), tag mistakes (e.g. Early Exit, Bad Entry), log strategies, write markdown notes, and attach charts before/after execution.
*   **Responsive Multi-Sort Ledger:** Easily sort all closed executions by close date, symbol, trade volume, or net profit in ascending or descending directions.
*   **Monthly Performance Calendar:** A visual grid representation of your trading history. Profits are shown in green, losses in red. Click any calendar date to view the full details of that day's trades.
*   **AI Analyst and Weekly Review:** ask questions about your trading in Hebrew or English, and get a weekly review whose numbers are checked against your data (see [TradeMind](#-trademind-ai-trading-analyst-claude-api) above).

---

## 🚀 Installation & Getting Started

### 📋 Prerequisites
*   **OS:** Windows (required to run the MetaTrader 5 Terminal and the Python `MetaTrader5` library).
*   **MetaTrader 5 Desktop Client:** Logged in and running on your workstation.
*   **Node.js:** v18 or newer.
*   **Python:** v3.8 or newer.
*   **MongoDB Atlas:** Connection string (or local MongoDB database).

---

### 📦 Step-by-Step Setup

#### 1. Database Setup
1. Log in to [MongoDB Atlas](https://www.mongodb.com/cloud/atlas) or start a local MongoDB server.
2. Create a database called `trading_journal`.
3. Obtain your connection URL string.

---

#### 2. Backend REST API Installation
1. Open a terminal and navigate to the backend folder:
    ```bash
    cd backend
    ```
2. Install the required Node.js packages:
    ```bash
    npm install
    ```
3. Copy `.env.example` to create `.env`:
    ```bash
    copy .env.example .env   # Windows (macOS/Linux: cp)
    ```
4. Edit the new `.env` and fill in your MongoDB connection details:
    ```env
    PORT=5000
    MONGO_URI=mongodb+srv://<username>:<password>@cluster.mongodb.net/trading_journal?retryWrites=true&w=majority
    CLIENT_URL=http://localhost:5173
    # Optional: enables the AI Analyst and Weekly Review pages
    ANTHROPIC_API_KEY=your-key-from-console.anthropic.com
    ```
5. **(Optional) Seed Mock Data:** To test the dashboard immediately with 30 days of realistic trading history, run the seeding script:
    ```bash
    npm run seed
    ```
6. Start the API server in development mode:
    ```bash
    npm run dev
    ```
    *The API will start running at [http://localhost:5000](http://localhost:5000).*

---

#### 3. Frontend Dashboard Client Installation
1. Open a separate terminal and navigate to the frontend folder:
    ```bash
    cd frontend
    ```
2. Install Node.js packages:
    ```bash
    npm install
    ```
3. Copy `.env.example` to create `.env`:
    ```bash
    copy .env.example .env   # Windows (macOS/Linux: cp)
    ```
4. Verify the backend connection URL in `.env`:
    ```env
    VITE_API_URL=http://localhost:5000/api
    ```
5. Start the Vite React development server:
    ```bash
    npm run dev
    ```
    *The dashboard will be active at [http://localhost:5173](http://localhost:5173).*

---

#### 4. Python MT5 Sync Worker Setup
1. Open a separate terminal and navigate to the sync folder:
    ```bash
    cd sync
    ```
2. Install Python dependencies:
    ```bash
    pip install -r requirements.txt
    ```
3. Copy `.env.example` to create `.env` and configure synchronization values:
    ```env
    API_URL=http://localhost:5000/api
    SYNC_INTERVAL_SECONDS=60
    ```
4. Ensure your MetaTrader 5 Terminal is open and running.
5. **That's it — the backend runs the sync itself.** When you add an account, its full trade history is imported immediately; after that the backend syncs every `SYNC_INTERVAL_SECONDS` (set in `backend/.env`, `0` disables it). Trades are stored in MongoDB, so history stays available even when MT5 is closed.
6. **(Optional) Manual runs:** a single sync pass (`python mt5_sync_once.py`), or a standalone loop (`python mt5_sync_worker.py`) if the sync runs on a different machine than the backend.

---

## ⚙️ Advanced Workflows

### Smart Trade Grouping
MetaTrader 5 records every partial close and every scaled-in position as a separate deal. The backend (`backend/src/utils/tradeGrouping.ts`) merges them into trades:
*   Exits that belong to the same MT5 position are always one trade.
*   Positions on the same symbol and direction that open while the previous one is still running, or within `mergeWindowMinutes` (default 5) after it closed, join that trade.
*   Net profit, volume and commissions are summed; entry/exit prices are volume-weighted. Lists, statistics and the calendar all use the merged trades.
*   Merging can be turned off or tuned in **Settings**; the Trades Log can always show each position separately.

### Real Balances per Time Range
The sync stores MT5 deposits and withdrawals, so the dashboard rebuilds the actual account balance at the start and end of any selected range. The break-even line defaults to the range's opening balance and can be overridden.

### Trade Replay Charts
Each trade page shows MT5 candles before, during and after the trade with entry/exit arrows (`sync/mt5_candles.py`). Candles are cached in MongoDB, so charts keep working when MT5 is closed.

### Risk Management & Stop Loss Tracking
During synchronization, the worker references entry order ticket details in MT5 to pull Stop Loss (SL) and Take Profit (TP) points. It then calculates the Risk Gain ratio ($R$) based on the trader's starting capital and risk percentage parameters configured in the settings.

---

## 🔒 Security & Data Privacy
*   **Local Data:** Your trading records, notes, and screenshots are stored on your local machine and your private MongoDB Atlas cluster.
*   **AI features are opt-in:** only when you use the AI Analyst or Weekly Review are the relevant trade statistics and journal notes sent to the Anthropic API to answer you. Screenshots are never sent. Without `ANTHROPIC_API_KEY`, nothing leaves your machine.
*   **API Security:** Environment configurations (`.env`) containing MongoDB credentials and server ports are listed in `.gitignore` to prevent accidental public disclosure.
