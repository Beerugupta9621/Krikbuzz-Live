import React from "react";
import { useEffect, useMemo, useRef, useState } from 'react';
import { Activity, ArrowUpRight, Bot, ChevronRight, CircleHelp, Crown, Flame, Gauge, LogIn, MessageCircle, Radio, Send, ShieldCheck, Sparkles, Trophy, UserPlus, Wifi, WifiOff, Zap } from 'lucide-react';

const API = import.meta.env.VITE_API_URL || 'http://localhost:5000';
const WS = import.meta.env.VITE_WS_URL || 'ws://localhost:5000';
const getToken = () => localStorage.getItem('krikbuzz_token') || '';
const getUser = () => { try { return JSON.parse(localStorage.getItem('krikbuzz_user') || 'null'); } catch { return null; } };
async function request(path, options={}) {
  const response = await fetch(`${API}${path}`, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(getToken() ? { Authorization: `Bearer ${getToken()}` } : {}), ...(options.headers || {}) }
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.message || 'Request failed');
  return data;
}
const fmtOvers = balls => `${Math.floor(balls / 6)}.${balls % 6}`;
const initials = name => (name || 'Fan').split(' ').map(x => x[0]).slice(0,2).join('').toUpperCase();

function AuthModal({ onClose, onAuth }) {
  const [mode,setMode]=useState('login'), [name,setName]=useState(''), [email,setEmail]=useState(''), [password,setPassword]=useState(''), [error,setError]=useState(''), [busy,setBusy]=useState(false);
  async function submit(e) {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const data=await request(`/api/auth/${mode==='login'?'login':'signup'}`,{method:'POST',body:JSON.stringify(mode==='login'?{email,password}:{name,email,password})});
      onAuth(data); onClose();
    } catch(err) { setError(err.message); } finally { setBusy(false); }
  }
  return <div className="modal-backdrop" onMouseDown={e=>e.target===e.currentTarget&&onClose()}><form className="auth-modal" onSubmit={submit}>
    <button type="button" className="modal-close" onClick={onClose}>×</button><div className="brand-mark">K<span>.</span></div>
    <p className="eyebrow">WELCOME TO THE FAN ZONE</p><h2>{mode==='login'?'Get back in the game':'Join the crowd'}</h2><p className="muted">Your match-day experience starts here.</p>
    {mode==='signup'&&<label>Your name<input value={name} onChange={e=>setName(e.target.value)} placeholder="e.g. Rahul Sharma" required /></label>}
    <label>Email address<input type="email" value={email} onChange={e=>setEmail(e.target.value)} placeholder="you@example.com" required /></label>
    <label>Password<input type="password" minLength="8" value={password} onChange={e=>setPassword(e.target.value)} placeholder="At least 8 characters" required /></label>
    {error&&<p className="error">{error}</p>}<button className="primary-btn full" disabled={busy}>{busy?'Please wait…':mode==='login'?'Sign in':'Create account'}</button>
    <p className="switch-auth">{mode==='login'?"New to Krikbuzz?":"Already a member?"} <button type="button" onClick={()=>{setMode(mode==='login'?'signup':'login');setError('')}}>{mode==='login'?'Create account':'Sign in'}</button></p>
  </form></div>;
}

