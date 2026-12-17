const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const Database = require('better-sqlite3');

const ROOT = __dirname;
const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, 'data');
const PORT = Number(process.env.PORT || 8765);
const STORES = ['transactions', 'categories', 'sources', 'customers', 'settings', 'daily', 'monthly'];
const SESSION_COOKIE = 'kijuki_session';
const SESSION_TTL = 1000 * 60 * 60 * 24 * 30;
const MAX_BODY_BYTES = 25 * 1024 * 1024;
const APP_USERNAME = process.env.APP_USERNAME || 'owner';
const APP_PASSWORD = process.env.APP_PASSWORD || '';

fs.mkdirSync(DATA_DIR, { recursive: true });
const secretPath = path.join(DATA_DIR, '.session-secret');
let sessionSecret = process.env.SESSION_SECRET;
if (!sessionSecret) {
  try {
    sessionSecret = fs.readFileSync(secretPath, 'utf8').trim();
  } catch {
    sessionSecret = crypto.randomBytes(48).toString('base64url');
    fs.writeFileSync(secretPath, sessionSecret, { mode: 0o600, flag: 'wx' });
  }
}

const db = new Database(path.join(DATA_DIR, 'kijuki-finance.sqlite'));
db.pragma('journal_mode = WAL');
db.pragma('synchronous = NORMAL');
const existing = db.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name='records'").get();
if (existing && /CHECK/i.test(existing.sql)) {
  db.exec('BEGIN');
  try {
    db.exec('ALTER TABLE records RENAME TO records_old');
    db.exec(`CREATE TABLE records (
      store TEXT NOT NULL,
      id TEXT NOT NULL,
      payload TEXT NOT NULL,
      updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
      PRIMARY KEY (store, id)
    )`);
    db.exec('INSERT INTO records (store, id, payload, updated_at) SELECT store, id, payload, updated_at FROM records_old');
    db.exec('DROP TABLE records_old');
    db.exec('COMMIT');
  } catch (error) { db.exec('ROLLBACK'); throw error; }
}
db.exec(`
  CREATE TABLE IF NOT EXISTS records (
    store TEXT NOT NULL,
    id TEXT NOT NULL,
    payload TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
    PRIMARY KEY (store, id)
  );
`);

const writeRecord = db.prepare(`
  INSERT INTO records (store, id, payload, updated_at)
  VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  ON CONFLICT(store, id) DO UPDATE SET
    payload = excluded.payload,
    updated_at = excluded.updated_at
`);
const insertRecord = db.prepare(`
  INSERT OR IGNORE INTO records (store, id, payload, updated_at)
  VALUES (?, ?, ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
`);
const listStore = db.prepare('SELECT payload FROM records WHERE store = ? ORDER BY id');
const deleteRecord = db.prepare('DELETE FROM records WHERE store = ? AND id = ?');
const importRecords = db.transaction((payload) => {
  let imported = 0;
  for (const store of STORES) {
    const rows = Array.isArray(payload?.[store]) ? payload[store] : [];
    for (const row of rows) {
      if (!row || typeof row !== 'object' || typeof row.id !== 'string' || !row.id) continue;
      imported += insertRecord.run(store, row.id, JSON.stringify(row)).changes;
    }
  }
  return imported;
});

const loginAttempts = new Map();
const rateCache = new Map();

async function fetchJson(url) {
  const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
  if (!response.ok) throw new Error('Rate source unavailable');
  return response.json();
}

async function usdToTzs(date) {
  const today = new Date().toISOString().slice(0, 10);
  const day = date > today ? today : date;
  const cached = rateCache.get(day);
  if (cached && (day < today || Date.now() - cached.at < 3600000)) return cached.value;
  let value = null;
  try {
    const data = await fetchJson(`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@${day}/v1/currencies/usd.json`);
    value = Number(data?.usd?.tzs);
  } catch {}
  if (!(value > 0)) {
    const data = await fetchJson('https://open.er-api.com/v6/latest/USD');
    value = Number(data?.rates?.TZS);
  }
  if (!(value > 0)) throw new Error('Rate source unavailable');
  value = Math.round(value);
  rateCache.set(day, { value, at: Date.now() });
  return value;
}

