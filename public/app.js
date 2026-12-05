import { sfx, isMuted, setMuted } from './sound.js';

const app = document.getElementById('app');
const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };
const SUIT_NAME = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' };
const LOCAL = !!window.IRISH_POKER_LOCAL;
const REDUCED = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const SEAT_COLORS = ['#ffc93c', '#ff6b6b', '#4dabf7', '#b197fc', '#63e6be', '#ff922b', '#f783ac', '#94d82d'];

let ws = null;
let view = null; // latest game state for this player
let hostId = null;
let roomCode = null;
let blindArmed = false; // first tap on Blind knock asks for a second tap
let animating = false; // while the shuffle/deal plays, incoming states wait
let pendingMsg = null;
let lastRoundSeen = 0;

// ---------- local storage (best effort) ----------
const store = {
  get() { try { return JSON.parse(localStorage.getItem('irishPoker')) || {}; } catch { return {}; } },
  set(v) { try { localStorage.setItem('irishPoker', JSON.stringify({ ...store.get(), ...v })); } catch {} },
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2800);
}

/** Big animated banner across the screen. */
function splash(text, kind = '') {
  if (REDUCED) return toast(text);
  const el = document.createElement('div');
  el.className = `splash ${kind}`;
  el.textContent = text;
  document.body.appendChild(el);
  setTimeout(() => el.remove(), 1700);
}

function confetti() {
  if (REDUCED) return;
  const bits = ['☘', '♠', '♥', '♦', '♣', '★'];
  for (let i = 0; i < 48; i++) {
    const s = document.createElement('span');
    s.className = 'confetti';
    s.textContent = bits[i % bits.length];
    s.style.left = `${Math.random() * 100}vw`;
    s.style.color = SEAT_COLORS[i % SEAT_COLORS.length];
    s.style.animationDelay = `${Math.random() * 0.8}s`;
    s.style.animationDuration = `${2.2 + Math.random() * 1.6}s`;
    s.style.fontSize = `${16 + Math.random() * 22}px`;
    document.body.appendChild(s);
    setTimeout(() => s.remove(), 5000);
  }
}

// ---------- connection ----------
function connect() {
  ws = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
  ws.onopen = () => {
    const s = store.get();
    if (s.code && s.playerId) send({ type: 'rejoin', code: s.code, playerId: s.playerId });
    else render();
  };
  ws.onmessage = (e) => onMessage(JSON.parse(e.data));
  ws.onclose = () => {
    toast('Connection lost - reconnecting...');
    setTimeout(connect, 1500);
  };
}

function send(msg) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  else toast('Not connected yet...');
}
const action = (a) => send({ type: 'action', action: a });

function onMessage(msg) {
  switch (msg.type) {
    case 'joined':
      roomCode = msg.code;
      store.set({ code: msg.code, playerId: msg.playerId });
      if (!LOCAL) history.replaceState(null, '', `?room=${msg.code}`);
      break;
    case 'state':
      if (animating) { pendingMsg = msg; return; }
      applyState(msg);
      break;
    case 'error':
      toast(msg.message);
      break;
    case 'kicked':
      toast(msg.message);
      leaveLocal();
      break;
    case 'rejoinFailed':
      leaveLocal();
      break;
  }
}

function applyState(msg) {
  const prev = view;
  view = msg.state;
  hostId = msg.hostId;
  roomCode = msg.code;
  announce(prev, view);
  const r = view.round;
  const newDeal = r && r.phase === 'blind' && view.roundNumber !== lastRoundSeen;
  if (r) lastRoundSeen = view.roundNumber;
  if (newDeal && !REDUCED) {
    render({ dealing: true });
    dealAnimation();
  } else render();
}

