const path = require('path');
const express = require('express');
const QRCode = require('qrcode');
const fs = require('fs');
const os = require('os');
const { q, normalizeCode, backupTo, restoreFrom, purge, TYPES } = require('./db');
const v = require('./views');

const PORT = Number(process.env.PORT) || 3000;
const BASE_URL = (process.env.BASE_URL || '').replace(/\/+$/, '');
const COOKIE = 'boxy_user';

const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use(express.urlencoded({ extended: false, limit: '20kb' }));
if (global.__BOXY_ASSET) {
  // Inside Boxy.exe the stylesheets are packed into the executable.
  const types = {
    '/style.css': 'text/css', '/print.css': 'text/css', '/favicon.svg': 'image/svg+xml',
    '/scan.js': 'application/javascript', '/vendor/jsQR.js': 'application/javascript',
  };
  app.use((req, res, next) => {
    const type = types[req.path];
    const body = type && global.__BOXY_ASSET(req.path.slice(1));
    if (!body) return next();
    res.type(type).set('Cache-Control', 'public, max-age=3600').send(body);
  });
} else {
  app.use(express.static(path.join(__dirname, '..', 'public'), { maxAge: '1h' }));
}

// --- helpers ---------------------------------------------------------------

const clean = (s, max) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, max);

function readCookie(req, name) {
  const m = (req.headers.cookie || '').split(';').map((c) => c.trim()).find((c) => c.startsWith(name + '='));
  return m ? decodeURIComponent(m.slice(name.length + 1)) : null;
}

function safeNext(n) {
  return typeof n === 'string' && n.startsWith('/') && !n.startsWith('//') ? n : '/';
}

function baseUrl(req) {
  return BASE_URL || `${req.protocol}://${req.get('host')}`;
}

async function qrSvg(req, code) {
  return QRCode.toString(`${baseUrl(req)}/t/${code}`, { type: 'svg', margin: 0, errorCorrectionLevel: 'M' });
}

function resolveLocation(body) {
  if (body.location_id === '__new') {
    const name = clean(body.new_location, 60);
    return name ? q.addLocation(name).id : null;
  }
  const id = Number(body.location_id);
  return Number.isInteger(id) && id > 0 ? id : null;
}

const wrap = (fn) => (req, res, next) => Promise.resolve(fn(req, res, next)).catch(next);

// Attach the current user (if any).
app.use((req, res, next) => {
  const id = Number(readCookie(req, COOKIE));
  req.user = id ? q.user(id) || null : null;
  next();
});

const needUser = (req, res, next) =>
  req.user ? next() : res.redirect(`/who?next=${encodeURIComponent(req.originalUrl)}`);

// Look up a tote by code, tolerant of lowercase and look-alike characters.
app.param('code', (req, res, next, raw) => {
  const code = normalizeCode(raw);
  if (code !== raw) return res.redirect(301, req.originalUrl.replace(`/t/${raw}`, `/t/${code}`));
  req.tote = q.tote(code);
  if (!req.tote) return res.status(404).send(v.notFound({ user: req.user, code }));
  next();
});

// --- users -----------------------------------------------------------------

app.get('/who', (req, res) => res.send(v.who({ users: q.users(), next: req.query.next })));

app.post('/who/:id', (req, res) => {
  const user = q.user(Number(req.params.id));
  if (!user) return res.redirect('/who');
  res.cookie(COOKIE, String(user.id), { maxAge: 1000 * 60 * 60 * 24 * 400, httpOnly: true, sameSite: 'lax' });
  res.redirect(safeNext(req.query.next));
});

app.post('/users', (req, res) => {
  const name = clean(req.body.name, 40);
  if (!name) return res.redirect('/who');
  const user = q.addUser(name);
  res.cookie(COOKIE, String(user.id), { maxAge: 1000 * 60 * 60 * 24 * 400, httpOnly: true, sameSite: 'lax' });
  res.redirect(safeNext(req.query.next));
});

// --- totes -----------------------------------------------------------------

app.get('/', (req, res) => {
  if (!req.user) return res.redirect('/who');
  const type = TYPES.includes(req.query.type) ? req.query.type : null;
  res.send(v.home({
    user: req.user, totes: q.totes(type), locations: q.locations(), type,
    counts: q.typeCounts(), openData: req.query.data === '1',
  }));
});

