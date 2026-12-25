
import 'dotenv/config';
import http from 'node:http';
import express from 'express';
import cors from 'cors';
import bcrypt from 'bcryptjs';
import mongoose from 'mongoose';
import { WebSocketServer } from 'ws';

import { User, Match, Ball, Prediction, Chat } from './models.js';
import { requireAuth, requireAdmin, signToken } from './auth.js';
import { makeCommentary, moderateMessage, askGroq } from './ai.js';

const app = express();
const server = http.createServer(app);

// ==================== CORS ====================

const allowedOrigins = [
  'http://localhost:5173',
  'https://krikbuzz-live-one-psi.vercel.app',
  ...(process.env.CLIENT_ORIGIN || '')
    .split(',')
    .map(origin => origin.trim())
    .filter(Boolean)
];

const corsOptions = {
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      return callback(null, true);
    }

    console.log('Blocked CORS origin:', origin);
    return callback(new Error(`CORS blocked origin: ${origin}`));
  },
  credentials: true,
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization']
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));
app.use(express.json({ limit: '30kb' }));

// ==================== WEBSOCKET ====================

const clients = new Map();
const chatWindows = new Map();

function send(socket, payload) {
  if (socket.readyState === 1) {
    socket.send(JSON.stringify(payload));
  }
}

function broadcast(matchId, payload) {
  const set = clients.get(matchId);
  if (!set) return;

  for (const client of set) {
    if (client.replaying) {
      client.queue.push(payload);
    } else {
      send(client.socket, payload);
    }
  }
}

// ==================== DEMO MATCH ====================

async function ensureDemo() {
  let match = await Match.findOne({ matchId: 'demo' });

  if (!match) {
    match = await Match.create({
      matchId: 'demo',
      title: 'India vs Australia · Demo Series',
      teamA: 'IND',
      teamB: 'AUS',
      status: 'LIVE'
    });
  }

  return match;
}

// ==================== HEALTH ====================

app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok' });
});

// ==================== SIGNUP ====================

app.post('/api/auth/signup', async (req, res) => {
  try {
    const { email, password, name } = req.body || {};

    if (!email || !password || !name || password.length < 8) {
      return res.status(400).json({
        message: 'Name, valid email and password (8+ characters) are required'
      });
    }

    const normalized = String(email).trim().toLowerCase();

    if (await User.findOne({ email: normalized })) {
      return res.status(409).json({
        message: 'Email already registered'
      });
    }

    const user = await User.create({
      name: String(name).trim().slice(0, 50),
      email: normalized,
      passwordHash: await bcrypt.hash(password, 12),
      role: 'fan'
    });

    res.status(201).json({
      token: signToken(user),
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role
      }
    });

  } catch (e) {
    console.error('Signup error:', e);
    res.status(500).json({ message: 'Could not create account' });
  }
});

// ==================== LOGIN ====================

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body || {};

    const user = await User.findOne({
      email: String(email || '').trim().toLowerCase()
    });

    if (!user || !(await bcrypt.compare(password || '', user.passwordHash))) {
      return res.status(401).json({
        message: 'Incorrect email or password'
      });
    }

    res.json({
      token: signToken(user),
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role
      }
    });

  } catch (e) {
    console.error('Login error:', e);
    res.status(500).json({ message: 'Login failed' });
  }
});

// ==================== MATCHES ====================

app.get('/api/matches', async (_req, res) => {
  try {
    const matches = await Match.find()
      .sort({ updatedAt: -1 })
      .lean();

    res.json({ matches });

  } catch (e) {
    console.error('Matches error:', e);
    res.status(500).json({ message: 'Could not fetch matches' });
  }
});

// ==================== BALL HISTORY ====================

app.get('/api/matches/:id/balls', async (req, res) => {
  try {
    const since = Math.max(
      0,
      Number.parseInt(req.query.since || '0', 10) || 0
    );

    const balls = await Ball.find({
      matchId: req.params.id,
      seq: { $gt: since }
    })
      .sort({ seq: 1 })
      .limit(500)
      .lean();

    res.json({ balls });

  } catch (e) {
    console.error('Balls error:', e);
    res.status(500).json({ message: 'Could not fetch balls' });
  }
});

