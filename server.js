// Overseas collector: zero dependencies, Node >=18 (global fetch).
// Endpoints: GET / health; GET /collect?token=... JSON from public sources.
// Sources that fail are reported with status, never fabricated.
const http = require('http');
const crypto = require('crypto');

const PORT = process.env.PORT || 3000;
const TOKEN = process.env.COLLECTOR_TOKEN || '';
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';
const CACHE_MS = 10 * 60 * 1000;
let cache = { at: 0, body: null };

function decode(s) {
  return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'")
    .replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
}

async function fetchText(url, ms = 15000) {
  const ctl = new AbortController();
  const t = setTimeout(() => ctl.abort(), ms);
  try {
    const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9' }, signal: ctl.signal, redirect: 'follow' });
    const text = await r.text();
    return { status: r.status, text };
  } finally { clearTimeout(t); }
}

// Generic RSS/Atom item parser: title + link pairs.
function parseFeed(xml, limit = 25) {
  const items = [];
  const blocks = xml.split(/<(?:item|entry)[\s>]/).slice(1);
  for (const b of blocks) {
    const title = (b.match(/<title[^>]*>([\s\S]*?)<\/title>/) || [])[1];
    let link = (b.match(/<link[^>]*href="([^"]+)"/) || [])[1]
      || (b.match(/<link[^>]*>([\s\S]*?)<\/link>/) || [])[1];
    if (title) items.push({ title: decode(title), url: link ? decode(link) : null });
    if (items.length >= limit) break;
  }
  return items;
}

// KYM popular page: entry links /memes/<slug> with anchor text when present.
function parseKym(html, limit = 30) {
  const seen = new Set(); const items = [];
  const re = /<a[^>]+href="(\/memes\/[^"#?]+)"[^>]*>([\s\S]*?)<\/a>/g;
  let m;
  while ((m = re.exec(html)) && items.length < limit) {
    const path = m[1];
    if (seen.has(path) || /^\/(memes\/?|memes\/(popular|trending|all))$/.test(path)) continue;
    seen.add(path);
    const title = decode(m[2]) || path.replace('/memes/', '').replace(/-/g, ' ');
    items.push({ title, url: 'https://knowyourmeme.com' + path });
  }
  return items;
}

const SOURCES = [
  { name: 'knowyourmeme-popular', url: 'https://knowyourmeme.com/memes/popular', parse: parseKym },
  { name: 'google-trends-us', url: 'https://trends.google.com/trending/rss?geo=US', parse: x => parseFeed(x).slice(1) },
  { name: 'reddit-memes-rss', url: 'https://www.reddit.com/r/memes/.rss', parse: x => parseFeed(x) },
  { name: 'hackernews-frontpage', url: 'https://hnrss.org/frontpage', parse: x => parseFeed(x) },
];

async function collect() {
  const started = Date.now();
  const sources = await Promise.all(SOURCES.map(async s => {
    const t0 = Date.now();
    try {
      const { status, text } = await fetchText(s.url);
      const items = status === 200 ? s.parse(text) : [];
      return { name: s.name, url: s.url, http_status: status, ok: status === 200 && items.length > 0, count: items.length, ms: Date.now() - t0, items };
    } catch (e) {
      return { name: s.name, url: s.url, http_status: null, ok: false, count: 0, ms: Date.now() - t0, error: String(e && e.message || e), items: [] };
    }
  }));
  return { collected_at: new Date().toISOString(), total_ms: Date.now() - started, sources };
}

function tokenOk(given) {
  if (!TOKEN || !given) return false;
  const a = Buffer.from(given), b = Buffer.from(TOKEN);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const json = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(obj)); };
  if (u.pathname === '/') return json(200, { ok: true, service: 'deployvera-collector', endpoints: ['/collect?token=...'] });
  if (u.pathname === '/collect') {
    if (!tokenOk(u.searchParams.get('token') || req.headers['x-collector-token'])) return json(401, { ok: false, error: 'unauthorized' });
    if (Date.now() - cache.at < CACHE_MS && cache.body) return json(200, { ...cache.body, cached: true });
    const body = await collect();
    cache = { at: Date.now(), body };
    return json(200, body);
  }
  return json(404, { ok: false, error: 'not found' });
}).listen(PORT, '0.0.0.0', () => console.log('collector listening on', PORT));
