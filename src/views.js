const { TYPES, typeOf } = require('./types');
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

const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const subline = (t) => {
  const label = typeOf(t.type).label;
  const bits = [t.type === 'asset' && (t.brand || t.model) ? `${label} · ${esc(t.brand || t.model)}` : label];
  if (t.parent_name) bits.push(`in ${esc(t.parent_name)}`);
  return bits.join(' · ');
};
const countLabel = (t) => (t.type === 'asset' ? plural(t.item_count, 'note', 'notes') : String(t.item_count));
const badge = (t) => `<span class="code${t.type === 'asset' ? ' asset' : ''}">${t.code}</span>`;

function home({ user, totes, locations, q, openData, type, counts }) {
  const groups = new Map();
  for (const t of totes) {
    const key = t.location_name || 'No location';
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(t);
  }
  const total = counts.reduce((n, c) => n + c.n, 0);
  const has = new Set(counts.map((c) => c.type));
  const chips = [`<a class="f${!type ? ' on' : ''}" href="/">All</a>`]
    .concat(Object.entries(TYPES).filter(([k]) => has.has(k) || k === type)
      .map(([k, t]) => `<a class="f${type === k ? ' on' : ''}" href="/?type=${k}">${t.plural}</a>`));
  const list = totes.length
    ? [...groups].map(([loc, ts]) => `
      <div class="loc"><span>${esc(loc)}</span><span>${ts.length}</span></div>
      ${ts.map((t) => `
        <a class="tote" href="/t/${t.code}">
          ${badge(t)}
          <span class="tn">${esc(t.name)}<small>${subline(t)}</small></span>
          <span class="tc">${countLabel(t)}</span>
        </a>`).join('')}`).join('')
    : total
      ? `<div class="empty">No ${esc(typeOf(type).plural.toLowerCase())} yet.</div>`
      : `<div class="empty">Nothing here yet.<br>Add your first tote, bin or asset below.</div>`;

  return layout({
    title: 'Storage',
    user,
    body: `
    <h1>Storage</h1>
    <p class="muted">${plural(total, 'thing', 'things')} · ${plural(locations.length, 'location', 'locations')}</p>
    <form class="search" action="/search"><input name="q" value="${esc(q || '')}" placeholder="Find an item, tote or asset…" autocomplete="off"></form>
    ${has.size > 1 || type ? `<nav class="filters">${chips.join('')}</nav>` : ''}
    ${list}
    <nav class="sub">
      <a href="/locations">Locations</a>
      <a href="/labels">Print labels</a>
      <button type="button" onclick="document.getElementById('data').showModal()">Backup &amp; data</button>
    </nav>
    <a class="fab" href="/totes/new${type ? `?type=${type}` : ''}">+ Add</a>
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

function toteForm({ user, locations, tote, type }) {
  const editing = !!tote;
  const current = tote?.type || type || 'tote';
  const t = typeOf(current);
  const tiles = Object.entries(TYPES).map(([k, ty]) => `
        <label class="ty">
          <input type="radio" name="type" value="${k}"${k === current ? ' checked' : ''}>
          <span>${ty.icon}<b>${ty.label}</b></span>
        </label>`).join('');
  return layout({
    title: editing ? `Edit ${t.label.toLowerCase()}` : 'Add',
    user,
    back: editing ? { href: `/t/${tote.code}`, label: `${t.label} ${tote.code}` } : { href: '/', label: 'Storage' },
    body: `
    <h1>${editing ? `Edit ${esc(t.label.toLowerCase())}` : 'Add'}</h1>
    <p class="muted">${editing ? `Code ${tote.code} stays the same, so printed labels keep working.` : 'Pick what it is. It gets a code and a label.'}</p>
    <form method="post" action="${editing ? `/t/${tote.code}/edit` : '/totes'}" class="stack" id="thing-form">
      <div class="field"><span class="flabel">Type</span><div class="types">${tiles}</div></div>
      <label>Name<input name="name" value="${esc(tote?.name || '')}" placeholder="Christmas Decor" maxlength="80" required${editing ? '' : ' autofocus'}></label>
      <div class="asset-only two">
        <label>Brand<input name="brand" value="${esc(tote?.brand || '')}" placeholder="Lenovo" maxlength="60"></label>
        <label>Model<input name="model" value="${esc(tote?.model || '')}" placeholder="T460" maxlength="60"></label>
      </div>
      <label class="asset-only">Serial number<input name="serial" value="${esc(tote?.serial || '')}" maxlength="80" autocapitalize="characters" spellcheck="false"></label>
      ${tote?.parent_code ? `
      <div class="field"><span class="flabel">Location</span>
        <span class="hint">Inside ${tote.parent_code} · ${esc(tote.parent_name)}${tote.location_name ? ` (${esc(tote.location_name)})` : ''}. <a class="ul" href="/t/${tote.code}/move">Move it</a> to change.</span>
      </div>` : `
      <label>Location
        <select name="location_id" onchange="document.getElementById('newloc').hidden = this.value !== '__new'">
          ${locationOptions(locations, tote?.location_id)}
        </select>
      </label>
      <label id="newloc" hidden>New location<input name="new_location" placeholder="Basement" maxlength="60"></label>`}
      ${editing ? '' : `
      <div class="field not-asset">
        <span class="flabel strong">Adding several <span class="tplural">${esc(t.plural.toLowerCase())}</span>?</span>
        <span class="hint">Make several at once, each with its own code and label. They're numbered 1, 2, 3…</span>
        <input class="qty" name="qty" type="number" min="1" max="50" value="1" inputmode="numeric">
      </div>`}
      <button class="btn" id="submit">${editing ? 'Save' : `Create ${esc(t.label.toLowerCase())}`}</button>
    </form>
    ${editing ? `
    <form method="post" action="/t/${tote.code}/delete" class="danger" onsubmit="return confirm('Delete ${esc(t.label.toLowerCase())} ${tote.code} and everything listed in it?')">
      <button class="link red">Delete this ${esc(t.label.toLowerCase())}</button>
    </form>` : ''}
    <script>
    (() => {
      const TYPES = ${JSON.stringify(Object.fromEntries(Object.entries(TYPES).map(([k, v]) => [k, { label: v.label, plural: v.plural }])))};
      const form = document.getElementById('thing-form');
      const editing = ${editing ? 'true' : 'false'};
      const sync = () => {
        const k = form.querySelector('input[name=type]:checked').value;
        const isAsset = k === 'asset';
        form.querySelectorAll('.asset-only').forEach((el) => el.hidden = !isAsset);
        form.querySelectorAll('.not-asset').forEach((el) => el.hidden = isAsset);
        const p = form.querySelector('.tplural'); if (p) p.textContent = TYPES[k].plural.toLowerCase();
        if (!editing) {
          const n = +(form.qty && form.qty.value) || 1;
          document.getElementById('submit').textContent = 'Create ' + (n > 1 && !isAsset ? n + ' ' + TYPES[k].plural.toLowerCase() : TYPES[k].label.toLowerCase());
        }
      };
      form.addEventListener('change', sync);
      form.addEventListener('input', sync);
      sync();
    })();
    </script>`,
  });
}

function tote({ user, tote, items, qrSvg, children = [] }) {
  const next = `/t/${tote.code}`;
  const t = typeOf(tote.type);
  const isAsset = tote.type === 'asset';
  const noun = isAsset ? ['note', 'notes'] : ['item', 'items'];
  const details = isAsset ? `
    <div class="card">
      ${tote.brand ? `<div class="kv"><span>Brand</span><b>${esc(tote.brand)}</b></div>` : ''}
      ${tote.model ? `<div class="kv"><span>Model</span><b>${esc(tote.model)}</b></div>` : ''}
      ${tote.serial ? `<div class="kv"><span>Serial</span><b class="mono">${esc(tote.serial)}</b></div>` : ''}
      <div class="kv"><span>Added</span><b>${fmtStamp(tote.created_at).split(',').slice(0, -1).join(',')}</b></div>
    </div>
    <div class="sec">Notes</div>` : '';
  const inside = tote.parent_code ? `
    <a class="inside" href="/t/${tote.parent_code}">
      ${typeOf(tote.parent_type).icon}
      <span class="in-main"><span class="in-lab">Inside</span><span class="in-v">${tote.parent_code} · ${esc(tote.parent_name)}</span></span>
      ${tote.location_name ? `<span class="in-go">${esc(tote.location_name)} →</span>` : '<span class="in-go">→</span>'}
    </a>` : '';
  const moveBtn = user ? `<a class="btn ghost move-btn" href="/t/${tote.code}/move">Move…</a>` : '';
  const kids = children.length ? `
    <div class="sec">Inside this ${esc(t.label.toLowerCase())}</div>
    ${children.map((c) => `
      <a class="tote" href="/t/${c.code}">
        ${badge(c)}
        <span class="tn">${esc(c.name)}<small>${subline({ ...c, parent_name: null })}</small></span>
        <span class="tc">›</span>
      </a>`).join('')}
    <div class="sec">${isAsset ? 'Notes' : 'Items'}</div>` : '';
  return layout({
    title: tote.name,
    user,
    back: { href: '/', label: 'Storage' },
    body: `
    <div class="tote-head">
      <div>
        <div class="kicker">#${tote.code}${tote.location_name ? ` · ${esc(tote.location_name)}` : ''} · ${t.label}</div>
        <h1 class="tight">${esc(tote.name)}</h1>
        ${isAsset ? '' : `<p class="muted">${plural(items.length, ...noun)}${children.length ? ` · ${plural(children.length, 'thing', 'things')} inside` : ''} · updated ${fmtStamp(tote.updated_at).split(',').slice(0, -1).join(',')}</p>`}
      </div>
      <a class="mini-qr" href="/t/${tote.code}/label" title="Print label">${qrSvg}</a>
    </div>
    ${inside}
    ${isAsset ? moveBtn : ''}
    ${details}
    ${kids}
    ${user ? `
    <form method="post" action="/t/${tote.code}/items" class="add-item">
      <input name="name" placeholder="${isAsset ? 'Add a note…' : 'Add an item…'}" maxlength="${isAsset ? 300 : 120}" autocomplete="off" required${isAsset ? '' : ' autofocus'}>
      <button>Add</button>
    </form>` : `
    <a class="add-item prompt" href="/who?next=${encodeURIComponent(next)}">Pick your name to add ${noun[1]} →</a>`}
    <ul class="items">
      ${items.map((i) => `
      <li>
        <b>${esc(i.name)}</b>
        <i>${fmtStamp(i.added_at)}${i.user_name ? `<br>${esc(i.user_name)}` : ''}</i>
        ${user ? `<form method="post" action="/t/${tote.code}/items/${i.id}/delete"><button class="x" title="Remove">×</button></form>` : ''}
      </li>`).join('')}
    </ul>
    ${items.length ? '' : `<div class="empty">${isAsset ? 'No notes yet.' : 'Nothing in here yet.'}</div>`}
    <nav class="sub">
      <a href="/t/${tote.code}/label">Print label</a>
      ${user && !isAsset ? `<a href="/t/${tote.code}/move">Move</a>` : ''}
      ${user ? `<a href="/t/${tote.code}/edit">Edit ${esc(t.label.toLowerCase())}</a>` : ''}
    </nav>`,
  });
}

function movePage({ user, tote, parents, locations, error }) {
  const t = typeOf(tote.type);
  const opts = parents.map((p) => `<option value="${p.code}"${p.code === tote.parent_code ? ' selected' : ''}>${p.code} · ${esc(p.name)} (${esc(typeOf(p.type).label)}${p.location_name ? `, ${esc(p.location_name)}` : ''})</option>`).join('');
  return layout({
    title: `Move ${tote.name}`,
    user,
    back: { href: `/t/${tote.code}`, label: tote.name },
    body: `
    <h1>Move</h1>
    <p class="muted">Where is the ${esc(tote.name)} now?</p>
    ${error ? `<p class="note red">${esc(error)}</p>` : ''}
    <form method="post" action="/t/${tote.code}/move" class="stack" id="move-form">
      <button type="button" class="btn" id="scan-dest" hidden>Scan the tote, bin or box</button>
      <label>Inside
        <select name="parent" id="parent">
          <option value="">Not inside anything</option>
          ${opts}
        </select>
      </label>
      <div id="where">
        <label>Location
          <select name="location_id" onchange="document.getElementById('newloc').hidden = this.value !== '__new'">
            ${locationOptions(locations, tote.parent_code ? null : tote.place_id)}
          </select>
        </label>
        <label id="newloc" hidden>New location<input name="new_location" placeholder="Basement" maxlength="60"></label>
      </div>
      <button class="btn">Save</button>
    </form>
    <script>
    (() => {
      const form = document.getElementById('move-form');
      const parent = document.getElementById('parent');
      const sync = () => { document.getElementById('where').hidden = !!parent.value; };
      parent.addEventListener('change', sync); sync();
      const scanBtn = document.getElementById('scan-dest');
      const ready = () => {
        if (!window.BoxyScan || !window.BoxyScan.available) return;
        scanBtn.hidden = false;
        scanBtn.onclick = () => window.BoxyScan.scan((code) => {
          const input = document.createElement('input');
          input.type = 'hidden'; input.name = 'scanned'; input.value = code;
          form.appendChild(input);
          form.submit();
        }, 'Scan where it\\'s going');
      };
      if (document.readyState === 'complete') ready(); else window.addEventListener('load', ready);
    })();
    </script>`,
  });
}

function locations({ user, locations }) {
  return layout({
    title: 'Locations',
    user,
    back: { href: '/', label: 'Storage' },
    body: `
    <h1>Locations</h1>
    <p class="muted">Where your things live.</p>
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
    back: { href: '/', label: 'Storage' },
    body: `
    <form class="search" action="/search"><input name="q" value="${esc(q)}" placeholder="Find an item, tote or asset…" autocomplete="off" autofocus></form>
    <p class="muted">${results.length} result${results.length === 1 ? '' : 's'}</p>
    ${results.map((r) => `
      <a class="tote" href="/t/${r.code}">
        ${badge(r)}
        <span class="tn">${r.item_name ? `${esc(r.item_name)}<small>in ${esc(r.tote_name)}</small>` : `${esc(r.tote_name)}<small>${typeOf(r.type).label}</small>`}</span>
        <span class="tc">${esc(r.location_name || '')}</span>
      </a>`).join('')}`,
  });
}

function labelPicker({ user, totes, pre = [] }) {
  const picked = new Set(pre);
  return layout({
    title: 'Print labels',
    user,
    back: { href: '/', label: 'Storage' },
    body: `
    <h1>Print labels</h1>
    <p class="muted">Pick what to print on a letter sheet of 6. Or print one big label from any page.</p>
    <form action="/labels/sheet" class="stack">
      <div class="checks">
        ${totes.map((t) => `
        <label class="tote check">
          <input type="checkbox" name="c" value="${t.code}"${picked.has(t.code) ? ' checked' : ''}>
          ${badge(t)}
          <span class="tn">${esc(t.name)}<small>${subline(t)}</small></span>
          <span class="tc">${esc(t.location_name || '')}</span>
        </label>`).join('')}
      </div>
      ${totes.length ? `<button class="btn">Make sheet</button>` : `<div class="empty">Nothing to label yet.</div>`}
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
        <div class="where">${[tote.location_name, typeOf(tote.type).label].filter(Boolean).map(esc).join(' · ')}</div>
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
    back: { href: '/', label: 'Storage' },
    body: `<h1>Nothing at ${esc(code || '')}</h1><p class="muted">That code isn't in this Boxy. It may have been deleted.</p>`,
  });
}

module.exports = { who, home, toteForm, tote, movePage, locations, search, labelPicker, bigLabel, sheet, notFound };