/** Splashes and sounds for what just happened. */
function announce(prev, next) {
  const pr = prev?.round;
  const r = next?.round;
  if (!r || !pr) return;
  const sameRound = prev.roundNumber === next.roundNumber;
  if (sameRound) {
    if (r.knock && !pr.knock) {
      splash(`${nameOf(r.knock.playerId)} ${r.knock.blind ? 'BLIND ' : ''}KNOCKS!`, 'knock');
      sfx.knock();
    }
    if (r.putDown && !pr.putDown) sfx.slide();
    if (!r.putDown && pr.putDown && r.phase !== 'over') sfx.card();
    if (r.hand && !pr.hand && r.phase !== 'over') sfx.fan();
    if (r.phase === 'play' && r.turnPlayerId === next.you && pr.turnPlayerId !== next.you) setTimeout(sfx.yourTurn, 300);
  }
  const justEnded = r.phase === 'over' && !(sameRound && pr.phase === 'over');
  if (justEnded) {
    if (next.phase === 'over') {
      splash('GAME OVER!', 'win');
      confetti();
      if (next.winners?.includes(next.you)) sfx.win(); else sfx.showdown();
    } else if (r.result?.reason === 'quads') {
      splash('FOUR OF A KIND!', 'win');
      sfx.quads();
    } else {
      splash('SHOWDOWN!');
      sfx.showdown();
    }
    if (r.result?.deltas?.[next.you]) setTimeout(sfx.tally, 750);
  }
}

function leaveLocal() {
  store.set({ code: null, playerId: null });
  view = null;
  roomCode = null;
  lastRoundSeen = 0;
  if (!LOCAL) history.replaceState(null, '', location.pathname);
  render();
}

// ---------- shuffle & deal animation ----------
function rectOf(el) { return el.getBoundingClientRect(); }

function flyer(from) {
  const f = document.createElement('div');
  f.className = 'back flyer';
  Object.assign(f.style, { left: `${from.left}px`, top: `${from.top}px`, width: `${from.width}px`, height: `${from.height}px` });
  document.body.appendChild(f);
  return f;
}

async function shuffleAnimation(deckEl) {
  const from = rectOf(deckEl);
  const cards = Array.from({ length: 10 }, () => flyer(from));
  const half = (i) => (i % 2 ? 1 : -1);
  for (let pass = 0; pass < 2; pass++) {
    sfx.riffle(0.5);
    await Promise.all(cards.map((c, i) => c.animate([
      { transform: 'translate(0,0) rotate(0deg)' },
      { transform: `translate(${half(i) * 46}px, ${-i}px) rotate(${half(i) * 14}deg)`, offset: 0.4 },
      { transform: `translate(${half(i) * 46}px, ${-i}px) rotate(${half(i) * 14}deg)`, offset: 0.55 },
      { transform: `translate(0, ${-i * 0.6}px) rotate(0deg)` },
    ], { duration: 620, delay: (i >> 1) * 28, easing: 'ease-in-out', fill: 'forwards' }).finished));
  }
  await Promise.all(cards.map((c, i) => c.animate([
    { transform: `translate(0, ${-i * 0.6}px)` },
    { transform: 'translate(0, -14px) scale(1.06)', offset: 0.5 },
    { transform: 'translate(0,0)' },
  ], { duration: 260, easing: 'ease-out', fill: 'forwards' }).finished));
  cards.forEach((c) => c.remove());
}

