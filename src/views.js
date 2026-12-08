const TZ = process.env.TZ || undefined;
// Changes every time the app starts, so browsers fetch fresh CSS after an update.
const V = Date.now().toString(36);

const esc = (s) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const fmtDate = (iso) =>
  new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric', year: 'numeric' }).format(new Date(iso));
const fmtTime = (iso) =>
  new Intl.DateTimeFormat('en-US', { timeZone: TZ, hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
const fmtShort = (iso) =>
  new Intl.DateTimeFormat('en-US', { timeZone: TZ, month: 'short', day: 'numeric' }).format(new Date(iso));
const yearOf = (d) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, year: 'numeric' }).format(d);
const fmtStamp = (iso) =>
  `${yearOf(new Date(iso)) === yearOf(new Date()) ? fmtShort(iso) : fmtDate(iso)}, ${fmtTime(iso)}`;

function layout({ title, user, body, back }) {
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#ffffff">
<title>${esc(title ? `${title} · Boxy` : 'Boxy')}</title>
<link rel="stylesheet" href="/style.css?v=${V}">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
</head><body>
<main class="wrap">
  <header class="bar">
    ${back ? `<a class="back" href="${esc(back.href)}">← ${esc(back.label)}</a>` : `<a class="brand" href="/"><span></span>Boxy</a>`}
    <div class="bar-right">
      <button type="button" class="scan-btn" id="scan-btn" hidden><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M4 8V5a1 1 0 0 1 1-1h3M16 4h3a1 1 0 0 1 1 1v3M20 16v3a1 1 0 0 1-1 1h-3M8 20H5a1 1 0 0 1-1-1v-3M4 12h16"/></svg>Scan</button>
      ${user ? `<a class="chip" href="/who" title="Switch user">${esc(user.name)}</a>` : `<a class="chip ghost" href="/who">Pick name</a>`}
    </div>
  </header>
  ${body}
</main>
<script src="/scan.js?v=${V}" defer></script>
</body></html>`;
}

function who({ users, next }) {
  const n = next ? `?next=${encodeURIComponent(next)}` : '';
  return layout({
    title: "Who's packing?",
    body: `
    <h1>Who's packing?</h1>
    <p class="muted">Tap your name. No passwords.</p>
    <div class="names">
      ${users.map((u) => `
        <form method="post" action="/who/${u.id}${n}">
          <button class="name"><span class="av">${esc(u.name[0].toUpperCase())}</span>${esc(u.name)}</button>
        </form>`).join('')}
      <form method="post" action="/users${n}" class="name add">
        <span class="av">+</span>
        <input name="name" placeholder="Add a name" maxlength="40" autocomplete="off" required>
        <button class="link">Add</button>
      </form>
    </div>`,
  });
}

function home({ user, totes, locations, q, openData }) {
  const groups = new Map();
  for (const t of totes) {
    const key = t.location_name || 'No location';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  const list = totes.length
    ? [...groups].map(([loc, ts]) => `
      <div class="loc"><span>${esc(loc)}</span><span>${ts.length}</span></div>
      ${ts.map((t) => `
        <a class="tote" href="/t/${t.code}">
          <span class="code">${t.code}</span>
          <span class="tn">${esc(t.name)}</span>
          <span class="tc">${t.item_count}</span>
        </a>`).join('')}`).join('')
    : `<div class="empty">No totes yet.<br>Make your first one below.</div>`;

  return layout({
    title: 'Totes',
    user,
    body: `
    <h1>Totes</h1>
    <p class="muted">${totes.length} tote${totes.length === 1 ? '' : 's'} · ${locations.length} location${locations.length === 1 ? '' : 's'}</p>
    <form class="search" action="/search"><input name="q" value="${esc(q || '')}" placeholder="Find an item or tote…" autocomplete="off"></form>
    ${list}
    <nav class="sub">
      <a href="/locations">Locations</a>
      <a href="/labels">Print labels</a>
      <button type="button" onclick="document.getElementById('data').showModal()">Backup &amp; data</button>
    </nav>
    <a class="fab" href="/totes/new">+ New tote</a>
    ${dataModal(openData)}`,
  });
}

function dataModal(open) {
  return `
    <dialog id="data" class="modal"${open ? ' open' : ''}>
      <div class="modal-head">
        <h2>Backup &amp; data</h2>
        <form method="dialog"><button class="x" aria-label="Close">×</button></form>
      </div>

      <section>
        <h3>Back up</h3>
        <p class="muted">Download everything (totes, items, locations, names) as one file.</p>
        <a class="btn" href="/data/backup">Download backup</a>
      </section>

      <section>
        <h3>Restore</h3>
        <p class="muted">Replace everything here with a backup file. A safety copy of the current data is saved first.</p>
        <label class="file">
          <input type="file" id="restore-file" accept=".db,application/octet-stream">
          <span id="restore-name">Choose a backup file…</span>
        </label>
        <button class="btn ghost" id="restore-btn" type="button" disabled>Restore</button>
        <p class="note" id="restore-msg" role="status"></p>
      </section>

      <section class="danger-zone">
        <h3>Purge</h3>
        <p class="muted">Delete all totes, items and locations. A safety copy is saved first. Printed labels will stop working.</p>
        <form method="post" action="/data/purge" class="stack">
          <label class="row"><input type="checkbox" name="users"> Also remove all names</label>
          <input name="confirm" placeholder="Type DELETE to confirm" autocomplete="off" pattern="[Dd][Ee][Ll][Ee][Tt][Ee]" required>
          <button class="btn red">Purge data</button>
        </form>
      </section>
    </dialog>
    <script>
    (() => {
      const f = document.getElementById('restore-file');
      const b = document.getElementById('restore-btn');
      const m = document.getElementById('restore-msg');
      f.addEventListener('change', () => {
        document.getElementById('restore-name').textContent = f.files[0] ? f.files[0].name : 'Choose a backup file…';
        b.disabled = !f.files[0];
        m.textContent = '';
      });
      b.addEventListener('click', async () => {
        if (!f.files[0]) return;
        if (!confirm('Replace everything in Boxy with this backup?')) return;
        b.disabled = true; m.textContent = 'Restoring…'; m.className = 'note';
        try {
          const r = await fetch('/data/restore', { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: f.files[0] });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) throw new Error(j.error || 'Restore failed.');
          m.textContent = 'Restored ' + j.totes + ' totes and ' + j.items + ' items.';
          setTimeout(() => location.href = '/', 1200);
        } catch (e) {
          m.textContent = e.message; m.className = 'note red'; b.disabled = false;
        }
      });
    })();
    </script>`;
}

function locationOptions(locations, selectedId) {
  return `<option value="">No location</option>` +
    locations.map((l) => `<option value="${l.id}"${l.id === selectedId ? ' selected' : ''}>${esc(l.name)}</option>`).join('') +
    `<option value="__new">+ New location…</option>`;
}

function toteForm({ user, locations, tote }) {
  const editing = !!tote;
  return layout({
    title: editing ? 'Edit tote' : 'New tote',
    user,
    back: editing ? { href: `/t/${tote.code}`, label: `Tote ${tote.code}` } : { href: '/', label: 'Totes' },
    body: `
    <h1>${editing ? 'Edit tote' : 'New tote'}</h1>
    <p class="muted">${editing ? `Code ${tote.code} stays the same, so printed labels keep working.` : 'A short code and QR label are made for you.'}</p>
    <form method="post" action="${editing ? `/t/${tote.code}/edit` : '/totes'}" class="stack">
      <label>Name<input name="name" value="${esc(tote?.name || '')}" placeholder="Christmas Decor" maxlength="80" required autofocus></label>
      <label>Location
        <select name="location_id" onchange="document.getElementById('newloc').hidden = this.value !== '__new'">
          ${locationOptions(locations, tote?.location_id)}
        </select>
      </label>
      <label id="newloc" hidden>New location<input name="new_location" placeholder="Basement" maxlength="60"></label>
      <button class="btn">${editing ? 'Save' : 'Create tote'}</button>
    </form>
    ${editing ? `
    <form method="post" action="/t/${tote.code}/delete" class="danger" onsubmit="return confirm('Delete tote ${tote.code} and everything listed in it?')">
      <button class="link red">Delete this tote</button>
    </form>` : ''}`,
  });
}

function tote({ user, tote, items, qrSvg }) {
  const next = `/t/${tote.code}`;
  return layout({
    title: tote.name,
    user,
    back: { href: '/', label: 'Totes' },
    body: `
    <div class="tote-head">
      <div>
        <div class="kicker">#${tote.code}${tote.location_name ? ` · ${esc(tote.location_name)}` : ''}</div>
        <h1 class="tight">${esc(tote.name)}</h1>
        <p class="muted">${items.length} item${items.length === 1 ? '' : 's'} · updated ${fmtStamp(tote.updated_at).split(',').slice(0, -1).join(',')}</p>
      </div>
      <a class="mini-qr" href="/t/${tote.code}/label" title="Print label">${qrSvg}</a>
    </div>
    ${user ? `
    <form method="post" action="/t/${tote.code}/items" class="add-item">
      <input name="name" placeholder="Add an item…" maxlength="120" autocomplete="off" required autofocus>
      <button>Add</button>
    </form>` : `
    <a class="add-item prompt" href="/who?next=${encodeURIComponent(next)}">Pick your name to add items →</a>`}
    <ul class="items">
      ${items.map((i) => `
      <li>
        <b>${esc(i.name)}</b>
        <i>${fmtStamp(i.added_at)}${i.user_name ? `<br>${esc(i.user_name)}` : ''}</i>
        ${user ? `<form method="post" action="/t/${tote.code}/items/${i.id}/delete"><button class="x" title="Remove">×</button></form>` : ''}
      </li>`).join('')}
    </ul>
    ${items.length ? '' : `<div class="empty">Nothing in here yet.</div>`}
    <nav class="sub">
      <a href="/t/${tote.code}/label">Print label</a>
      ${user ? `<a href="/t/${tote.code}/edit">Edit tote</a>` : ''}
    </nav>`,
  });
}

function locations({ user, locations }) {
  return layout({
    title: 'Locations',
    user,
    back: { href: '/', label: 'Totes' },
    body: `
    <h1>Locations</h1>
    <p class="muted">Where your totes live.</p>
    <ul class="rows">
      ${locations.map((l) => `
      <li>
        <form method="post" action="/locations/${l.id}" class="inline">
          <input name="name" value="${esc(l.name)}" maxlength="60" required>
          <span class="tc">${l.tote_count}</span>
          <button class="link">Save</button>
        </form>
        ${l.tote_count === 0 ? `<form method="post" action="/locations/${l.id}/delete"><button class="x" title="Delete">×</button></form>` : ''}
      </li>`).join('')}
    </ul>
    <form method="post" action="/locations" class="add-item">
      <input name="name" placeholder="New location…" maxlength="60" autocomplete="off" required>
      <button>Add</button>
    </form>`,
  });
}

function search({ user, q, results }) {
  return layout({
    title: 'Search',
    user,
    back: { href: '/', label: 'Totes' },
    body: `
    <form class="search" action="/search"><input name="q" value="${esc(q)}" placeholder="Find an item or tote…" autocomplete="off" autofocus></form>
    <p class="muted">${results.length} result${results.length === 1 ? '' : 's'}</p>
    ${results.map((r) => `
      <a class="tote" href="/t/${r.code}">
        <span class="code">${r.code}</span>
        <span class="tn">${r.item_name ? `${esc(r.item_name)}<small>in ${esc(r.tote_name)}</small>` : esc(r.tote_name)}</span>
        <span class="tc">${esc(r.location_name || '')}</span>
      </a>`).join('')}`,
  });
}

function labelPicker({ user, totes }) {
  return layout({
    title: 'Print labels',
    user,
    back: { href: '/', label: 'Totes' },
    body: `
    <h1>Print labels</h1>
    <p class="muted">Pick totes for a letter sheet of 6. Or print one big label from any tote's page.</p>
    <form action="/labels/sheet" class="stack">
      <div class="checks">
        ${totes.map((t) => `
        <label class="tote check">
          <input type="checkbox" name="c" value="${t.code}">
          <span class="code">${t.code}</span>
          <span class="tn">${esc(t.name)}</span>
          <span class="tc">${esc(t.location_name || '')}</span>
        </label>`).join('')}
      </div>
      ${totes.length ? `<button class="btn">Make sheet</button>` : `<div class="empty">No totes yet.</div>`}
    </form>`,
  });
}

function printPage({ title, body, back }) {
  return `<!doctype html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)} · Boxy</title>