app.get('/totes/new', needUser, (req, res) => res.send(v.toteForm({
  user: req.user, locations: q.locations(), type: TYPES.includes(req.query.type) ? req.query.type : 'tote',
})));

const thingFields = (body) => ({
  type: TYPES.includes(body.type) ? body.type : 'tote',
  brand: clean(body.brand, 60),
  model: clean(body.model, 60),
  serial: clean(body.serial, 80),
});

app.post('/totes', needUser, (req, res) => {
  const name = clean(req.body.name, 80);
  if (!name) return res.redirect('/totes/new');
  const fields = thingFields(req.body);
  const locationId = resolveLocation(req.body);
  const qty = fields.type === 'asset' ? 1 : Math.min(50, Math.max(1, parseInt(req.body.qty, 10) || 1));
  if (qty === 1) {
    const t = q.addTote({ name, locationId, userId: req.user.id, ...fields });
    return res.redirect(`/t/${t.code}`);
  }
  // Several at once: number them and go straight to printing their labels.
  const codes = [];
  for (let i = 1; i <= qty; i++) {
    codes.push(q.addTote({ name: `${name} ${i}`.slice(0, 80), locationId, userId: req.user.id, ...fields }).code);
  }
  res.redirect(`/labels?pre=${codes.join(',')}`);
});

app.get('/t/:code', wrap(async (req, res) => {
  res.send(v.tote({
    user: req.user, tote: req.tote, items: q.items(req.tote.id), children: q.children(req.tote.id),
    qrSvg: await qrSvg(req, req.tote.code),
  }));
}));

app.post('/t/:code/items', needUser, (req, res) => {
  const name = clean(req.body.name, 120);
  if (name) {
    q.addItem(req.tote.id, name, req.user.id);
    q.touchTote(req.tote.id);
  }
  res.redirect(`/t/${req.tote.code}`);
});

app.post('/t/:code/items/:id/delete', needUser, (req, res) => {
  q.deleteItem(Number(req.params.id), req.tote.id);
  q.touchTote(req.tote.id);
  res.redirect(`/t/${req.tote.code}`);
});

// --- moving things into other things ---------------------------------------

app.get('/t/:code/move', needUser, (req, res) => res.send(v.movePage({
  user: req.user, tote: req.tote, parents: q.possibleParents(req.tote.id), locations: q.locations(),
})));

app.post('/t/:code/move', needUser, (req, res) => {
  const t = req.tote;
  const wanted = normalizeCode(req.body.scanned || req.body.parent || '');
  const parents = q.possibleParents(t.id);
  let parent = null;
  if (wanted) {
    parent = parents.find((p) => p.code === wanted);
    if (!parent) {
      const other = q.tote(wanted);
      const why = !other ? `There's nothing with code ${wanted}.`
        : other.id === t.id ? "That's this one's own label."
        : other.type === 'asset' ? `${other.name} is an asset. Things go inside totes, bins and boxes.`
        : `${other.name} is inside ${t.name}, so it can't hold it.`;
      return res.status(400).send(v.movePage({ user: req.user, tote: t, parents, locations: q.locations(), error: why }));
    }
  }
  const locationId = parent ? null : resolveLocation(req.body);
  const before = `${t.parent_code || ''}|${t.parent_code ? '' : t.place_id || ''}`;
  const after = `${parent ? parent.code : ''}|${parent ? '' : locationId || ''}`;
  if (before !== after) {
    q.move(t.id, { parentId: parent && parent.id, locationId });
    const loc = !parent && locationId ? q.locations().find((l) => l.id === locationId) : null;
    const note = parent ? `Moved into ${parent.code} · ${parent.name}`
      : loc ? `Moved to ${loc.name}${t.parent_code ? ` (out of ${t.parent_code} · ${t.parent_name})` : ''}`
      : t.parent_code ? `Taken out of ${t.parent_code} · ${t.parent_name}` : 'Location cleared';
    q.addItem(t.id, note, req.user.id);
  }
  res.redirect(`/t/${t.code}`);
});

app.get('/t/:code/edit', needUser, (req, res) =>
  res.send(v.toteForm({ user: req.user, locations: q.locations(), tote: req.tote })));

