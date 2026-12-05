const app = document.getElementById('app');
const SUIT = { S: '♠', H: '♥', D: '♦', C: '♣' };

let ws = null;
let view = null; // latest game state for this player
let hostId = null;
let roomCode = null;
let blindArmed = false; // first tap on Blind knock asks for a second tap
const LOCAL = !!window.IRISH_POKER_LOCAL;

// ---------- local storage (best effort) ----------
const store = {
  get() { try { return JSON.parse(localStorage.getItem('irishPoker')) || {}; } catch { return {}; } },
  set(v) { try { localStorage.setItem('irishPoker', JSON.stringify({ ...store.get(), ...v })); } catch {} },
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2800);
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
      view = msg.state;
      hostId = msg.hostId;
      roomCode = msg.code;
      render();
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

function leaveLocal() {
  store.set({ code: null, playerId: null });
  view = null;
  roomCode = null;
  if (!LOCAL) history.replaceState(null, '', location.pathname);
  render();
}

// ---------- rendering helpers ----------
function cardHtml(c, { cls = '', disabled = false, clickable = false, title = '' } = {}) {
  const red = c.suit === 'H' || c.suit === 'D';
  const rank = c.id[0] === 'T' ? '10' : c.id[0];
  return `<button class="card ${red ? 'red' : ''} ${clickable ? 'clickable' : ''} ${cls}" data-card="${c.id}"
    ${disabled || !clickable ? 'disabled' : ''} aria-label="${rank} of ${{ S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' }[c.suit]}"
    ${title ? `title="${esc(title)}"` : ''}><span class="corner">${rank}<br>${SUIT[c.suit]}</span><span class="pip">${SUIT[c.suit]}</span></button>`;
}
const backHtml = (cls = '') => `<div class="back ${cls}"></div>`;

function talliesHtml(n, max) {
  let s = '';
  for (let i = 0; i < Math.floor(n / 5); i++) s += '<span class="five">||||</span>';
  s += '|'.repeat(n % 5);
  return `<div class="tallies" title="${n} of ${max} tallies">${s || '&nbsp;'} <span class="muted">${n}/${max}</span></div>`;
}

const nameOf = (id) => view.players.find((p) => p.id === id)?.name ?? '?';
const me = () => view.players.find((p) => p.id === view.you);

// ---------- screens ----------
function render() {
  if (!view) return renderHome();
  if (view.phase === 'lobby') return renderLobby();
  return renderTable();
}

function renderHome() {
  const s = store.get();
  const params = new URLSearchParams(location.search);
  const code = params.get('room') || '';
  app.innerHTML = `
    <h1><span class="clover">☘</span> Irish Poker</h1>
    <p class="muted">Make the best poker hand. Knock when you think you've got it.</p>
    <div class="panel">
      <label for="name">Your name</label>
      <div class="row" style="margin-top:6px"><input type="text" id="name" maxlength="20" placeholder="Name" value="${esc(s.name || '')}"></div>
    </div>
    ${LOCAL ? '' : `<div class="panel">
      <h2>Join a game</h2>
      <div class="row">
        <input type="text" id="code" class="code-input" maxlength="4" placeholder="CODE" value="${esc(code)}">
        <button class="btn" data-do="join">Join</button>
      </div>
    </div>`}
    <div class="panel">
      <h2>${LOCAL ? 'Practice against the computer' : 'Start a new game'}</h2>
      ${LOCAL ? '<p class="muted">Play against computer players in this browser. Playing with friends needs the online version.</p>' : ''}
      <button class="btn" data-do="create">${LOCAL ? 'Deal me in' : 'Create game'}</button>
    </div>
    ${rulesHtml()}`;
}

function rulesHtml() {
  return `<details class="panel rules"><summary><strong>How to play</strong></summary><ul>
    <li>Everyone gets 5 cards. The rest of the deck goes face down and one card is flipped face up.</li>
    <li>Starting left of the dealer, on your turn take <b>the top card of the deck</b> or <b>the face-up card</b> the last player put down, then discard one. Make the best poker hand you can.</li>
    <li>Instead of swapping you can <b>knock</b>. Everyone else gets one last swap, then all hands are shown.</li>
    <li>If nobody knocks and the deck runs out, everyone shows their hand.</li>
    <li>At a showdown the <b>worst hand gets 1 tally</b>. If the knocker doesn't have the best hand, the knocker gets <b>2 tallies</b> instead.</li>
    <li><b>Blind knock:</b> knock before you pick up your cards. If your hand turns out best, <b>everyone else gets 2 tallies</b>; if not, you get 2.</li>
    <li><b>Four of a kind</b> wins the round instantly. A <b>royal flush</b> wins the whole game instantly.</li>
    <li>Hit the tally limit and you're out. Last player standing wins. No wild cards.</li>
  </ul></details>`;
}

