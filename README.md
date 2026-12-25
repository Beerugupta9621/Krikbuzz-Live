# Krikbuzz Live

## 🚀 Live Demo

**Krikbuzz Live is deployed and available online!**

🌐 **Live Website:** https://krikbuzz-live-one-psi.vercel.app

⚙️ **Backend API:** https://krikbuzz-live-mmk2.onrender.com

💚 **API Health Check:** https://krikbuzz-live-mmk2.onrender.com/api/health

### Features
- Live cricket scoreboard and ball-by-ball updates
- Real-time WebSocket connection
- AI-powered cricket commentary
- Match predictions and leaderboard
- Fan chat
- Ask the Match AI assistant
- JWT authentication


A full-stack, real-time cricket match centre built with React, Express, MongoDB, native WebSockets (`ws`), JWT authentication and optional Groq AI.

## Features
- Always-live `demo` match; simulator creates a delivery every 2 seconds.
- Persisted, sequenced ball events and reconnect replay.
- Raw WebSocket endpoint: `ws://localhost:5000/ws?matchId=demo&since=0`.
- JWT fan/admin roles; admin is provisioned using environment variables.
- Predictions, over locking, scoring and leaderboard.
- Per-match chat, 5 messages / 10 seconds rate limit and moderation.
- AI commentary is asynchronous and cannot block ball delivery.
- Ask the match answers from persisted match data; unknown questions are declined.
- Mobile-first React UI.

## Requirements
Node.js 20+, MongoDB 6+ (local or Atlas).

## Local setup
1. Copy `server/.env.example` to `server/.env` and fill values.
2. Copy `client/.env.example` to `client/.env`.
3. In one terminal:
   ```bash
   cd server
   npm install
   npm run dev
   ```
4. In another terminal:
   ```bash
   cd client
   npm install
   npm run dev
   ```
5. Open http://localhost:5173.

The API is at http://localhost:5000. Health: `/api/health`.

## Admin
Set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in `server/.env`. On startup, the server creates or promotes this account to `admin`. Sign in through the normal login screen.

## AI
Set `GROQ_API_KEY` to enable AI-generated ball commentary and moderation. Without it, deterministic safe commentary and local moderation are used. The Ask Match endpoint is deliberately data-grounded and only answers supported statistical questions.

## Required API contract
- `GET /api/health`
- `POST /api/auth/signup`, `POST /api/auth/login`
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>`
- `GET /ws?matchId=<id>&since=<seq>` (raw WebSocket)
- `POST /api/matches/:id/predictions`
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat`
- `GET /api/matches/:id/chat`
- `POST /api/matches/:id/ask`
- `POST /api/matches/:id/simulate` (admin only)

## WebSocket replay guarantee
A client connects with its last received sequence. The server marks that connection as replaying, reads all persisted balls after the requested sequence in ascending order, sends them, then flushes any live balls queued during replay. This prevents a live event from overtaking replay events. Clients should still de-duplicate by `seq`.

## Deployment
See `DEPLOYMENT.md` for MongoDB Atlas + Render + Vercel deployment steps.

## Scale discussion
This starter is a single-node deployment. At 100k concurrent fans, the first pressure points are open socket memory/file descriptors, fan-out CPU, database reads/writes and hot-match traffic. Run multiple stateless API/socket instances, use Redis Pub/Sub (or a durable stream) for cross-instance fan-out, put a load balancer in front with WebSocket support, batch/persist events, cache snapshots, and load-test with realistic network conditions. The included `ws` hub is intentionally a clear single-instance implementation; Redis clustering is a documented next scaling step, not falsely claimed as implemented.

## Contract smoke test
With the server running, open another terminal in `server` and run `node scripts/smoke-test.js`. It checks health, signup, login, demo match, balls response and that a fan cannot use the admin simulator.
