const path = require('path');
const fs = require('fs');
const crypto = require('crypto');
const Database = require('better-sqlite3');

const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(DATA_DIR, { recursive: true });

// Boxy.exe hands us the SQLite engine it unpacked; otherwise load it normally.
const dbOptions = (extra = {}) => (global.__BOXY_SQLITE ? { nativeBinding: global.__BOXY_SQLITE, ...extra } : extra);

const db = new Database(path.join(DATA_DIR, 'boxy.db'), dbOptions());
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS locations (
    id INTEGER PRIMARY KEY,
    name TEXT NOT NULL UNIQUE COLLATE NOCASE,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS totes (
    id INTEGER PRIMARY KEY,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    location_id INTEGER REFERENCES locations(id) ON DELETE SET NULL,
    created_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS items (
    id INTEGER PRIMARY KEY,
    tote_id INTEGER NOT NULL REFERENCES totes(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    added_by INTEGER REFERENCES users(id) ON DELETE SET NULL,
    added_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_items_tote ON items(tote_id);
`);

// v0.2.0: every tote became a "thing" with a type; assets also get brand/model/serial.
const toteCols = db.prepare('PRAGMA table_info(totes)').all().map((c) => c.name);
for (const [col, def] of [
  ['type', "TEXT NOT NULL DEFAULT 'tote'"],
  ['brand', 'TEXT'],
  ['model', 'TEXT'],
  ['serial', 'TEXT'],
  // v0.3.0: a thing can sit inside another (an asset in a tote, shelf bins in a container)
  ['parent_id', 'INTEGER REFERENCES totes(id) ON DELETE SET NULL'],
]) {
  if (!toteCols.includes(col)) db.exec(`ALTER TABLE totes ADD COLUMN ${col} ${def}`);
}

const TYPES = ['tote', 'bin', 'shelf_bin', 'box', 'container', 'asset'];
const cleanType = (t) => (TYPES.includes(t) ? t : 'tote');

const now = () => new Date().toISOString();

// Every thing with its effective location: things inside another thing take the
// location of the outermost one, so moving a tote moves everything in it.
const WITH_PLACE = `
  WITH RECURSIVE up(id, cur, depth) AS (
    SELECT id, id, 0 FROM totes
    UNION ALL
    SELECT up.id, t.parent_id, up.depth + 1 FROM up JOIN totes t ON t.id = up.cur
    WHERE t.parent_id IS NOT NULL AND up.depth < 25
  ),
  root AS (SELECT id, cur AS root_id FROM up u WHERE depth = (SELECT MAX(depth) FROM up u2 WHERE u2.id = u.id)),
  placed AS (
    SELECT t.*, r.location_id AS place_id, l.name AS location_name,
           p.code AS parent_code, p.name AS parent_name, p.type AS parent_type,
           (SELECT COUNT(*) FROM items i WHERE i.tote_id = t.id) AS item_count,
           (SELECT COUNT(*) FROM totes c WHERE c.parent_id = t.id) AS child_count
    FROM totes t
    JOIN root ON root.id = t.id
    JOIN totes r ON r.id = root.root_id
    LEFT JOIN locations l ON l.id = r.location_id
    LEFT JOIN totes p ON p.id = t.parent_id
  )`;

// Crockford base32 minus easily-confused characters: no I, L, O, U.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
const CODE_LEN = 4;

function normalizeCode(input) {
  return String(input || '')
    .toUpperCase()
    .replace(/O/g, '0')
    .replace(/[IL]/g, '1')
    .replace(/[^0-9A-Z]/g, '');
}

function newCode() {
  for (let attempt = 0; attempt < 50; attempt++) {
    let code = '';
    const bytes = crypto.randomBytes(CODE_LEN);
    for (let i = 0; i < CODE_LEN; i++) code += ALPHABET[bytes[i] % 32];
    if (!db.prepare('SELECT 1 FROM totes WHERE code = ?').get(code)) return code;
  }
  throw new Error('Could not generate a unique tote code');
}

const q = {
  users: () => db.prepare('SELECT * FROM users ORDER BY name').all(),
  user: (id) => db.prepare('SELECT * FROM users WHERE id = ?').get(id),
  addUser: (name) =>
    db.prepare('INSERT INTO users (name, created_at) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET name = name RETURNING *').get(name, now()),
  deleteUser: (id) => db.prepare('DELETE FROM users WHERE id = ?').run(id),

  locations: () =>
    db.prepare(`${WITH_PLACE}
                SELECT l.*, (SELECT COUNT(*) FROM placed p WHERE p.place_id = l.id) AS tote_count
                FROM locations l ORDER BY l.name`).all(),
  addLocation: (name) =>
    db.prepare('INSERT INTO locations (name, created_at) VALUES (?, ?) ON CONFLICT(name) DO UPDATE SET name = name RETURNING *').get(name, now()),
  renameLocation: (id, name) => db.prepare('UPDATE locations SET name = ? WHERE id = ?').run(name, id),
  deleteLocation: (id) => db.prepare('DELETE FROM locations WHERE id = ?').run(id),

  totes: (type) =>
    db.prepare(`${WITH_PLACE}
                SELECT * FROM placed WHERE (? IS NULL OR type = ?)
                ORDER BY location_name IS NULL, location_name, name`).all(type || null, type || null),
  typeCounts: () => db.prepare('SELECT type, COUNT(*) AS n FROM totes GROUP BY type').all(),
  tote: (code) => db.prepare(`${WITH_PLACE} SELECT * FROM placed WHERE code = ?`).get(code),
  children: (id) => db.prepare(`${WITH_PLACE} SELECT * FROM placed WHERE parent_id = ? ORDER BY type = 'asset' DESC, name`).all(id),

  // Things that can hold `id`: not assets, not itself, not anything already inside it.
  possibleParents: (id) =>
    db.prepare(`${WITH_PLACE},
                inside(id) AS (SELECT id FROM totes WHERE parent_id = ? UNION SELECT t.id FROM totes t JOIN inside ON t.parent_id = inside.id)
                SELECT * FROM placed WHERE type != 'asset' AND id != ? AND id NOT IN (SELECT id FROM inside)
                ORDER BY location_name IS NULL, location_name, name`).all(id, id),

  move: (id, { parentId, locationId }) =>
    db.prepare('UPDATE totes SET parent_id = ?, location_id = ?, updated_at = ? WHERE id = ?')
      .run(parentId || null, parentId ? null : locationId || null, now(), id),
  addTote: ({ name, type, locationId, userId, brand, model, serial }) => {
    const ts = now();
    const t = cleanType(type);
    const a = t === 'asset';
    return db.prepare(`INSERT INTO totes (code, name, type, brand, model, serial, location_id, created_by, created_at, updated_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`)
      .get(newCode(), name, t, a ? brand || null : null, a ? model || null : null, a ? serial || null : null,
        locationId || null, userId || null, ts, ts);
  },
  updateTote: (id, { name, type, locationId, brand, model, serial }) => {
    const t = cleanType(type);
    const a = t === 'asset';
    return db.prepare('UPDATE totes SET name = ?, type = ?, brand = ?, model = ?, serial = ?, location_id = ?, updated_at = ? WHERE id = ?')
      .run(name, t, a ? brand || null : null, a ? model || null : null, a ? serial || null : null, locationId || null, now(), id);
  },
  touchTote: (id) => db.prepare('UPDATE totes SET updated_at = ? WHERE id = ?').run(now(), id),
  // Deleting a container leaves what was inside it where the container was.
  deleteTote: (id) => db.transaction(() => {
    const gone = db.prepare(`${WITH_PLACE} SELECT parent_id, place_id FROM placed WHERE id = ?`).get(id);
    if (gone) {
      db.prepare('UPDATE totes SET parent_id = ?, location_id = ? WHERE parent_id = ?')
        .run(gone.parent_id, gone.parent_id ? null : gone.place_id, id);
    }
    db.prepare('DELETE FROM totes WHERE id = ?').run(id);
  })(),

  items: (toteId) =>
    db.prepare(`SELECT i.*, u.name AS user_name FROM items i
                LEFT JOIN users u ON u.id = i.added_by
                WHERE i.tote_id = ? ORDER BY i.added_at DESC, i.id DESC`).all(toteId),
  addItem: (toteId, name, userId) =>
    db.prepare('INSERT INTO items (tote_id, name, added_by, added_at) VALUES (?, ?, ?, ?)').run(toteId, name, userId || null, now()),
  deleteItem: (id, toteId) => db.prepare('DELETE FROM items WHERE id = ? AND tote_id = ?').run(id, toteId),

  search: (term) => {
    const like = `%${term.replace(/[%_\\]/g, (c) => '\\' + c)}%`;
    return db.prepare(`SELECT i.name AS item_name, t.code, t.name AS tote_name, t.type, l.name AS location_name
                       FROM items i JOIN totes t ON t.id = i.tote_id
                       LEFT JOIN locations l ON l.id = t.location_id
                       WHERE i.name LIKE ? ESCAPE '\\'
                       UNION ALL
                       SELECT NULL, t.code, t.name, t.type, l.name FROM totes t
                       LEFT JOIN locations l ON l.id = t.location_id
                       WHERE t.name LIKE ? ESCAPE '\\' OR t.code = ?
                          OR t.brand LIKE ? ESCAPE '\\' OR t.model LIKE ? ESCAPE '\\' OR t.serial LIKE ? ESCAPE '\\'
                       LIMIT 100`).all(like, like, normalizeCode(term), like, like, like);
  },
};

// --- backup, restore, purge ------------------------------------------------

const BACKUP_DIR = path.join(DATA_DIR, 'backups');
const COLS = {
  users: 'id, name, created_at',
  locations: 'id, name, created_at',
  totes: 'id, code, name, location_id, created_by, created_at, updated_at',
  // added in v0.2.0; optional in older backups
  totes_v2: 'type, brand, model, serial, parent_id',
  items: 'id, tote_id, name, added_by, added_at',
};

const stamp = () => new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19);

async function backupTo(file) {
  await db.backup(file);
  return file;
}

// Keep a safety copy before anything destructive. Keeps the newest 10.
async function safetyCopy(reason) {
  fs.mkdirSync(BACKUP_DIR, { recursive: true });
  const file = path.join(BACKUP_DIR, `before-${reason}-${stamp()}.db`);
  await backupTo(file);
  const old = fs.readdirSync(BACKUP_DIR).filter((f) => f.endsWith('.db')).sort().reverse().slice(10);
  for (const f of old) fs.rmSync(path.join(BACKUP_DIR, f), { force: true });
  return file;
}

function validateBackup(file) {
  const head = Buffer.alloc(16);
  const fd = fs.openSync(file, 'r');
  fs.readSync(fd, head, 0, 16, 0);
  fs.closeSync(fd);
  if (head.toString('latin1') !== 'SQLite format 3\0') throw new Error("That file isn't a Boxy backup.");
  const check = new Database(file, dbOptions({ readonly: true, fileMustExist: true }));
  try {
    for (const [table, cols] of Object.entries(COLS)) {
      if (table === 'totes_v2') continue;
      check.prepare(`SELECT ${cols} FROM ${table} LIMIT 1`).all();
    }
    return {
      totes: check.prepare('SELECT COUNT(*) AS n FROM totes').get().n,
      items: check.prepare('SELECT COUNT(*) AS n FROM items').get().n,
    };
  } catch {
    throw new Error("That file isn't a Boxy backup.");
  } finally {
    check.close();
  }
}

function wipe(includeUsers) {
  db.exec('DELETE FROM items; DELETE FROM totes; DELETE FROM locations;');
  if (includeUsers) db.exec('DELETE FROM users;');
}

async function restoreFrom(file) {
  const counts = validateBackup(file);
  await safetyCopy('restore');
  db.prepare('ATTACH DATABASE ? AS r').run(file);
  try {
    db.transaction(() => {
      wipe(true);
      const backupToteCols = db.prepare('PRAGMA r.table_info(totes)').all().map((c) => c.name);
      for (const [table, base] of Object.entries(COLS)) {
        if (table === 'totes_v2') continue;
        let cols = base;
        if (table === 'totes') {
          const extra = COLS.totes_v2.split(', ').filter((c) => backupToteCols.includes(c));
          if (extra.length) cols += ', ' + extra.join(', ');
        }
        db.exec(`INSERT INTO main.${table} (${cols}) SELECT ${cols} FROM r.${table}`);
      }
    })();
  } finally {
    db.exec('DETACH DATABASE r');
  }
  return counts;
}

async function purge(includeUsers) {
  await safetyCopy('purge');
  db.transaction(() => wipe(includeUsers))();
}

module.exports = { db, q, normalizeCode, backupTo, restoreFrom, purge, DATA_DIR, TYPES };