function renderLobby() {
  const isHost = hostId === view.you;
  const link = `${location.origin}${location.pathname}?room=${roomCode}`;
  app.innerHTML = `
    <h1><span class="clover">☘</span> Irish Poker</h1>
    ${LOCAL ? '' : `<div class="panel">
      <div class="muted">Game code</div>
      <div class="big-code">${esc(roomCode)}</div>
      <div class="row" style="margin-top:8px">
        <button class="btn secondary small" data-do="copy" data-link="${esc(link)}">Copy invite link</button>
      </div>
    </div>`}
    <div class="panel">
      <h2>Players (${view.players.length}/8)</h2>
      <ul class="player-list">
        ${view.players.map((p) => `<li>
          <span class="dot ${p.connected ? 'on' : ''}"></span>
          <span class="name">${esc(p.name)}${p.id === view.you ? ' (you)' : ''}</span>
          ${p.id === hostId ? '<span class="tag host">Host</span>' : ''}
          ${p.isBot ? '<span class="tag">Computer</span>' : ''}
          ${isHost && p.id !== hostId ? `<button class="btn secondary small" data-do="remove" data-id="${p.id}">Remove</button>` : ''}
        </li>`).join('')}
      </ul>
      ${isHost ? `<div class="row" style="margin-top:10px"><button class="btn secondary" data-do="addBot" ${view.players.length >= 8 ? 'disabled' : ''}>+ Add computer player</button></div>` : ''}
    </div>
    <div class="panel">
      <h2>Settings</h2>
      <div class="row">
        <label for="maxTallies">Tallies until you're out</label>
        <input type="number" id="maxTallies" min="1" max="50" value="${view.settings.maxTallies}" ${isHost ? '' : 'disabled'}>
      </div>
      <div class="row" style="margin-top:8px">
        <label><input type="checkbox" id="knockTieLoses" ${view.settings.knockTieLoses ? 'checked' : ''} ${isHost ? '' : 'disabled'}>
          A knocker who only <i>ties</i> for best hand loses the knock</label>
      </div>
    </div>
    <div class="row">
      ${isHost
        ? `<button class="btn" data-do="start" ${view.players.length < 2 ? 'disabled' : ''}>Start game</button>`
        : '<span class="muted">Waiting for the host to start...</span>'}
      <button class="btn secondary" data-do="leave">Leave</button>
    </div>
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
  const knock = r.knock ? `${nameOf(r.knock.playerId)} ${r.knock.blind ? 'blind ' : ''}knocked - last swaps! ` : '';
  if (r.turnPlayerId === view.you) {
    if (r.drawn) return { text: `${knock}Tap a card to discard it.`, mine: true };
    return { text: `${knock}Your turn: take the face-up card or draw from the deck${r.knock ? '' : ', or knock'}.`, mine: true };
  }
  return { text: `${knock}${nameOf(r.turnPlayerId)}'s turn.` };
}