function App() {
  const [user,setUser]=useState(getUser), [showAuth,setShowAuth]=useState(false);
  const [match,setMatch]=useState(null), [balls,setBalls]=useState([]), [connection,setConnection]=useState(false);
  const [chat,setChat]=useState([]), [leaderboard,setLeaderboard]=useState([]), [tab,setTab]=useState('commentary');
  const [chatText,setChatText]=useState(''), [question,setQuestion]=useState(''), [answer,setAnswer]=useState(''), [askBusy,setAskBusy]=useState(false);
  const [prediction,setPrediction]=useState('6-10'), [notice,setNotice]=useState(''), [loading,setLoading]=useState(true);
  const wsRef=useRef(null), lastSeq=useRef(0), chatEnd=useRef(null);

  const runs=match?.runs ?? 0, wickets=match?.wickets ?? 0, legalBalls=match?.legalBalls ?? 0;
  const runRate=legalBalls ? (runs/(legalBalls/6)).toFixed(2) : '0.00';
  const currentOver=Math.floor(legalBalls/6);
  const recent=balls.slice(-6).reverse();

  useEffect(()=>{ let alive=true; (async()=>{
    try {
      const data=await request('/api/matches'); if(!alive)return;
      const demo=data.matches.find(m=>m.matchId==='demo') || data.matches[0]; setMatch(demo);
      const [feed,chats,board]=await Promise.all([
        request(`/api/matches/${demo.matchId}/balls?since=0`),
        request(`/api/matches/${demo.matchId}/chat`),
        request(`/api/matches/${demo.matchId}/leaderboard`)
      ]);
      if(!alive)return;
      setBalls(feed.balls); lastSeq.current=feed.balls.at(-1)?.seq || 0; setChat(chats.messages); setLeaderboard(board.leaderboard);
    } catch(e){setNotice(e.message)} finally {if(alive)setLoading(false)}
  })(); return ()=>{alive=false}; },[]);

  useEffect(()=>{
    if(!match?.matchId)return;
    let stopped=false, socket;
    const connect=()=>{
      socket=new WebSocket(`${WS}/ws?matchId=${match.matchId}&since=${lastSeq.current}`);
      wsRef.current=socket;
      socket.onopen=()=>setConnection(true);
      socket.onclose=()=>{setConnection(false);if(!stopped)setTimeout(connect,1800)};
      socket.onerror=()=>setConnection(false);
      socket.onmessage=event=>{
        const msg=JSON.parse(event.data);
        if(msg.type==='ball'){
          if(msg.seq<=lastSeq.current)return;
          lastSeq.current=msg.seq;
          setBalls(prev=>[...prev,msg].slice(-120));
          setMatch(prev=>prev?({...prev,seq:msg.seq,runs:prev.runs+(msg.totalRuns||0),wickets:prev.wickets+(msg.wicket?1:0),legalBalls:prev.legalBalls+(msg.legal?1:0),innings:msg.innings,status:'LIVE'}):prev);
        } else if(msg.type==='commentary'){
          setBalls(prev=>prev.map(b=>b.seq===msg.seq?{...b,commentary:msg.commentary}:b));
        } else if(msg.type==='chat'){
          setChat(prev=>[...prev,msg.message].slice(-60));
        } else if(msg.type==='match:reset'){
          setBalls([]);setMatch(prev=>prev?({...prev,runs:0,wickets:0,legalBalls:0,innings:msg.innings}):prev);
        } else if(msg.type==='leaderboard:update'){
          request(`/api/matches/${match.matchId}/leaderboard`).then(d=>setLeaderboard(d.leaderboard)).catch(()=>{});
        }
      };
    };
    connect(); return ()=>{stopped=true;socket?.close()};
  },[match?.matchId]);

  useEffect(()=>{chatEnd.current?.scrollIntoView({behavior:'smooth'})},[chat]);
  const auth=(data)=>{localStorage.setItem('krikbuzz_token',data.token);localStorage.setItem('krikbuzz_user',JSON.stringify(data.user));setUser(data.user);setNotice('You are signed in. Welcome to the fan zone!')};
  const logout=()=>{localStorage.removeItem('krikbuzz_token');localStorage.removeItem('krikbuzz_user');setUser(null);setNotice('Signed out successfully.')};

  async function sendChat(e){
    e.preventDefault();if(!chatText.trim())return;
    try{const d=await request(`/api/matches/${match.matchId}/chat`,{method:'POST',body:JSON.stringify({text:chatText})});setChat(prev=>prev.some(m=>m.id===d.message.id)?prev:[...prev,d.message]);setChatText('')}
    catch(err){setNotice(err.message)}
  }
  async function submitPrediction(){
    try{await request(`/api/matches/${match.matchId}/predictions`,{method:'POST',body:JSON.stringify({innings:match.innings||1,over:currentOver,bucket:prediction})});setNotice(`Prediction locked: ${prediction} runs for over ${currentOver+1}.`)}
    catch(err){setNotice(err.message)}
  }
  async function askMatch(e){
    e.preventDefault();if(!question.trim())return;setAskBusy(true);setAnswer('');
    try{const d=await request(`/api/matches/${match.matchId}/ask`,{method:'POST',body:JSON.stringify({question})});setAnswer(d.answer)}
    catch(err){setAnswer(err.message)}finally{setAskBusy(false)}
  }
  const displayBalls=useMemo(()=>balls.slice(-18).reverse(),[balls]);

  if(loading)return <div className="loading-screen"><div className="brand-mark">K<span>.</span></div><p>Bringing the stadium to you…</p><div className="loader"/></div>;

  return <div className="app-shell">
    <header className="topbar"><div className="brand"><div className="brand-mark">K<span>.</span></div><div><b>KRIKBUZZ<span> LIVE</span></b><small>THE GAME, CLOSER.</small></div></div>
      <nav><a className="active" href="#match">Match centre</a><a href="#predictions">Predictions</a><a href="#fan-zone">Fan zone</a></nav>
      <div className="top-actions"><div className={`live-status ${connection?'online':''}`}><i/>{connection?'LIVE':'CONNECTING'}</div>
      {user?<button className="user-pill" onClick={logout}><span>{initials(user.name)}</span>{user.name.split(' ')[0]} <small>↗</small></button>:<button className="signin-btn" onClick={()=>setShowAuth(true)}><LogIn size={15}/> Sign in</button>}</div>
    </header>

    <main className="main-wrap">
      <div className="breadcrumb"><span>HOME</span><ChevronRight size={13}/><span>CRICKET</span><ChevronRight size={13}/><b>LIVE MATCH CENTRE</b></div>
      <section className="hero" id="match">
        <div className="hero-glow"/><div className="hero-top"><span className="live-tag"><i/> LIVE MATCH</span><span className="series-label">DEMO SERIES <span>•</span> 1ST INNINGS</span><span className="match-id">MATCH ID: KB-001</span></div>
        <div className="match-title"><div><p className="eyebrow">THE ACTION IS HAPPENING NOW</p><h1>India <em>vs</em> Australia</h1><p className="match-subtitle">Krikbuzz International Stadium · Demo match</p></div><div className="hero-stamp"><Radio size={17}/><span>BALL BY BALL<br/><b>REAL TIME</b></span></div></div>
        <div className="score-layout">
          <div className="team-score"><div className="team-identity"><div className="flag india">IND</div><div><b>INDIA</b><small>THE MEN IN BLUE</small></div></div><div className="score-number">{runs}<span>/{wickets}</span></div><div className="score-meta">OVERS <b>{fmtOvers(legalBalls)}</b><span>•</span> CRR <b>{runRate}</b></div></div>
          <div className="versus"><span>VS</span><div/></div>
          <div className="team-score away"><div className="team-identity"><div className="flag aus">AUS</div><div><b>AUSTRALIA</b><small>THE BAGGY GREENS</small></div></div><div className="score-number pending">—<span>/—</span></div><div className="score-meta">YET TO BAT</div></div>
        </div>
        <div className="hero-bottom"><div><span className="pulse-dot"/> {match?.status==='LIVE'?'India batting · Live simulation':match?.status}</div><div>Updated automatically <span>·</span> Ball #{match?.seq||0}</div></div>
      </section>

      <section className="stat-grid">
        <div className="stat-card"><div className="stat-icon green"><Activity size={17}/></div><span>RUN RATE</span><b>{runRate}</b><small>Runs per over</small></div>
        <div className="stat-card"><div className="stat-icon orange"><Zap size={17}/></div><span>LAST 6 BALLS</span><b className="ball-mini">{recent.length?recent.map(b=>b.wicket?'W':b.kind==='wide'?'Wd':b.totalRuns).join(' · '):'—'}</b><small>Most recent deliveries</small></div>
        <div className="stat-card"><div className="stat-icon blue"><Gauge size={17}/></div><span>LEGAL BALLS</span><b>{legalBalls}</b><small>{fmtOvers(legalBalls)} overs completed</small></div>
        <div className="stat-card"><div className="stat-icon purple"><Wifi size={17}/></div><span>LIVE CONNECTION</span><b className="connected-text">{connection?'Connected':'Reconnecting'}</b><small>Automatic replay enabled</small></div>
      </section>

      <div className="content-grid">
        <section className="panel feed-panel">
          <div className="panel-heading"><div><p className="eyebrow">FOLLOW EVERY DELIVERY</p><h2>Match feed</h2></div><span className="feed-live"><i/> LIVE</span></div>
          <div className="tabs"><button className={tab==='commentary'?'selected':''} onClick={()=>setTab('commentary')}>Commentary</button><button className={tab==='scorecard'?'selected':''} onClick={()=>setTab('scorecard')}>Ball timeline</button></div>
          {tab==='commentary'?<div className="commentary-list">{displayBalls.length?displayBalls.map(b=><article className="delivery" key={b.seq}><div className={`delivery-number ${b.wicket?'wicket':''}`}>{b.wicket?'W':b.totalRuns}</div><div className="delivery-copy"><div><b>{b.over}.{b.ball} OVER</b><span>{b.bowler} to {b.batter}</span></div><p>{b.commentary|| (b.wicket?'Wicket! A breakthrough for the bowling side.':`${b.totalRuns} run(s) from the delivery. AI commentary arriving…`)}</p></div><small className="seq">#{b.seq}</small></article>):<div className="empty-state">Waiting for the first delivery…</div>}</div>
          :<div className="timeline"><p className="muted">Latest deliveries · newest first</p><div className="timeline-balls">{displayBalls.map(b=><div className={`timeline-ball ${b.wicket?'wicket':''} ${b.totalRuns===4?'four':''} ${b.totalRuns===6?'six':''}`} key={b.seq} title={`Ball ${b.seq}`}>{b.wicket?'W':b.totalRuns}</div>)}</div></div>}
          <div className="panel-foot"><span><span className="pulse-dot"/> Auto-updating feed</span><span>Sequence protected · #{lastSeq.current}</span></div>
        </section>

        <div className="side-stack">
          <section className="panel prediction-panel" id="predictions"><div className="panel-heading"><div><p className="eyebrow">PLAY ALONG</p><h2><Sparkles size={18}/> Over prediction</h2></div><span className="round-icon"><Zap size={16}/></span></div>
            <p className="muted small">Predict India's total runs in the next over. Lock your call before the first ball.</p>
            <div className="prediction-over">OVER <b>{currentOver+1}</b><span>· INNINGS {match?.innings||1}</span></div>
            <div className="bucket-options">{['0-5','6-10','11+'].map(x=><button key={x} className={prediction===x?'chosen':''} onClick={()=>setPrediction(x)}><b>{x}</b><small>{x==='0-5'?'Quiet over':x==='6-10'?'Steady runs':'Big over'}</small></button>)}</div>
            <button className="primary-btn full" onClick={()=>user?submitPrediction():setShowAuth(true)}>Lock my prediction <ArrowUpRight size={16}/></button>
            <p className="points-note"><ShieldCheck size={13}/> 10 points exact · 3 points adjacent bucket</p>
          </section>
          <section className="panel leaderboard-panel"><div className="panel-heading"><div><p className="eyebrow">FAN POWER</p><h2><Trophy size={18}/> Leaderboard</h2></div><span className="round-icon gold"><Crown size={16}/></span></div>
            {leaderboard.length?<div className="leader-list">{leaderboard.slice(0,5).map((p,i)=><div className="leader-row" key={p._id}><span className={`rank rank-${i+1}`}>{i+1}</span><span className="leader-avatar">{initials(p.name)}</span><b>{p.name||'Fan'}</b><strong>{p.points} <small>PTS</small></strong></div>)}</div>:<div className="empty-inline">No predictions scored yet. Be the first!</div>}
          </section>
        </div>
      </div>

      <div className="lower-grid" id="fan-zone">
        <section className="panel chat-panel"><div className="panel-heading"><div><p className="eyebrow">THE STANDS ARE YOURS</p><h2><MessageCircle size={18}/> Fan zone</h2></div><span className="member-count"><i/> OPEN CHAT</span></div>
          <div className="chat-messages">{chat.length?chat.map(m=><div className="chat-message" key={m.id}><div className="chat-avatar">{initials(m.name)}</div><div><b>{m.name}</b><p>{m.text}</p></div></div>):<div className="empty-state">The stands are quiet. Start the conversation!</div>}<div ref={chatEnd}/></div>
          <form className="chat-form" onSubmit={sendChat}><input value={chatText} onChange={e=>setChatText(e.target.value)} placeholder={user?'Share your match reaction…':'Sign in to join the chat'} maxLength={280} disabled={!user}/><button disabled={!user||!chatText.trim()} aria-label="Send message"><Send size={17}/></button></form><p className="chat-hint"><ShieldCheck size={12}/> Keep it respectful. 5 messages per 10 seconds.</p>
        </section>
        <section className="panel ask-panel"><div className="ask-orb"><Bot size={25}/><span/></div><p className="eyebrow">YOUR AI MATCH COMPANION</p><h2>Ask the match.</h2><p className="muted">Curious about the numbers? Ask a question. Answers are grounded in the live match database.</p>
          <form onSubmit={askMatch} className="ask-form"><input value={question} onChange={e=>setQuestion(e.target.value)} placeholder="Who is the top scorer?" maxLength={300}/><button disabled={askBusy||!question.trim()} aria-label="Ask question"><Send size={16}/></button></form>
          <div className="suggestions"><button onClick={()=>setQuestion('Who is the top scorer?')}>Top scorer <ArrowUpRight size={12}/></button><button onClick={()=>setQuestion('What is the current score?')}>Current score <ArrowUpRight size={12}/></button><button onClick={()=>setQuestion('What was the last ball?')}>Last ball <ArrowUpRight size={12}/></button></div>
          {askBusy&&<p className="answer-box">Checking match data…</p>}{answer&&<div className="answer-box"><span><Sparkles size={13}/> MATCH DATA ANSWER</span>{answer}</div>}
          <p className="grounded-note"><ShieldCheck size={12}/> No made-up stats. Unknown questions are declined.</p>
        </section>
      </div>
      <footer><div className="brand mini"><div className="brand-mark">K<span>.</span></div><b>KRIKBUZZ<span> LIVE</span></b></div><span>Built for fans who live every ball.</span><span>DEMO MATCH · SEQ {lastSeq.current}</span></footer>
    </main>
    {notice&&<div className="toast" role="status">{notice}<button onClick={()=>setNotice('')}>×</button></div>}
    {showAuth&&<AuthModal onClose={()=>setShowAuth(false)} onAuth={auth}/>}
  </div>;
}
export default App;