function sendJson(res, status, value, headers = {}) {
  const body = Buffer.from(JSON.stringify(value));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': body.length,
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    ...headers,
  });
  res.end(body);
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

function getCookies(req) {
  const result = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    try { result[name] = decodeURIComponent(value); } catch { result[name] = value; }
  }
  return result;
}

function verifySession(req) {
  const token = getCookies(req)[SESSION_COOKIE];
  if (!token) return false;
  const split = token.lastIndexOf('.');
  if (split < 1) return false;
  const payload = token.slice(0, split);
  const signature = token.slice(split + 1);
  const expected = crypto.createHmac('sha256', sessionSecret).update(payload).digest();
  let supplied;
  try { supplied = Buffer.from(signature, 'base64url'); } catch { return false; }
  if (supplied.length !== expected.length || !crypto.timingSafeEqual(supplied, expected)) return false;
  try {
    const session = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return session.user === APP_USERNAME && session.credential === credentialTag() && Number(session.exp) > Date.now();
  } catch {
    return false;
  }
}


function credentialTag() { return crypto.createHash('sha256').update(APP_PASSWORD).digest('hex').slice(0, 24); }

function signSession(username) {
  const payload = Buffer.from(JSON.stringify({ user: username, credential: credentialTag(), exp: Date.now() + SESSION_TTL })).toString('base64url');
  const signature = crypto.createHmac('sha256', sessionSecret).update(payload).digest('base64url');
  return `${payload}.${signature}`;
}

function sameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true;
  const forwardedHost = req.headers['x-forwarded-host'];
  const expectedHost = String(forwardedHost || req.headers.host || '').split(',')[0].trim();
  try { return new URL(origin).host === expectedHost; } catch { return false; }
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(Object.assign(new Error('Request too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); }
      catch { reject(Object.assign(new Error('Invalid JSON'), { status: 400 })); }
    });
    req.on('error', reject);
  });
}

function getRemoteRecords() {
  return Object.fromEntries(STORES.map(store => [store, listStore.all(store).map(row => JSON.parse(row.payload))]));
}

function isStore(value) {
  return STORES.includes(value);
}

function staticFile(res, pathname, headOnly = false) {
  const file = pathname === '/' ? 'index.html' : pathname.slice(1);
  const allowed = new Set(['index.html', 'app.js', 'styles.css']);
  if (!allowed.has(file)) {
    res.writeHead(pathname === '/favicon.ico' ? 204 : 404, { 'Cache-Control': 'no-store' });
    res.end();
    return;
  }
  const fullPath = path.join(ROOT, file);
  let stat;
  try { stat = fs.statSync(fullPath); } catch { res.writeHead(404); res.end(); return; }
  const type = file.endsWith('.js') ? 'text/javascript; charset=utf-8' : file.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/html; charset=utf-8';
  res.writeHead(200, {
    'Content-Type': type,
    'Content-Length': stat.size,
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'X-Frame-Options': 'DENY',
  });
  if (headOnly) res.end(); else fs.createReadStream(fullPath).pipe(res);
}