// ==================== CHAT HISTORY ====================

app.get('/api/matches/:id/chat', async (req, res) => {
  try {
    const messages = await Chat.find({
      matchId: req.params.id
    })
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    res.json({ messages: messages.reverse() });

  } catch (e) {
    console.error('Chat fetch error:', e);
    res.status(500).json({ message: 'Could not fetch chat' });
  }
});

// ==================== PREDICTIONS ====================

app.post('/api/matches/:id/predictions', requireAuth, async (req, res) => {
  try {
    const { innings, over, bucket } = req.body || {};

    if (
      !['0-5', '6-10', '11+'].includes(bucket) ||
      !Number.isInteger(Number(innings)) ||
      !Number.isInteger(Number(over)) ||
      Number(over) < 0
    ) {
      return res.status(400).json({
        message: 'Valid innings, over and bucket are required'
      });
    }

    const match = await Match.findOne({
      matchId: req.params.id
    });

    if (!match) {
      return res.status(404).json({ message: 'Match not found' });
    }

    if (
      match.status !== 'LIVE' ||
      Number(innings) !== match.innings ||
      Number(over) !== Math.floor(match.legalBalls / 6) ||
      match.legalBalls % 6 !== 0
    ) {
      return res.status(409).json({
        message: 'Predictions are locked'
      });
    }

    const prediction = await Prediction.create({
      matchId: req.params.id,
      userId: req.user._id,
      innings: Number(innings),
      over: Number(over),
      bucket
    });

    res.status(201).json({ prediction });

  } catch (e) {
    if (e.code === 11000) {
      return res.status(409).json({
        message: 'You already predicted this over'
      });
    }

    console.error('Prediction error:', e);
    res.status(500).json({ message: 'Could not save prediction' });
  }
});

// ==================== LEADERBOARD ====================

app.get('/api/matches/:id/leaderboard', async (req, res) => {
  try {
    const rows = await Prediction.aggregate([
      { $match: { matchId: req.params.id } },
      {
        $group: {
          _id: '$userId',
          points: { $sum: '$points' },
          predictions: { $sum: 1 }
        }
      },
      { $sort: { points: -1, predictions: -1 } },
      { $limit: 50 },
      {
        $lookup: {
          from: 'users',
          localField: '_id',
          foreignField: '_id',
          as: 'user'
        }
      },
      {
        $unwind: {
          path: '$user',
          preserveNullAndEmptyArrays: true
        }
      },
      {
        $project: {
          name: '$user.name',
          points: 1,
          predictions: 1
        }
      }
    ]);

    res.json({ leaderboard: rows });

  } catch (e) {
    console.error('Leaderboard error:', e);
    res.status(500).json({ message: 'Could not fetch leaderboard' });
  }
});

// ==================== FAN CHAT ====================

app.post('/api/matches/:id/chat', requireAuth, async (req, res) => {
  try {
    const text = String(req.body?.text || '').trim();

    if (!text || text.length > 280) {
      return res.status(400).json({
        message: 'Message must be 1–280 characters'
      });
    }

    const now = Date.now();

    const times = (chatWindows.get(req.user.id) || [])
      .filter(t => now - t < 10000);

    if (times.length >= 5) {
      return res.status(429).json({
        message: 'Maximum 5 messages every 10 seconds'
      });
    }

    if (!(await moderateMessage(text))) {
      return res.status(422).json({
        message: 'Message blocked by community moderation'
      });
    }

    times.push(now);
    chatWindows.set(req.user.id, times);

    const message = await Chat.create({
      matchId: req.params.id,
      userId: req.user._id,
      name: req.user.name,
      text
    });

    const item = {
      id: message._id,
      matchId: message.matchId,
      name: message.name,
      text: message.text,
      createdAt: message.createdAt
    };

    broadcast(req.params.id, {
      type: 'chat',
      message: item
    });

    res.status(201).json({ message: item });

  } catch (e) {
    console.error('Chat error:', e);
    res.status(500).json({ message: 'Could not send message' });
  }
});