async function dealAnimation() {
  animating = true;
  try {
    const deckEl = app.querySelector('[data-deck]');
    const faceEl = app.querySelector('[data-faceup]');
    const status = app.querySelector('.status');
    if (!deckEl) return;
    const dealer = view.players.findIndex((p) => p.isDealer);
    const n = view.players.length;
    const order = [];
    for (let i = 1; i <= n; i++) {
      const p = view.players[(dealer + i) % n];
      if (!p.out) order.push(p.id);
    }
    const seatCards = (id) => [...app.querySelectorAll(`[data-seat="${id}"] .mini-cards .back`)];
    const handCards = [...app.querySelectorAll('.hand .back')];
    const targets = order.map((id) => ({ id, seat: seatCards(id) }));
    targets.forEach((t) => t.seat.forEach((c) => (c.style.visibility = 'hidden')));
    handCards.forEach((c) => (c.style.visibility = 'hidden'));
    if (faceEl) faceEl.style.visibility = 'hidden';

    if (status) status.textContent = 'Shuffling...';
    await shuffleAnimation(deckEl);
    if (status) status.textContent = 'Dealing...';

    const from = rectOf(deckEl);
    const flights = [];
    for (let k = 0; k < 5; k++) {
      for (const t of targets) {
        const target = t.id === view.you && handCards[k] ? handCards[k] : t.seat[k];
        if (!target) continue;
        const to = rectOf(target);
        const f = flyer(from);
        sfx.card();
        const spin = (Math.random() - 0.5) * 30;
        const anim = f.animate([
          { transform: 'translate(0,0) rotate(0deg) scale(1)' },
          { transform: `translate(${to.left - from.left}px, ${to.top - from.top}px) rotate(${spin}deg) scale(${to.width / from.width}, ${to.height / from.height})` },
        ], { duration: 320, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'forwards' });
        flights.push(anim.finished.then(() => {
          f.remove();
          target.style.visibility = '';
          if (t.id === view.you && t.seat[k]) t.seat[k].style.visibility = '';
        }));
        await sleep(95);
      }
    }
    await Promise.all(flights);
    if (faceEl) {
      faceEl.style.visibility = '';
      sfx.flip();
      faceEl.animate([{ transform: 'rotateY(90deg) scale(1.2)' }, { transform: 'rotateY(0) scale(1)' }], { duration: 380, easing: 'ease-out' });
      await sleep(380);
    }
  } finally {
    animating = false;
    if (pendingMsg) { const m = pendingMsg; pendingMsg = null; applyState(m); } else render();
  }
}

// ---------- rendering helpers ----------
function cardHtml(c, { cls = '', clickable = false, attrs = '' } = {}) {
  const red = c.suit === 'H' || c.suit === 'D';
  const rank = c.id[0] === 'T' ? '10' : c.id[0];
  const tag = clickable ? 'button' : 'div';
  return `<${tag} class="card ${red ? 'red' : ''} ${clickable ? 'clickable' : ''} ${cls}" ${clickable ? `data-card="${c.id}"` : ''} ${attrs}
    aria-label="${rank} of ${SUIT_NAME[c.suit]}"><span class="corner">${rank}<br>${SUIT[c.suit]}</span><span class="pip">${SUIT[c.suit]}</span></${tag}>`;
}
const backHtml = (cls = '', attrs = '') => `<div class="back ${cls}" ${attrs}></div>`;

function talliesHtml(n, max) {
  let s = '';
  for (let i = 0; i < Math.floor(n / 5); i++) s += '<span class="five">||||</span>';
  s += '|'.repeat(n % 5);
  const danger = n >= max - 1 && n > 0 ? 'danger' : '';
  return `<div class="tallies ${danger}" title="${n} of ${max} tallies"><span class="marks">${s}</span><span class="count">${n}/${max}</span></div>`;
}

function avatar(p, i) {
  const initial = esc((p.name || '?').trim()[0]?.toUpperCase() || '?');
  return `<span class="avatar" style="--c:${SEAT_COLORS[i % SEAT_COLORS.length]}">${initial}</span>`;
}

const nameOf = (id) => view.players.find((p) => p.id === id)?.name ?? '?';
const me = () => view.players.find((p) => p.id === view.you);
const title = () => `<h1 class="logo"><span class="clover">☘</span> Irish <span>Poker</span></h1>`;

// ---------- screens ----------
function render(opts = {}) {
  if (!view) return renderHome();
  if (view.phase === 'lobby') return renderLobby();
  return renderTable(opts);
}

