// Run against a started API: node scripts/smoke-test.js
const base = process.env.API_URL || 'http://localhost:5000';
const unique = `fan-${Date.now()}@example.com`;
async function call(path, options={}) {
  const response = await fetch(`${base}${path}`, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`${options.method || 'GET'} ${path}: ${response.status} ${JSON.stringify(data)}`);
  return data;
}
const json = body => ({ method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
const health = await call('/api/health');
if (health.status !== 'ok') throw new Error('Health contract failed');
const created = await call('/api/auth/signup', json({ name: 'Contract Fan', email: unique, password: 'StrongPass123!' }));
if (!created.token || created.user.role !== 'fan') throw new Error('Signup contract failed');
const login = await call('/api/auth/login', json({ email: unique, password: 'StrongPass123!' }));
if (!login.token) throw new Error('Login contract failed');
const matches = await call('/api/matches');
if (!matches.matches?.some(m => m.matchId === 'demo')) throw new Error('Demo match missing');
const balls = await call('/api/matches/demo/balls?since=0');
if (!Array.isArray(balls.balls)) throw new Error('Balls contract failed');
const headers = { 'Content-Type': 'application/json', Authorization: `Bearer ${created.token}` };
const denied = await fetch(`${base}/api/matches/demo/simulate`, { method: 'POST', headers, body: '{}' });
if (denied.status !== 403) throw new Error(`Fan simulate should be forbidden; got ${denied.status}`);
console.log('Krikbuzz smoke tests passed: health, signup, login, matches, balls, fan/admin boundary.');
