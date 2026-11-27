// Dynamic QR – zero-dependency Node server.
// QR image encodes  <BASE_URL>/r/<code>  (never changes).
// The destination, pause state and scan log live here, so you can edit them anytime.
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const ADMIN_TOKEN = process.env.ADMIN_TOKEN || ''; // optional: protects the dashboard API
const DB_FILE = process.env.DB_FILE || path.join(__dirname, 'data', 'db.json');
const PUBLIC_DIR = path.join(__dirname, 'public');
const SALT = process.env.HASH_SALT || 'change-me';
const MAX_SCANS_PER_CODE = 50000; // keeps the JSON file small

// ---------- storage ----------
let db = { codes: {} };
try { db = JSON.parse(fs.readFileSync(DB_FILE, 'utf8')); } catch { /* first run */ }
let saveTimer = null;
function save() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    fs.mkdirSync(path.dirname(DB_FILE), { recursive: true });
    fs.writeFileSync(DB_FILE + '.tmp', JSON.stringify(db));
    fs.renameSync(DB_FILE + '.tmp', DB_FILE);
  }, 150);
}
process.on('SIGTERM', () => { fs.mkdirSync(path.dirname(DB_FILE), { recursive: true }); fs.writeFileSync(DB_FILE, JSON.stringify(db)); process.exit(0); });

// ---------- helpers ----------
const ID_CHARS = 'abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789';
function newId() {
  let s = '';
  for (const b of crypto.randomBytes(7)) s += ID_CHARS[b % ID_CHARS.length];
  return db.codes[s] ? newId() : s;
}
function validUrl(u) {
  try { const x = new URL(u); return x.protocol === 'http:' || x.protocol === 'https:'; } catch { return false; }
}
function device(ua = '') {
  if (/android/i.test(ua)) return 'Android';
  if (/iphone|ipad|ipod/i.test(ua)) return 'iOS';
  if (/windows/i.test(ua)) return 'Windows';
  if (/mac os/i.test(ua)) return 'Mac';
  if (/linux/i.test(ua)) return 'Linux';
  return 'Other';
}
function visitorHash(req) {
  const ip = (req.headers['x-forwarded-for'] || req.socket.remoteAddress || '').split(',')[0].trim();
  return crypto.createHash('sha256').update(ip + SALT + (req.headers['user-agent'] || '')).digest('hex').slice(0, 16);
}
function json(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(body));
}
function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', c => { data += c; if (data.length > 1e5) req.destroy(); });
    req.on('end', () => { try { resolve(data ? JSON.parse(data) : {}); } catch (e) { reject(e); } });
  });
}
function summary(c) {
  const visitors = new Set(c.scans.map(s => s.v));
  return { id: c.id, name: c.name, url: c.url, active: c.active, createdAt: c.createdAt,
           total: c.scans.length, unique: visitors.size, lastScan: c.scans.length ? c.scans[c.scans.length - 1].t : null };
}
function stats(c) {
  const days = {}, devices = {};
  const since = Date.now() - 29 * 864e5;
  for (const s of c.scans) {
    devices[s.d] = (devices[s.d] || 0) + 1;
    if (s.t >= since) { const k = new Date(s.t).toISOString().slice(0, 10); days[k] = (days[k] || 0) + 1; }
  }
  const daily = [];
  for (let i = 29; i >= 0; i--) { const k = new Date(Date.now() - i * 864e5).toISOString().slice(0, 10); daily.push({ date: k, count: days[k] || 0 }); }
  return { ...summary(c), daily, devices, recent: c.scans.slice(-20).reverse() };
}

const PAUSED_PAGE = name => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Paused</title><style>body{font:18px/1.5 system-ui;display:grid;place-items:center;min-height:100vh;margin:0;background:#eef1f5;color:#14213d;text-align:center;padding:24px}
h1{font-size:28px;margin:0 0 8px}p{margin:0;color:#52607a}</style>
<div><h1>This QR code is paused</h1><p>${name ? name.replace(/[<>&]/g, '') + ' is' : 'It is'} not active right now. Please check back later.</p></div>`;

// ---------- server ----------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://x');
  const p = url.pathname;

  // Public: the QR target
  let m = p.match(/^\/r\/([A-Za-z0-9]+)$/);
  if (m) {
    const c = db.codes[m[1]];
    if (!c) { res.writeHead(404, { 'Content-Type': 'text/plain' }); return res.end('QR code not found'); }
    if (!c.active) { res.writeHead(200, { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' }); return res.end(PAUSED_PAGE(c.name)); }
    c.scans.push({ t: Date.now(), v: visitorHash(req), d: device(req.headers['user-agent']) });
    if (c.scans.length > MAX_SCANS_PER_CODE) c.scans.shift();
    save();
    res.writeHead(302, { Location: c.url, 'Cache-Control': 'no-store' }); // 302 so edits take effect immediately
    return res.end();
  }

  // Admin API
  if (p.startsWith('/api/')) {
    if (ADMIN_TOKEN && req.headers['x-admin-token'] !== ADMIN_TOKEN) return json(res, 401, { error: 'Invalid admin token' });
    try {
      if (p === '/api/codes' && req.method === 'GET') return json(res, 200, Object.values(db.codes).map(summary).sort((a, b) => b.createdAt - a.createdAt));
      if (p === '/api/codes' && req.method === 'POST') {
        const b = await readBody(req);
        if (!validUrl(b.url)) return json(res, 400, { error: 'Enter a full URL starting with http:// or https://' });
        const id = newId();
        db.codes[id] = { id, name: String(b.name || 'Untitled').slice(0, 80), url: b.url, active: true, createdAt: Date.now(), scans: [] };
        save(); return json(res, 201, summary(db.codes[id]));
      }
      m = p.match(/^\/api\/codes\/([A-Za-z0-9]+)(\/stats)?$/);
      if (m) {
        const c = db.codes[m[1]];
        if (!c) return json(res, 404, { error: 'Not found' });
        if (m[2] && req.method === 'GET') return json(res, 200, stats(c));
        if (req.method === 'PATCH') {
          const b = await readBody(req);
          if (b.url !== undefined) { if (!validUrl(b.url)) return json(res, 400, { error: 'Enter a full URL starting with http:// or https://' }); c.url = b.url; }
          if (b.name !== undefined) c.name = String(b.name).slice(0, 80);
          if (b.active !== undefined) c.active = !!b.active;
          save(); return json(res, 200, summary(c));
        }
        if (req.method === 'DELETE') { delete db.codes[c.id]; save(); return json(res, 200, { ok: true }); }
      }
      return json(res, 404, { error: 'Not found' });
    } catch { return json(res, 400, { error: 'Bad request' }); }
  }

  // Static dashboard
  const file = path.join(PUBLIC_DIR, p === '/' ? 'index.html' : p);
  if (!file.startsWith(PUBLIC_DIR)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}).listen(PORT, () => console.log(`Dynamic QR running on http://localhost:${PORT}`));