function heroFan() {
  const fan = ['AS', 'KH', 'QC', 'JD', 'TS'].map((id, i) => {
    const c = { id, suit: id[1] };
    return `<div class="fan-card" style="--i:${i - 2}">${cardHtml(c)}</div>`;
  }).join('');
  return `<div class="hero-fan" aria-hidden="true">${fan}</div>`;
}

function renderHome() {
  const s = store.get();
  const code = new URLSearchParams(location.search).get('room') || '';
  app.innerHTML = `
    <section class="hero">
      <div class="sparkles" aria-hidden="true">${'<i>☘</i>'.repeat(8)}</div>
      ${heroFan()}
      ${title()}
      <p class="tagline">Swap a card. Knock when you're sure.<br><b>Don't get caught with the worst hand.</b></p>
    </section>
    <section class="menu">
      <label class="field-label" for="name">What do we call you?</label>
      <input type="text" id="name" class="big-input" maxlength="20" placeholder="Your name" value="${esc(s.name || '')}" autocomplete="nickname">
      <button class="btn mega" data-do="create">${LOCAL ? 'Deal me in' : 'Start a table'}</button>
      ${LOCAL ? '<p class="note">Practice against computer players. Playing with friends needs the online version.</p>' : `
      <div class="divider"><span>or join your mates</span></div>
      <div class="join-row">
        <input type="text" id="code" class="big-input code-input" maxlength="4" placeholder="CODE" value="${esc(code)}" autocomplete="off">
        <button class="btn green" data-do="join">Join</button>
      </div>`}
    </section>
    ${rulesHtml()}`;
}

function rulesHtml() {
  return `<details class="rules"><summary>How to play</summary><ol>
    <li><b>5 cards each.</b> The rest of the deck goes face down and one card is flipped up.</li>
    <li><b>On your turn</b>, starting left of the dealer: put one card down, then pick up the top of the deck <i>or</i> the card the player before you put down.</li>
    <li><b>Knock</b> instead when you think you've got the best hand. Everyone else gets one last swap, then hands are shown.</li>
    <li><b>Blind knock</b> before you look at your cards. Win and everyone else takes 2 tallies. Lose and you take 2.</li>
    <li><b>Worst hand</b> takes 1 tally. If the <b>knocker</b> doesn't win <i>and</i> has the worst hand, they take 2 instead. A knocker who beats anyone gets nothing.</li>
    <li><b>Four of a kind</b> wins the round on the spot and everyone else takes a tally. A <b>royal flush</b> wins the whole game.</li>
    <li>Deck runs out? Everyone shows. Hit the tally limit and you're out. Last one standing wins.</li>
  </ol></details>`;
}