app.post('/t/:code/edit', needUser, (req, res) => {
  const name = clean(req.body.name, 80) || req.tote.name;
  const locationId = req.tote.parent_id ? null : resolveLocation(req.body);
  const fields = thingFields(req.body);
  // Something with things inside it can't become an asset.
  if (fields.type === 'asset' && q.children(req.tote.id).length) fields.type = req.tote.type;
  q.updateTote(req.tote.id, { name, locationId, ...fields });
  res.redirect(`/t/${req.tote.code}`);
});

app.post('/t/:code/delete', needUser, (req, res) => {
  q.deleteTote(req.tote.id);
  res.redirect('/');
});

// --- labels ----------------------------------------------------------------

app.get('/t/:code/label', wrap(async (req, res) => {
  res.send(v.bigLabel({ tote: req.tote, qrSvg: await qrSvg(req, req.tote.code) }));
}));

app.get('/labels', (req, res) => res.send(v.labelPicker({
  user: req.user, totes: q.totes(), pre: String(req.query.pre || '').split(',').map(normalizeCode).filter(Boolean),
})));

app.get('/labels/sheet', wrap(async (req, res) => {
  const codes = [].concat(req.query.c || []).map(normalizeCode);
  const totes = codes.map((c) => q.tote(c)).filter(Boolean);
  if (!totes.length) return res.redirect('/labels');
  const qrs = {};
  for (const t of totes) qrs[t.code] = await qrSvg(req, t.code);
  res.send(v.sheet({ totes, qrs }));
}));

// --- locations & search ----------------------------------------------------

app.get('/locations', needUser, (req, res) => res.send(v.locations({ user: req.user, locations: q.locations() })));

app.post('/locations', needUser, (req, res) => {
  const name = clean(req.body.name, 60);
  if (name) q.addLocation(name);
  res.redirect('/locations');
});

app.post('/locations/:id', needUser, (req, res) => {
  const name = clean(req.body.name, 60);
  if (name) {
    try { q.renameLocation(Number(req.params.id), name); } catch { /* duplicate name: ignore */ }
  }
  res.redirect('/locations');
});

app.post('/locations/:id/delete', needUser, (req, res) => {
  q.deleteLocation(Number(req.params.id));
  res.redirect('/locations');
});

app.get('/search', (req, res) => {
  const term = clean(req.query.q, 80);
  if (!term) return res.redirect('/');
  res.send(v.search({ user: req.user, q: term, results: q.search(term) }));
});

// --- backup, restore, purge ----------------------------------------------

app.get('/data/backup', needUser, wrap(async (req, res) => {
  const file = path.join(os.tmpdir(), `boxy-${process.pid}-${Date.now()}.db`);
  await backupTo(file);
  const day = new Date().toISOString().slice(0, 10);
  res.download(file, `boxy-backup-${day}.db`, () => fs.rm(file, { force: true }, () => {}));
}));

app.post('/data/restore', needUser,
  express.raw({ type: '*/*', limit: process.env.MAX_RESTORE_SIZE || '200mb' }),
  wrap(async (req, res) => {
    if (!req.body || !req.body.length) return res.status(400).json({ error: 'No file received.' });
    const file = path.join(os.tmpdir(), `boxy-restore-${process.pid}-${Date.now()}.db`);
    fs.writeFileSync(file, req.body);
    try {
      const counts = await restoreFrom(file);
      res.json({ ok: true, ...counts });
    } catch (e) {
      res.status(400).json({ error: e.message || 'Restore failed.' });
    } finally {
      fs.rmSync(file, { force: true });
    }
  }));

app.post('/data/purge', needUser, wrap(async (req, res) => {
  if (String(req.body.confirm || '').trim().toUpperCase() !== 'DELETE') return res.redirect('/?data=1');
  await purge(req.body.users === 'on');
  res.redirect('/');
}));

app.get('/healthz', (req, res) => res.json({ ok: true }));

app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).send('Something went wrong.');
});

function start(port = PORT) {
  return new Promise((resolve, reject) => {
    const server = app.listen(port, () => resolve(server));
    server.on('error', reject);
  });
}

if (require.main === module) {
  start().then(() => console.log(`Boxy listening on :${PORT}${BASE_URL ? ` (QR base ${BASE_URL})` : ''}`));
}

module.exports = { app, start };