<link rel="stylesheet" href="/print.css?v=${V}">
</head><body>
<div class="toolbar">
  <a href="${esc(back)}">← Back</a>
  <button onclick="window.BoxyApp ? BoxyApp.print() : window.print()">Print</button>
</div>
${body}
</body></html>`;
}

function bigLabel({ tote, qrSvg }) {
  return printPage({
    title: `Label ${tote.code}`,
    back: `/t/${tote.code}`,
    body: `
    <section class="page single">
      <div class="big">
        <div class="qr">${qrSvg}</div>
        <div class="code">${tote.code}</div>
        <div class="name">${esc(tote.name)}</div>
        ${tote.location_name ? `<div class="where">${esc(tote.location_name)}</div>` : ''}
      </div>
    </section>`,
  });
}

function sheet({ totes, qrs }) {
  const pages = [];
  for (let i = 0; i < totes.length; i += 6) pages.push(totes.slice(i, i + 6));
  return printPage({
    title: 'Label sheet',
    back: '/labels',
    body: pages.map((p) => `
    <section class="page grid">
      ${p.map((t) => `
      <div class="cell">
        <div class="qr">${qrs[t.code]}</div>
        <div class="code">${t.code}</div>
        <div class="name">${esc(t.name)}</div>
      </div>`).join('')}
    </section>`).join(''),
  });
}

function notFound({ user, code }) {
  return layout({
    title: 'Not found',
    user,
    back: { href: '/', label: 'Totes' },
    body: `<h1>No tote ${esc(code || '')}</h1><p class="muted">That code isn't in this Boxy. It may have been deleted.</p>`,
  });
}

module.exports = { who, home, toteForm, tote, locations, search, labelPicker, bigLabel, sheet, notFound };