function renderLobby() {
  const isHost = hostId === view.you;
  const link = `${location.origin}${location.pathname}?room=${roomCode}`;
  const n = view.players.length;
  const seats = view.players.map((p, i) => {
    const angle = (i / Math.max(n, 2)) * 2 * Math.PI - Math.PI / 2;
    return `<div class="lobby-seat" style="--x:${(50 + 44 * Math.cos(angle)).toFixed(1)}%;--y:${(50 + 40 * Math.sin(angle)).toFixed(1)}%">
      ${avatar(p, i)}
      <span class="seat-name">${esc(p.name)}${p.id === view.you ? ' (you)' : ''}</span>
      ${p.id === hostId ? '<span class="tag host">Host</span>' : p.isBot ? '<span class="tag">CPU</span>' : ''}
      ${isHost && p.id !== hostId ? `<button class="x" data-do="remove" data-id="${p.id}" aria-label="Remove ${esc(p.name)}">×</button>` : ''}
    </div>`;
  }).join('');
  const max = view.settings.maxTallies;
  app.innerHTML = `
    <header class="lobby-head">${title()}
      ${LOCAL ? '' : `<button class="code-chip" data-do="copy" data-link="${esc(link)}" title="Copy invite link">
        <span class="muted">Table code</span><b>${esc(roomCode)}</b><span class="copy">Tap to copy invite</span></button>`}
    </header>
    <div class="lobby-table">
      <div class="felt-oval"><div class="oval-center"><b>${n}</b><span>player${n === 1 ? '' : 's'} at the table</span></div></div>
      ${seats}
    </div>
    ${isHost ? `<button class="btn ghost wide" data-do="addBot" ${n >= 8 ? 'disabled' : ''}>+ Add a computer player</button>` : ''}
    <section class="settings">
      <div class="setting">
        <div><b>Tallies until you're out</b><span class="muted">Lower = faster, meaner game</span></div>
        <div class="stepper">
          <button class="step" data-do="tally" data-d="-1" ${isHost && max > 1 ? '' : 'disabled'} aria-label="Fewer">−</button>
          <span class="step-val">${max}</span>
          <button class="step" data-do="tally" data-d="1" ${isHost && max < 50 ? '' : 'disabled'} aria-label="More">+</button>
        </div>
      </div>
      <label class="setting switch-row">
        <div><b>Tie means the knock fails</b><span class="muted">Knocker must have the best hand outright</span></div>
        <input type="checkbox" id="knockTieLoses" class="switch" ${view.settings.knockTieLoses ? 'checked' : ''} ${isHost ? '' : 'disabled'}>
      </label>
    </section>
    ${isHost
      ? `<button class="btn mega" data-do="start" ${n < 2 ? 'disabled' : ''}>${n < 2 ? 'Need 2+ players' : 'Shuffle up & deal'}</button>`
      : '<p class="waiting">Waiting for the host to deal<span class="dots"></span></p>'}
    <button class="btn link" data-do="leave">Leave table</button>
    ${rulesHtml()}`;
}

function statusText() {
  const r = view.round;
  const you = me();
  if (view.phase === 'over' || r.phase === 'over') return { text: '' };
  if (you.out) return { text: "You're out - watching the rest of the game." };
  if (r.phase === 'blind') {
    if (!r.hand) return { text: 'Pick up your cards - or blind knock without looking!', mine: true };
    const waiting = view.players.filter((p) => !p.out && !p.pickedUp).map((p) => p.name);
    return { text: `Waiting for ${waiting.join(', ')} to pick up...` };
  }
  const knock = r.knock ? `Last swaps! ` : '';
  if (r.turnPlayerId === view.you) {
    if (r.putDown) return { text: `${knock}Now pick up: the face-up card or the deck.`, mine: true };
    return { text: `${knock}Your turn! Tap a card to put it down${r.knock ? '' : ' - or knock'}.`, mine: true };
  }
  return { text: `${knock}${nameOf(r.turnPlayerId)} is thinking...` };
}

