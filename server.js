const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const game = require('./game');

const PORT = process.env.PORT || 3000;
const PAUSE = Number(process.env.ROUND_PAUSE_MS || 2500);
const AUTO_DELAY = Number(process.env.AUTO_PLAY_MS || 800);
const rooms = new Map();

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}

function broadcast(room) {
  room.touched = Date.now();
  const online = room.players.map(p => p.streams.size > 0);
  room.players.forEach((p, seat) => {
    const data = `data: ${JSON.stringify({ ...game.viewFor(room.g, seat), code: room.code, online })}\n\n`;
    for (const res of p.streams) res.write(data);
  });
}

// Timed steps: collecting a finished round, and playing the last cards.
function advance(room) {
  const g = room.g;
  const wait = g.resolving ? PAUSE : game.lastRound(g) ? AUTO_DELAY : 0;
  if (!wait || room.timer) return;
  room.timer = setTimeout(() => {
    room.timer = null;
    if (g.resolving) game.clearTrick(g);
    else game.play(g, g.turn, g.hands[g.turn][0]);
    broadcast(room);
    advance(room);
  }, wait);
}

function join({ name, code }) {
  name = String(name || '').trim().slice(0, 16);
  if (!name) return { error: 'Enter your name.' };
  code = String(code || '').trim().toUpperCase();
  let room;
  if (!code) {
    if (rooms.size >= 500) return { error: 'The server is full. Try again later.' };
    do { code = Array.from({ length: 4 }, () => 'ABCDEFGHJKLMNPQRSTUVWXYZ'[crypto.randomInt(24)]).join(''); } while (rooms.has(code));
    room = { code, players: [], g: { phase: 'lobby', names: [], dealer: 0, note: '' } };
    rooms.set(code, room);
  } else {
    room = rooms.get(code);
    if (!room) return { error: 'No room with that code.' };
  }
  const token = crypto.randomUUID();
  const same = room.players.find(p => p.name.toLowerCase() === name.toLowerCase());
  if (same) {
    // Rejoining after closing the tab: take back your own seat.
    if (same.streams.size) return { error: 'That name is already at this table.' };
    same.token = token;
  } else {
    if (room.players.length >= 5) return { error: 'That table already has 5 players.' };
    room.players.push({ name, token, streams: new Set() });
    room.g.names.push(name);
  }
  broadcast(room);
  return { code, token };
}

function act(room, seat, m) {
  const g = room.g;
  switch (m.type) {
    case 'start':
      if (g.phase !== 'lobby' && g.phase !== 'done') return;
      if (room.players.length !== 5) return { error: 'You need exactly 5 players.' };
      g.dealer = g.phase === 'done' ? (g.dealer + 1) % 5 : 0;
      g.note = '';
      game.newRound(g);
      break;
    case 'bid': game.bid(g, seat, m.amount); break;
    case 'pass': game.pass(g, seat); break;
    case 'call': game.call(g, seat, m.trump, m.friends); break;
    case '250': game.answer250(g, seat, m.yes === true); break;
    case 'play':
      if (game.lastRound(g)) return { error: 'The last cards are played automatically.' };
      game.play(g, seat, m.card);
      break;
    default: return { error: 'Unknown action.' };
  }
  broadcast(room);
  advance(room);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let s = '';
    req.on('data', d => { s += d; if (s.length > 2000) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(s) || {}); } catch (e) { reject(e); } });
    req.on('error', reject);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  try {
    if (req.method === 'GET' && url.pathname === '/') {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return fs.createReadStream(path.join(__dirname, 'public', 'index.html')).pipe(res);
    }
    if (req.method === 'GET' && url.pathname === '/api/events') {
      const room = rooms.get(url.searchParams.get('code'));
      const player = room?.players.find(p => p.token === url.searchParams.get('token'));
      if (!player) return send(res, 404, { error: 'Seat not found.' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
      player.streams.add(res);
      req.on('close', () => { player.streams.delete(res); broadcast(room); });
      return broadcast(room);
    }
    if (req.method === 'POST' && url.pathname === '/api/join') {
      const out = join(await readBody(req));
      return send(res, out.error ? 400 : 200, out);
    }
    if (req.method === 'POST' && url.pathname === '/api/action') {
      const m = await readBody(req);
      const room = rooms.get(m.code);
      const seat = room ? room.players.findIndex(p => p.token === m.token) : -1;
      if (seat < 0) return send(res, 404, { error: 'Seat not found. Reload the page.' });
      const out = act(room, seat, m) || { ok: true };
      return send(res, out.error ? 400 : 200, out);
    }
    send(res, 404, { error: 'Not found' });
  } catch (e) {
    if (!e.user) console.error(e);
    if (!res.headersSent) send(res, 400, { error: e.user ? e.message : 'Bad request.' });
  }
});

setInterval(() => {
  for (const [code, room] of rooms) {
    room.players.forEach(p => p.streams.forEach(r => r.write(': ping\n\n')));
    if (Date.now() - room.touched > 6 * 3600e3) rooms.delete(code);
  }
}, 20000).unref();

server.listen(PORT, () => console.log(`Dhaai Sau running on http://localhost:${PORT}`));