async function handle(req, res) {
  const url = new URL(req.url, 'http://localhost');
  const pathname = decodeURIComponent(url.pathname);

  if (pathname === '/api/health' && req.method === 'GET') {
    return sendJson(res, 200, { ok: true });
  }

  if (pathname === '/api/session' && req.method === 'GET') {
    return sendJson(res, 200, { authenticated: verifySession(req), configured: Boolean(APP_PASSWORD), username: APP_USERNAME });
  }

  if (pathname === '/api/login' && req.method === 'POST') {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'Origin is not allowed.' });
    if (!APP_PASSWORD) return sendJson(res, 503, { error: 'Administrator password has not been configured.' });
    const ip = req.socket.remoteAddress || 'unknown';
    const now = Date.now();
    const attempts = loginAttempts.get(ip) || { count: 0, resetAt: now + 15 * 60 * 1000 };
    if (attempts.resetAt < now) { attempts.count = 0; attempts.resetAt = now + 15 * 60 * 1000; }
    if (attempts.count >= 10) return sendJson(res, 429, { error: 'Too many attempts. Wait a few minutes and try again.' });
    const body = await readJson(req);
    if (!safeEqual(body.username || '', APP_USERNAME) || !safeEqual(body.password || '', APP_PASSWORD)) {
      attempts.count += 1;
      loginAttempts.set(ip, attempts);
      return sendJson(res, 401, { error: 'Incorrect username or password.' });
    }
    loginAttempts.delete(ip);
    const token = signSession(APP_USERNAME);
    const secure = req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production';
    const cookie = `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(SESSION_TTL / 1000)}${secure ? '; Secure' : ''}`;
    return sendJson(res, 200, { authenticated: true }, { 'Set-Cookie': cookie });
  }

  if (pathname === '/api/logout' && req.method === 'POST') {
    if (!sameOrigin(req)) return sendJson(res, 403, { error: 'Origin is not allowed.' });
    const secure = req.headers['x-forwarded-proto'] === 'https' || process.env.NODE_ENV === 'production';
    const cookie = `${SESSION_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? '; Secure' : ''}`;
    return sendJson(res, 200, { authenticated: false }, { 'Set-Cookie': cookie });
  }

  if (pathname.startsWith('/api/')) {
    if (!verifySession(req)) return sendJson(res, 401, { error: 'Please sign in again.' });
    if (req.method !== 'GET' && !sameOrigin(req)) return sendJson(res, 403, { error: 'Origin is not allowed.' });

    if (pathname === '/api/rate' && req.method === 'GET') {
      const date = url.searchParams.get('date') || '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return sendJson(res, 400, { error: 'Invalid date.' });
      try { return sendJson(res, 200, { date, rate: await usdToTzs(date) }); }
      catch { return sendJson(res, 502, { error: 'Could not fetch the exchange rate. Enter it manually.' }); }
    }

    if (pathname === '/api/data' && req.method === 'GET') {
      return sendJson(res, 200, getRemoteRecords());
    }

    if (pathname === '/api/data/import' && req.method === 'POST') {
      const body = await readJson(req);
      const imported = importRecords(body);
      return sendJson(res, 200, { imported });
    }

    const match = pathname.match(/^\/api\/data\/([^/]+)\/([^/]+)$/);
    if (match) {
      const store = match[1];
      const id = match[2];
      if (!isStore(store) || !id) return sendJson(res, 400, { error: 'Invalid data record.' });
      if (req.method === 'PUT') {
        const value = await readJson(req);
        if (!value || typeof value !== 'object' || value.id !== id) return sendJson(res, 400, { error: 'Record ID does not match.' });
        writeRecord.run(store, id, JSON.stringify(value));
        return sendJson(res, 200, { saved: true });
      }
      if (req.method === 'DELETE') {
        deleteRecord.run(store, id);
        return sendJson(res, 200, { deleted: true });
      }
    }
    return sendJson(res, 404, { error: 'Not found.' });
  }

  if (req.method === 'GET' || req.method === 'HEAD') return staticFile(res, pathname, req.method === 'HEAD');
  return sendJson(res, 405, { error: 'Method not allowed.' }, { Allow: 'GET, HEAD' });
}

http.createServer((req, res) => {
  handle(req, res).catch(error => {
    if (!res.headersSent) sendJson(res, error.status || 500, { error: error.status ? error.message : 'Server error.' });
    else res.destroy();
  });
}).listen(PORT, '0.0.0.0', () => {
  console.log(`Kijuki Finance server listening on port ${PORT}`);
  if (!APP_PASSWORD) console.warn('APP_PASSWORD is not set; login will remain unavailable until configured in Coolify.');
});