function renderTable({ dealing = false } = {}) {
  const r = view.round;
  const you = me();
  const isHost = hostId === view.you;
  const myTurn = r.phase === 'play' && r.turnPlayerId === view.you;
  const canPutDown = myTurn && !r.putDown && !dealing;
  const canPickUp = myTurn && !!r.putDown && !dealing;
  const st = dealing ? { text: 'Shuffling...' } : statusText();
  const over = r.phase === 'over';

  const seats = view.players.map((p, i) => {
    const showFaces = over && p.hand;
    const cards = showFaces
      ? p.hand.map((c) => cardHtml(c, { cls: 'mini-face' })).join('')
      : Array.from({ length: p.cardCount }, () => backHtml('mini')).join('');
    const winner = over && r.result?.winnerIds?.includes(p.id);
    const delta = over ? r.result?.deltas?.[p.id] : 0;
    return `<div class="seat ${p.isTurn ? 'turn' : ''} ${p.out && !showFaces ? 'out' : ''} ${p.id === view.you ? 'me' : ''} ${winner ? 'winner' : ''}" data-seat="${p.id}">
      <div class="head">
        ${avatar(p, i)}
        <span class="name">${esc(p.name)}${p.id === view.you ? ' (you)' : ''}</span>
        ${p.isDealer ? '<span class="tag dealer">D</span>' : ''}
        ${!p.connected ? '<span class="tag">away</span>' : ''}
      </div>
      ${r.knock?.playerId === p.id ? `<span class="tag knock">${r.knock.blind ? 'Blind ' : ''}Knock</span>` : ''}
      ${p.out ? '<span class="tag out-tag">Out</span>' : ''}
      ${delta ? `<span class="tag delta">+${delta}</span>` : ''}
      ${talliesHtml(p.tallies, view.settings.maxTallies)}
      ${p.out && !showFaces ? '' : `<div class="mini-cards">${cards}</div>`}
      ${over && p.handName ? `<div class="hand-name">${esc(p.handName)}</div>` : ''}
    </div>`;
  }).join('');

  const deck = r.deckCount
    ? `<div class="deck-stack ${canPickUp ? 'glow' : ''}">${backHtml(canPickUp ? 'clickable' : '', `data-deck ${canPickUp ? 'data-do="drawDeck" role="button" tabindex="0" aria-label="Pick up from the deck"' : ''}`)}</div>`
    : '<div class="empty-slot"></div>';
  const face = r.faceUp
    ? cardHtml(r.faceUp, { clickable: canPickUp, cls: `faceup ${canPickUp ? 'glow' : ''}`, attrs: `data-faceup ${canPickUp ? 'data-do="drawFaceUp"' : ''}` })
    : '<div class="empty-slot" data-faceup></div>';
  const putter = r.turnPlayerId === view.you ? 'You' : nameOf(r.turnPlayerId);
  const putDown = r.putDown
    ? `<div class="pile put"><div class="put-card">${cardHtml(r.putDown)}</div><div class="label">${esc(putter)} put down</div></div>`
    : '';

  let handHtml = '';
  if (!you.out) {
    handHtml = r.hand
      ? r.hand.map((c) => cardHtml(c, { clickable: canPutDown })).join('')
      : Array.from({ length: you.cardCount }, () => backHtml()).join('');
  }

  const buttons = [];
  if (!dealing && !you.out && r.phase === 'blind' && !r.hand) {
    buttons.push('<button class="btn mega" data-do="pickUp">Pick up cards</button>');
    buttons.push(`<button class="btn red ${blindArmed ? 'armed' : ''}" data-do="blindKnock">${blindArmed ? 'Sure? Tap again to blind knock' : 'Blind knock'}</button>`);
  }
  if (canPutDown && !r.knock) buttons.push('<button class="btn red knock-btn" data-do="knock">✊ Knock</button>');

  let resultHtml = '';
  if (over) {
    const res = r.result || {};
    if (view.phase === 'over') {
      const w = (view.winners || []).map((id) => esc(nameOf(id))).join(' & ');
      const youWon = view.winners?.includes(view.you);
      resultHtml = `<div class="result final">
        <div class="trophy">🏆</div>
        <div class="winner">${youWon ? 'You win!' : `${w} win${view.winners.length === 1 ? 's' : ''}!`}</div>
        ${res.message ? `<div class="result-msg">${esc(res.message)}</div>` : ''}
        <div class="row-center">
          ${isHost ? '<button class="btn mega" data-do="playAgain">Play again</button>' : '<span class="muted">Waiting for the host...</span>'}
          <button class="btn link" data-do="leave">Leave</button>
        </div></div>`;
    } else {
      resultHtml = `<div class="result">
        <div class="result-msg">${esc(res.message || 'Round over')}</div>
        <button class="btn mega" data-do="nextRound">Next round</button></div>`;
    }
  }

  app.innerHTML = `
    <div class="topbar">
      <span class="mini-logo">☘ Irish Poker</span>
      <span class="chips"><span class="chip">${LOCAL ? 'Practice' : `Table ${esc(roomCode)}`}</span><span class="chip">Round ${view.roundNumber}</span><span class="chip">Out at ${view.settings.maxTallies}</span></span>
    </div>
    <div class="seats">${seats}</div>
    ${resultHtml}
    ${over ? '' : `<div class="table-felt">
      <div class="center">
        <div class="pile">${deck}<div class="label">Deck · ${r.deckCount}</div></div>
        <div class="pile">${face}<div class="label">Face-up card</div></div>
        ${putDown}
      </div>
    </div>`}
    <div class="status ${st.mine ? 'your-turn' : ''}">${esc(st.text)}</div>
    ${!over && !you.out ? `<div class="hand ${canPutDown ? 'active' : ''}">${handHtml}</div>
      ${r.handName && !r.putDown && !dealing ? `<div class="hand-label">${esc(r.handName)}</div>` : ''}` : ''}
    <div class="actions">${buttons.join('')}</div>
    ${rulesHtml()}`;
}

