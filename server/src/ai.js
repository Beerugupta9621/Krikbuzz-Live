const API_URL = 'https://api.groq.com/openai/v1/chat/completions';

export async function askGroq(system, user, fallback) {
  const key = process.env.GROQ_API_KEY;
  if (!key) return fallback;
  try {
    const response = await fetch(API_URL, {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: process.env.GROQ_MODEL || 'llama-3.3-70b-versatile',
        temperature: 0.35,
        max_tokens: 100,
        messages: [{ role: 'system', content: system }, { role: 'user', content: user }]
      }),
      signal: AbortSignal.timeout(5000)
    });
    if (!response.ok) return fallback;
    const data = await response.json();
    return data.choices?.[0]?.message?.content?.trim() || fallback;
  } catch {
    return fallback;
  }
}

export async function makeCommentary(ball) {
  const fallback = ball.wicket
    ? `WICKET! ${ball.batter} is dismissed. ${ball.totalRuns} run(s) from the delivery.`
    : `${ball.batter} adds ${ball.totalRuns} run(s). ${ball.over}.${ball.ball} in the innings.`;
  const safeData = JSON.stringify({
    batter: ball.batter, bowler: ball.bowler, runs: ball.runs,
    extras: ball.extras, totalRuns: ball.totalRuns, wicket: ball.wicket,
    over: ball.over, ball: ball.ball
  });
  return askGroq(
    'Write one short, energetic cricket commentary line using only the supplied delivery data. Do not infer match context, records, player form, or facts not present. No hashtags.',
    safeData, fallback
  );
}

export async function moderateMessage(text) {
  const obviousAbuse = /\b(kill yourself| kys |n[i1]gg[ae]r|f[a@]gg?ot|rape you)\b/i.test(` ${text} `);
  if (obviousAbuse) return false;
  if (!process.env.GROQ_API_KEY) return !/(https?:\/\/|www\.)/i.test(text) || text.length < 160;
  const verdict = await askGroq(
    'You are a strict sports chat safety classifier. Reply only ALLOW or BLOCK. Block targeted slurs, threats, sexual harassment, hate, and personal abuse. Allow ordinary cricket banter.',
    text, 'ALLOW'
  );
  return !/^BLOCK\b/i.test(verdict);
}