// ==================== ASK THE MATCH ====================

app.post('/api/matches/:id/ask', requireAuth, async (req, res) => {
  try {
    const question = String(req.body?.question || '').trim();

    if (!question || question.length > 300) {
      return res.status(400).json({
        message: 'Ask a question up to 300 characters'
      });
    }

    const match = await Match.findOne({
      matchId: req.params.id
    }).lean();

    if (!match) {
      return res.status(404).json({ message: 'Match not found' });
    }

    const balls = await Ball.find({
      matchId: req.params.id
    })
      .sort({ seq: 1 })
      .lean();

    const totalRuns = balls.reduce((sum, b) => sum + b.totalRuns, 0);
    const wickets = balls.filter(b => b.wicket).length;
    const legal = balls.filter(b => b.legal).length;

    const batterStats = {};

    for (const b of balls) {
      batterStats[b.batter] ||= { runs: 0, balls: 0 };
      batterStats[b.batter].runs += b.runs;

      if (b.legal) batterStats[b.batter].balls++;
    }

    const top = Object.entries(batterStats)
      .sort((a, b) => b[1].runs - a[1].runs)[0];

    const q = question.toLowerCase();
    let answer;

    if (/top scorer|most runs|highest scorer|leading batter/.test(q)) {
      answer = top
        ? `${top[0]} is the top scorer with ${top[1].runs} runs.`
        : 'There are no batting records yet.';

    } else if (/score|how many runs|total runs|wickets|overs|run rate/.test(q)) {
      const overs = `${Math.floor(legal / 6)}.${legal % 6}`;
      const rr = legal
        ? (totalRuns / (legal / 6)).toFixed(2)
        : '0.00';

      answer = `Stored score: ${match.teamA} ${totalRuns}/${wickets} in ${overs} overs. Run rate: ${rr}.`;

    } else if (/last ball|last delivery|latest ball/.test(q)) {
      const last = balls.at(-1);

      answer = last
        ? `Latest delivery: ${last.over}.${last.ball}: ${last.totalRuns} run(s)${last.wicket ? ', wicket' : ''}. ${last.commentary}`
        : 'No deliveries have been stored yet.';

    } else if (/how many balls|deliveries/.test(q)) {
      answer = `The database contains ${balls.length} deliveries.`;

    } else {
      answer = 'Ask about the current score, top scorer, run rate, latest ball or number of deliveries.';
    }

    if (process.env.GROQ_API_KEY && !answer.startsWith('Ask about')) {
      answer = await askGroq(
        'Rewrite the supplied cricket answer clearly. Do not add or change any facts.',
        JSON.stringify({ question, verifiedAnswer: answer }),
        answer
      );
    }

    res.json({ answer });

  } catch (e) {
    console.error('Ask Match error:', e);
    res.status(500).json({ message: 'Could not process question' });
  }
});

// ==================== SETTLE PREDICTIONS ====================

async function settleOver(matchId, innings, over) {
  const overBalls = await Ball.find({
    matchId,
    innings,
    over
  });

  if (!overBalls.length) return;

  const runs = overBalls.reduce((sum, b) => sum + b.totalRuns, 0);

  const bucket = runs <= 5
    ? '0-5'
    : runs <= 10
      ? '6-10'
      : '11+';

  const rank = {
    '0-5': 0,
    '6-10': 1,
    '11+': 2
  };

  const predictions = await Prediction.find({
    matchId,
    innings,
    over,
    settled: false
  });

  for (const p of predictions) {
    const distance = Math.abs(rank[p.bucket] - rank[bucket]);

    p.points = distance === 0 ? 10 : distance === 1 ? 3 : 0;
    p.settled = true;

    await p.save();
  }
}

// ==================== CREATE BALL ====================