function renderTable() {
  const r = view.round;
  const you = me();
  const isHost = hostId === view.you;
  const myTurn = r.phase === 'play' && r.turnPlayerId === view.you;
  const canDraw = myTurn && !r.drawn;
  const st = statusText();
  const over = r.phase === 'over';

  const seats = view.players.map((p) => {
    const cards = over && p.hand
      ? p.hand.map((c) => cardHtml(c, { cls: 'mini-face' })).join('')
      : Array.from({ length: p.cardCount }, () => backHtml('mini')).join('');
    return `<div class="seat ${p.isTurn ? 'turn' : ''} ${p.out ? 'out' : ''} ${p.id === view.you ? 'me' : ''}">
      <div class="head">
        <span class="dot ${p.connected ? 'on' : ''}"></span>
        <span class="name">${esc(p.name)}${p.id === view.you ? ' (you)' : ''}</span>
        ${p.isDealer ? '<span class="tag dealer">D</span>' : ''}
        ${r.knock?.playerId === p.id ? `<span class="tag knock">${r.knock.blind ? 'Blind ' : ''}Knock</span>` : ''}
        ${p.out ? '<span class="tag">Out</span>' : ''}
      </div>
      ${talliesHtml(p.tallies, view.settings.maxTallies)}
      ${p.out && !(over && p.hand) ? '' : `<div class="mini-cards">${cards}</div>`}
      ${over && p.handName ? `<div class="hand-name">${esc(p.handName)}</div>` : ''}
    </div>`;
  }).join('');

  const deck = r.deckCount
    ? `<div class="back ${canDraw ? 'clickable' : ''}" ${canDraw ? 'data-do="drawDeck" role="button" tabindex="0" aria-label="Draw from deck"' : ''}></div>`
    : '<div class="empty-slot"></div>';
  const top = r.discardTop
    ? cardHtml(r.discardTop, { clickable: canDraw, title: canDraw ? 'Take this card' : '' }).replace('data-card', 'data-do="drawDiscard" data-top')
    : '<div class="empty-slot"></div>';

  let handHtml = '';
  if (!you.out) {
    if (r.hand) {
      handHtml = r.hand.map((c) => {
        const isNew = r.drawn?.cardId === c.id;
        const forbidden = isNew && r.drawn.source === 'discard';
        return cardHtml(c, {
          clickable: myTurn && !!r.drawn && !forbidden,
          cls: `${isNew ? 'new' : ''} ${forbidden ? 'forbidden' : ''}`,
          title: forbidden ? "You can't put back the card you just picked up" : '',
        });
      }).join('');
    } else {
      handHtml = Array.from({ length: you.cardCount }, () => backHtml()).join('');
    }
  }

  const buttons = [];
  if (!you.out && r.phase === 'blind' && !r.hand) {
    buttons.push('<button class="btn" data-do="pickUp">Pick up cards</button>');
    buttons.push(`<button class="btn danger" data-do="blindKnock">${blindArmed ? 'Tap again to blind knock (lose = 2 tallies)' : 'Blind knock'}</button>`);
  }
  if (canDraw && !r.knock) buttons.push('<button class="btn danger" data-do="knock">Knock</button>');

  let resultHtml = '';
  if (over) {
    const res = r.result || {};
    const deltas = Object.entries(res.deltas || {}).map(([id, n]) => `${esc(nameOf(id))} +${n}`).join(', ');
    if (view.phase === 'over') {
      const w = (view.winners || []).map((id) => esc(nameOf(id))).join(' & ');
      resultHtml = `<div class="panel result">
        ${res.message ? `<div>${esc(res.message)}</div>` : ''}
        <div class="winner">☘ ${w} win${view.winners.length === 1 ? 's' : ''} the game! ☘</div>
        <div class="row" style="justify-content:center;margin-top:10px">
          ${isHost ? '<button class="btn" data-do="playAgain">Play again</button>' : '<span class="muted">Waiting for the host to start a new game...</span>'}
          <button class="btn secondary" data-do="leave">Leave</button>
        </div></div>`;
    } else {
      resultHtml = `<div class="panel result">
        <div><strong>${esc(res.message || 'Round over')}</strong></div>
        ${deltas ? `<div class="deltas">Tallies: ${deltas}</div>` : ''}
        <button class="btn" data-do="nextRound">Next round</button></div>`;
    }
  }

  app.innerHTML = `
    <div class="topbar">
      <span><strong>☘ Irish Poker</strong>${LOCAL ? ' · Practice' : ` · Room <strong>${esc(roomCode)}</strong>`}</span>
      <span class="muted">Round ${view.roundNumber} · Out at ${view.settings.maxTallies} tallies</span>
    </div>
    <div class="seats">${seats}</div>
    ${resultHtml}
    ${over ? '' : `<div class="center">
      <div class="pile">${deck}<div class="label">Deck (${r.deckCount})</div></div>
      <div class="pile">${top}<div class="label">Face-up card</div></div>
    </div>`}
    <div class="status ${st.mine ? 'your-turn' : ''}">${esc(st.text)}</div>
    ${!over && !you.out ? `<div class="hand">${handHtml}</div>
      ${r.handName && !r.drawn ? `<div class="status muted">${esc(r.handName)}</div>` : ''}` : ''}
    <div class="actions">${buttons.join('')}</div>
    <div class="panel"><div class="log">${view.log.slice().reverse().map((l) => `<div>${esc(l)}</div>`).join('')}</div></div>
    ${rulesHtml()}`;
}

// ---------- events ----------
app.addEventListener('click', (e) => {
  const el = e.target.closest('[data-do], [data-card]');
  if (!el || el.disabled) return;
  const what = el.dataset.do;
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
      if (code.length !== 4) { toast('Enter the 4-letter game code.'); return; }
      return send({ type: 'join', code, name });
    }
    case 'copy':
      navigator.clipboard?.writeText(el.dataset.link).then(() => toast('Invite link copied!'), () => toast(el.dataset.link));
      return;
    case 'addBot': return send({ type: 'addBot' });
    case 'remove': return send({ type: 'removePlayer', playerId: el.dataset.id });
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
    case 'drawDiscard': return action({ type: 'draw', source: 'discard' });
    case 'nextRound': return action({ type: 'nextRound' });
  }
});

app.addEventListener('keydown', (e) => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.back[data-do]')) { e.preventDefault(); e.target.click(); }
  if (e.key === 'Enter' && e.target.id === 'code') app.querySelector('[data-do="join"]')?.click();
});

app.addEventListener('change', (e) => {
  if (e.target.id === 'maxTallies') send({ type: 'settings', settings: { maxTallies: Number(e.target.value) } });
  if (e.target.id === 'knockTieLoses') send({ type: 'settings', settings: { knockTieLoses: e.target.checked } });
});

connect();
