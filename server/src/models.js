import mongoose from 'mongoose';

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  email: { type: String, required: true, unique: true, lowercase: true, index: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['fan', 'admin'], default: 'fan' }
}, { timestamps: true });

const matchSchema = new mongoose.Schema({
  matchId: { type: String, unique: true, index: true },
  title: String,
  teamA: String,
  teamB: String,
  status: { type: String, default: 'LIVE' },
  innings: { type: Number, default: 1 },
  seq: { type: Number, default: 0 },
  runs: { type: Number, default: 0 },
  wickets: { type: Number, default: 0 },
  legalBalls: { type: Number, default: 0 },
  target: { type: Number, default: null }
}, { timestamps: true });

const ballSchema = new mongoose.Schema({
  matchId: { type: String, index: true, required: true },
  seq: { type: Number, required: true },
  innings: Number,
  over: Number,
  ball: Number,
  batter: String,
  bowler: String,
  runs: Number,
  extras: Number,
  totalRuns: Number,
  wicket: Boolean,
  legal: Boolean,
  kind: String,
  commentary: { type: String, default: '' }
}, { timestamps: true });
ballSchema.index({ matchId: 1, seq: 1 }, { unique: true });

const predictionSchema = new mongoose.Schema({
  matchId: { type: String, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
  innings: Number,
  over: Number,
  bucket: { type: String, enum: ['0-5', '6-10', '11+'] },
  points: { type: Number, default: 0 },
  settled: { type: Boolean, default: false }
}, { timestamps: true });
predictionSchema.index({ matchId: 1, userId: 1, innings: 1, over: 1 }, { unique: true });

const chatSchema = new mongoose.Schema({
  matchId: { type: String, index: true },
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  name: String,
  text: String
}, { timestamps: true });

export const User = mongoose.model('User', userSchema);
export const Match = mongoose.model('Match', matchSchema);
export const Ball = mongoose.model('Ball', ballSchema);
export const Prediction = mongoose.model('Prediction', predictionSchema);
export const Chat = mongoose.model('Chat', chatSchema);