async function createBall(matchId) {
  // First check whether the match is allowed to continue.
  const currentMatch = await Match.findOne({ matchId });

  if (!currentMatch) return null;

  if (currentMatch.status !== 'LIVE') return null;

  if (
    currentMatch.wickets >= 10 ||
    currentMatch.legalBalls >= 120
  ) {
    currentMatch.status = 'INNINGS BREAK';
    await currentMatch.save();

    broadcast(matchId, {
      type: 'innings:end',
      innings: currentMatch.innings
    });

    return null;
  }

  // Increment sequence only if the match is still active.
  const match = await Match.findOneAndUpdate(
    {
      matchId,
      status: 'LIVE',
      wickets: { $lt: 10 },
      legalBalls: { $lt: 120 }
    },
    { $inc: { seq: 1 } },
    { new: true }
  );

  if (!match) return null;

  const seq = match.seq;
  const legalBalls = match.legalBalls;

  const over = Math.floor(legalBalls / 6);
  const ballNo = (legalBalls % 6) + 1;

  const outcomes = [
    { runs: 0, extras: 0, legal: true, wicket: false, kind: 'dot' },
    { runs: 1, extras: 0, legal: true, wicket: false, kind: 'single' },
    { runs: 2, extras: 0, legal: true, wicket: false, kind: 'two' },
    { runs: 4, extras: 0, legal: true, wicket: false, kind: 'four' },
    { runs: 6, extras: 0, legal: true, wicket: false, kind: 'six' },
    { runs: 0, extras: 1, legal: false, wicket: false, kind: 'wide' },
    { runs: 0, extras: 0, legal: true, wicket: true, kind: 'wicket' }
  ];

  const outcome = outcomes[Math.floor(Math.random() * outcomes.length)];
  const totalRuns = outcome.runs + outcome.extras;

  const doc = {
    matchId,
    seq,
    innings: match.innings,
    over,
    ball: ballNo,
    batter: ['R. Sharma', 'V. Kohli', 'S. Gill', 'S. Iyer'][
      Math.floor(Math.random() * 4)
    ],
    bowler: ['P. Cummins', 'M. Starc', 'J. Hazlewood'][
      Math.floor(Math.random() * 3)
    ],
    runs: outcome.runs,
    extras: outcome.extras,
    totalRuns,
    wicket: outcome.wicket,
    legal: outcome.legal,
    kind: outcome.kind,
    commentary: ''
  };

  const ball = await Ball.create(doc);

  const increments = { runs: totalRuns };

  if (outcome.wicket) increments.wickets = 1;
  if (outcome.legal) increments.legalBalls = 1;

  await Match.updateOne(
    { matchId, status: 'LIVE' },
    { $inc: increments }
  );

  const updatedMatch = await Match.findOne({ matchId });

  // Stop immediately after 10 wickets or 20 overs.
  if (
    updatedMatch &&
    (updatedMatch.wickets >= 10 || updatedMatch.legalBalls >= 120)
  ) {
    updatedMatch.status = 'INNINGS BREAK';
    await updatedMatch.save();

    broadcast(matchId, {
      type: 'innings:end',
      innings: updatedMatch.innings,
      runs: updatedMatch.runs,
      wickets: updatedMatch.wickets
    });
  }

  broadcast(matchId, {
    type: 'ball',
    ...ball.toObject()
  });

  makeCommentary(doc)
    .then(async commentary => {
      await Ball.updateOne(
        { matchId, seq },
        { $set: { commentary } }
      );

      broadcast(matchId, {
        type: 'commentary',
        seq,
        commentary
      });
    })
    .catch(err => {
      console.error('Commentary error:', err.message);
    });

  if (outcome.legal && ballNo === 6) {
    await settleOver(matchId, match.innings, over);

    broadcast(matchId, {
      type: 'leaderboard:update'
    });
  }

  return ball;
}

// ==================== ADMIN SIMULATE ====================

