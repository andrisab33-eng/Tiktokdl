const crypto = require('node:crypto');
const { Readable } = require('node:stream');
const Koa = require('koa');
const Router = require('koa-router');
const serve = require('koa-static');
const logger = require('koa-logger');
const responseTime = require('koa-response-time');
const ratelimit = require('koa-ratelimit');
const scraper = require('btch-downloader');

const app = new Koa();
const router = new Router();
const port = process.env.PORT || 3000;

const UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0 Safari/537.36';

// Media links are kept server-side and handed to the browser as opaque ids.
// /api/download can then only fetch URLs that the scraper itself returned,
// so it cannot be used as an open proxy.
const TTL = 15 * 60 * 1000;
const store = new Map();
setInterval(() => {
  const now = Date.now();
  for (const [id, v] of store) if (v.exp < now) store.delete(id);
}, 60 * 1000).unref();

const save = (url, kind, ext) => {
  if (store.size > 5000) store.clear();
  const id = crypto.randomUUID();
  store.set(id, { url, kind, ext, exp: Date.now() + TTL });
  return id;
};

const isTikTok = (raw) => {
  try {
    const u = new URL(raw);
    return /^https?:$/.test(u.protocol) && /(^|\.)tiktok\.com$/i.test(u.hostname);
  } catch {
    return false;
  }
};
const links = (v) =>
  (Array.isArray(v) ? v : [v]).filter((x) => typeof x === 'string' && /^https?:\/\//i.test(x));
const text = (o, ...keys) => {
  for (const k of keys) {
    const v = o && o[k];
    if (typeof v === 'string' && v.trim()) return v.trim();
  }
  return '';
};

app.use(serve('public'));
app.use(logger());
app.use(responseTime());
app.use(
  ratelimit({
    driver: 'memory',
    db: new Map(),
    duration: 1000 * 55,
    errorMessage: { ok: false, error: { code: 429, message: 'Rate limit exceeded.' } },
    id: (ctx) => ctx.ip,
    headers: {
      remaining: 'Rate-Limit-Remaining',
      reset: 'Rate-Limit-Reset',
      total: 'Rate-Limit-Total',
    },
    max: 100,
  })
);

// Video info: normalized, with opaque download ids.
router.get('/api/info', async (ctx) => {
  const raw = String(ctx.query.url || '').trim();
  if (!isTikTok(raw)) {
    ctx.status = 400;
    ctx.body = { error: 'invalid_url' };
    return;
  }

  let r;
  try {
    r = await scraper.ttdl(raw);
  } catch (err) {
    ctx.status = 502;
    ctx.body = { error: 'upstream' };
    return;
  }

  const videos = links(r && r.video);
  const audios = links(r && r.audio);
  // Only present if the scraper returns it. The original API does not.
  const wm = links(r && [r.video_wm, r.watermark, r.wmplay, r.wm]);

  if (!videos.length && !audios.length) {
    ctx.status = 404;
    ctx.body = { error: 'not_found' };
    return;
  }

  const items = [
    ...videos.slice(0, 2).map((u, i) => ({
      type: 'video',
      label: i === 0 ? 'Download No Watermark' : 'Download No Watermark (alternatif)',
      id: save(u, 'video', 'mp4'),
    })),
    ...wm.slice(0, 1).map((u) => ({
      type: 'watermark',
      label: 'Download With Watermark',
      id: save(u, 'watermark', 'mp4'),
    })),
    ...audios.slice(0, 1).map((u) => ({
      type: 'audio',
      label: 'Download Audio (MP3)',
      id: save(u, 'audio', 'mp3'),
    })),
  ];

  ctx.body = {
    title: text(r, 'title', 'desc', 'description'),
    author: text(r, 'author', 'nickname', 'username'),
    thumbnail: text(r, 'thumbnail', 'cover', 'origin_cover'),
    preview: videos[0] || '',
    items,
  };
});

// Streams the file through this server so the browser gets a real download.
router.get('/api/download', async (ctx) => {
  const entry = store.get(String(ctx.query.id || ''));
  if (!entry || entry.exp < Date.now()) {
    ctx.status = 410;
    ctx.body = { error: 'expired' };
    return;
  }

  let up = null;
  try {
    up = await fetch(entry.url, { headers: { 'User-Agent': UA }, redirect: 'follow' });
  } catch {}
  if (!up || !up.ok || !up.body) {
    ctx.status = 502;
    ctx.body = { error: 'upstream' };
    return;
  }

  const name = `tiktok-${entry.kind}-${Date.now().toString(36)}.${entry.ext}`;
  ctx.set('Content-Disposition', `attachment; filename="${name}"`);
  ctx.set(
    'Content-Type',
    up.headers.get('content-type') || (entry.ext === 'mp3' ? 'audio/mpeg' : 'video/mp4')
  );
  const len = up.headers.get('content-length');
  if (len && !up.headers.get('content-encoding')) ctx.set('Content-Length', len);
  ctx.set('Cache-Control', 'no-store');

  const stream = Readable.fromWeb(up.body);
  stream.on('error', () => ctx.res.destroy());
  ctx.res.on('close', () => stream.destroy());
  ctx.body = stream;
});

// Legacy endpoint from the original project.
router.get('/tiktok/api.php', async (ctx) => {
  try {
    const { audio, video } = await scraper.ttdl(ctx.query.url);
    ctx.body = { audio, video };
  } catch {
    ctx.status = 500;
    ctx.body = { error: 'Internal server error' };
  }
});

app.use(router.routes());
app.listen(port, () => console.log(`Server started on http://localhost:${port}`));