// ---------- events ----------
app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-do], [data-card]');
  if (!el || el.disabled || animating) return;
  const what = el.dataset.do;
  if (el.classList.contains('btn') || el.classList.contains('step')) sfx.click();
  if (what !== 'blindKnock' && blindArmed) blindArmed = false;
  const nameInput = document.getElementById('name');
  const name = nameInput?.value.trim();

  if (!what && el.dataset.card) return action({ type: 'discard', cardId: el.dataset.card });

  switch (what) {
    case 'create':
    case 'join': {
      if (!name) { toast('Enter your name first.'); nameInput.focus(); return; }
      store.set({ name });
      if (what === 'create') return send({ type: 'create', name });
      const code = document.getElementById('code').value.trim().toUpperCase();
      if (code.length !== 4) { toast('Enter the 4-letter table code.'); return; }
      return send({ type: 'join', code, name });
    }
    case 'copy':
      navigator.clipboard?.writeText(el.dataset.link).then(() => toast('Invite link copied!'), () => toast(el.dataset.link));
      return;
    case 'addBot': return send({ type: 'addBot' });
    case 'remove': return send({ type: 'removePlayer', playerId: el.dataset.id });
    case 'tally': return send({ type: 'settings', settings: { maxTallies: view.settings.maxTallies + Number(el.dataset.d) } });
    case 'start': return send({ type: 'start' });
    case 'playAgain': return send({ type: 'playAgain' });
    case 'leave': send({ type: 'leave' }); return leaveLocal();
    case 'pickUp': return action({ type: 'pickUp' });
    case 'blindKnock':
      if (!blindArmed) { blindArmed = true; render(); return; }
      blindArmed = false;
      return action({ type: 'blindKnock' });
    case 'knock': return action({ type: 'knock' });
    case 'drawDeck': return action({ type: 'draw', source: 'deck' });
    case 'drawFaceUp': return action({ type: 'draw', source: 'faceUp' });
    case 'nextRound': return action({ type: 'nextRound' });
  }
});

app.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.back[data-do]')) { e.preventDefault(); e.target.click(); }
  if (e.key === 'Enter' && e.target.id === 'code') app.querySelector('[data-do="join"]')?.click();
  if (e.key === 'Enter' && e.target.id === 'name') app.querySelector('[data-do="create"]')?.click();
});

app.addEventListener('change', (e) => {
  if (e.target.id === 'knockTieLoses') send({ type: 'settings', settings: { knockTieLoses: e.target.checked } });
});

const muteBtn = document.createElement('button');
muteBtn.className = 'mute';
const paintMute = () => {
  muteBtn.textContent = isMuted() ? '🔇' : '🔊';
  muteBtn.setAttribute('aria-label', isMuted() ? 'Turn sound on' : 'Turn sound off');
};
muteBtn.addEventListener('click', () => { setMuted(!isMuted()); paintMute(); sfx.click(); });
paintMute();
document.body.appendChild(muteBtn);

connect();