app.post(
  '/api/matches/:id/simulate',
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      const ball = await createBall(req.params.id);

      if (!ball) {
        return res.status(409).json({
          message: 'Match is not live or the innings has ended'
        });
      }

      res.status(201).json({ ball });

    } catch (e) {
      console.error('Simulation error:', e);
      res.status(500).json({ message: 'Simulation failed' });
    }
  }
);

// ==================== WEBSOCKET CONNECTION ====================

const wss = new WebSocketServer({ noServer: true });

server.on('upgrade', (request, socket, head) => {
  const url = new URL(request.url, `http://${request.headers.host}`);

  if (url.pathname !== '/ws') {
    return socket.destroy();
  }

  const origin = request.headers.origin;

  if (origin && !allowedOrigins.includes(origin)) {
    return socket.destroy();
  }

  wss.handleUpgrade(request, socket, head, ws => {
    wss.emit('connection', ws, url);
  });
});

wss.on('connection', async (ws, url) => {
  const matchId = url.searchParams.get('matchId') || 'demo';

  const since = Math.max(
    0,
    Number.parseInt(url.searchParams.get('since') || '0', 10) || 0
  );

  const client = {
    socket: ws,
    replaying: true,
    queue: []
  };

  if (!clients.has(matchId)) {
    clients.set(matchId, new Set());
  }

  clients.get(matchId).add(client);

  try {
    const replay = await Ball.find({
      matchId,
      seq: { $gt: since }
    })
      .sort({ seq: 1 })
      .limit(2000)
      .lean();

    for (const ball of replay) {
      send(ws, { type: 'ball', ...ball });
    }

    client.replaying = false;

    client.queue.sort((a, b) => (a.seq || 0) - (b.seq || 0));

    for (const event of client.queue) {
      send(ws, event);
    }

    client.queue = [];

  } catch (e) {
    console.error('WebSocket replay error:', e);
    ws.close(1011, 'Replay failed');
  }

  ws.on('close', () => clients.get(matchId)?.delete(client));
  ws.on('error', () => clients.get(matchId)?.delete(client));
});

// ==================== ADMIN ACCOUNT ====================

async function provisionAdmin() {
  const email = process.env.ADMIN_EMAIL;
  const password = process.env.ADMIN_PASSWORD;

  if (!email || !password) return;

  const normalized = email.toLowerCase();

  let user = await User.findOne({ email: normalized });

  if (!user) {
    user = await User.create({
      name: 'Krikbuzz Admin',
      email: normalized,
      passwordHash: await bcrypt.hash(password, 12),
      role: 'admin'
    });

  } else if (user.role !== 'admin') {
    user.role = 'admin';
    await user.save();
  }
}

// ==================== SERVER START ====================

let simulator;
let simulatorBusy = false;

async function start() {
  if (!process.env.JWT_SECRET) {
    throw new Error('JWT_SECRET is required');
  }

  await mongoose.connect(
    process.env.MONGODB_URI ||
    'mongodb://127.0.0.1:27017/krikbuzz'
  );

  console.log('MongoDB Connected Successfully');

  await ensureDemo();
  await provisionAdmin();

  const port = process.env.PORT || 5000;

  server.listen(port, () => {
    console.log(`Krikbuzz API + WS listening on ${port}`);
  });

  // Generate one delivery every 2 seconds.
  // Never reset or restart a completed innings.
  simulator = setInterval(async () => {
    if (simulatorBusy) return;

    simulatorBusy = true;

    try {
      const match = await Match.findOne({ matchId: 'demo' });

      if (
        match &&
        match.status === 'LIVE' &&
        match.wickets < 10 &&
        match.legalBalls < 120
      ) {
        await createBall('demo');
      }

    } catch (e) {
      console.error('Simulator error:', e.message);

    } finally {
      simulatorBusy = false;
    }
  }, 2000);
}

start().catch(err => {
  console.error('Server startup error:', err);
  process.exit(1);
});

// ==================== GRACEFUL SHUTDOWN ====================

process.on('SIGTERM', () => {
  clearInterval(simulator);
  server.close();
  mongoose.connection.close();
});
