# Deployment guide — Krikbuzz Live

## A. MongoDB Atlas
1. Create a free MongoDB Atlas cluster.
2. Create a database user and password.
3. In Network Access, allow your deployment provider's outbound IPs. For a quick hackathon demo you can temporarily allow `0.0.0.0/0`; use a restricted allowlist for production.
4. Copy the connection string and replace the password. Example:
   `mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/krikbuzz?retryWrites=true&w=majority`

## B. Deploy the API + WebSocket server on Render
1. Push this repository to GitHub.
2. In Render choose **New → Web Service**, connect the repository.
3. Set **Root Directory** to `server`.
4. Build command: `npm install`
5. Start command: `npm start`
6. Add environment variables:
   - `NODE_ENV=production`
   - `MONGODB_URI=<Atlas connection string>`
   - `JWT_SECRET=<long random secret>`
   - `CLIENT_ORIGIN=https://YOUR-VERCEL-APP.vercel.app`
   - `ADMIN_EMAIL=<your admin email>`
   - `ADMIN_PASSWORD=<strong admin password>`
   - `GROQ_API_KEY=<optional Groq key>`
   - `PORT` is supplied by Render.
7. Deploy and wait for the service to become Live.
8. Test `https://YOUR-RENDER-SERVICE.onrender.com/api/health`. Expected: `{"status":"ok"}`.
9. Test the WebSocket with a client using `wss://YOUR-RENDER-SERVICE.onrender.com/ws?matchId=demo&since=0`.

**Important:** use a persistent always-on instance for a continuously running demo match. Free hosting may sleep, restart or have resource limits; the simulator resumes when the process starts, but cannot emit while the service is asleep.

## C. Deploy the React client on Vercel
1. In Vercel choose **Add New → Project** and import the same GitHub repository.
2. Set **Root Directory** to `client`.
3. Framework preset: Vite.
4. Build command: `npm run build`; output directory: `dist`.
5. Add environment variable:
   `VITE_API_URL=https://YOUR-RENDER-SERVICE.onrender.com`
6. Add:
   `VITE_WS_URL=wss://YOUR-RENDER-SERVICE.onrender.com`
7. Deploy.
8. Copy the Vercel URL and update Render's `CLIENT_ORIGIN` to that exact origin, then redeploy the API.
9. Open the Vercel URL, sign up as a fan, and verify the live score, commentary, chat and Ask Match.

## D. Admin access
Use the `ADMIN_EMAIL` and `ADMIN_PASSWORD` configured on Render. The backend provisions/promotes that account at startup. Do not expose these values in the frontend or commit `.env` files.

## E. Final smoke tests
- `GET /api/health` returns status ok.
- Signup/login returns token and user.
- A fan can read balls, predict, chat and ask.
- A fan receives 403 from `/simulate`.
- Admin can call `/simulate`.
- Open two browsers and verify both receive the same increasing ball sequence.
- Disconnect one browser, wait for several balls, reconnect using the last `seq`, and verify replay arrives in order.

## Production hardening before a large public launch
Use Redis Pub/Sub or Redis Streams for cross-instance socket fan-out, a shared rate limiter, a job queue for AI tasks, monitoring, structured logs, database indexes, backups, abuse reporting, and load tests. Restrict CORS, secrets and database network access. Add a provider-specific uptime and restart policy.
