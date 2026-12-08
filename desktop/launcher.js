// Boxy.exe — one Windows program, two ways to run:
//   1. Connect: open an existing Boxy server (e.g. the Docker one) in its own app window.
//   2. Local:   run the whole Boxy server on this PC, no Docker needed.
// Run with --setup to choose again.

const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const pkg = require('../package.json');

const isSea = (() => { try { return require('node:sea').isSea(); } catch { return false; } })();
const exeDir = path.dirname(process.execPath);
const appDir = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), '.local', 'share'), 'Boxy');
const configFile = path.join(appDir, 'config.json');
const LOCAL_PORT = Number(process.env.BOXY_PORT) || 8892;
const NO_WINDOW = process.env.BOXY_NO_WINDOW === '1'; // used by the build's smoke test

fs.mkdirSync(appDir, { recursive: true });

// ---------------------------------------------------------------------------
// config

function readConfig() {
  try { return JSON.parse(fs.readFileSync(configFile, 'utf8')); } catch { return null; }
}
function writeConfig(cfg) {
  fs.writeFileSync(configFile, JSON.stringify(cfg, null, 2));
}

function normalize(raw) {
  let s = String(raw || '').trim().replace(/[\/.,\s]+$/, '');
  while (s.startsWith('http://http')) s = s.slice(7);
  if (!s) return null;
  if (!/^https?:\/\//i.test(s)) s = 'http://' + s;
  try {
    const u = new URL(s);
    if (!u.hostname) return null;
    return u.origin;
  } catch { return null; }
}

async function reachable(url) {
  try {
    const r = await fetch(url + '/healthz', { signal: AbortSignal.timeout(4000) });
    return r.ok;
  } catch { return false; }
}

// ---------------------------------------------------------------------------
// app window (Edge app mode, which every Windows PC has)

function findEdge() {
  const roots = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles, process.env.LOCALAPPDATA].filter(Boolean);
  for (const r of roots) {
    const p = path.join(r, 'Microsoft', 'Edge', 'Application', 'msedge.exe');
    if (fs.existsSync(p)) return p;
  }
  return null;
}

function openWindow(url, { profile = 'window' } = {}) {
  if (NO_WINDOW) return;
  // Browsers only allow the camera on secure pages. Let this window treat the
  // Boxy server as secure so the Scan button works over plain http on the LAN.
  let origin = '';
  try { origin = new URL(url).origin; } catch {}
  const trusted = [...new Set([origin, readConfig()?.server])]
    .filter((o) => o && o.startsWith('http://') && !/^http:\/\/(localhost|127\.0\.0\.1)(:|$)/.test(o))
    .join(',');
  const edge = process.platform === 'win32' ? findEdge() : null;
  if (edge) {
    spawn(edge, [
      `--app=${url}`,
      `--user-data-dir=${path.join(appDir, profile)}`,
      '--window-size=520,900',
      '--no-first-run',
      '--no-default-browser-check',
      ...(trusted ? [`--unsafely-treat-insecure-origin-as-secure=${trusted}`] : []),
    ], { detached: true, stdio: 'ignore' }).unref();
  } else if (process.platform === 'win32') {
    spawn('cmd', ['/c', 'start', '""', url], { detached: true, stdio: 'ignore', windowsVerbatimArguments: true }).unref();
  } else {
    console.log(`Open ${url} in your browser.`);
  }
}

// ---------------------------------------------------------------------------
// local mode: run the Boxy server on this PC

function lanAddress() {
  const skip = /vethernet|virtualbox|vmware|wsl|hyper-v|docker|loopback|tailscale|zerotier/i;
  const candidates = [];
  for (const [name, addrs] of Object.entries(os.networkInterfaces())) {
    for (const a of addrs || []) {
      if (a.family !== 'IPv4' || a.internal) continue;
      candidates.push({ name, address: a.address, score: (skip.test(name) ? 0 : 2) + (/^192\.168\./.test(a.address) ? 1 : 0) });
    }
  }
  candidates.sort((a, b) => b.score - a.score);
  return candidates[0]?.address || '127.0.0.1';
}

function writableDir(dir) {
  try {
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, '.write-test');
    fs.writeFileSync(probe, '');
    fs.rmSync(probe);
    return true;
  } catch { return false; }
}

function loadEmbedded() {
  if (!isSea) return; // running from source: use node_modules as usual
  const sea = require('node:sea');
  // The SQLite engine is native code; unpack it once, then load it.
  const dir = path.join(appDir, `engine-${pkg.version}-${process.versions.modules}`);
  const file = path.join(dir, 'better_sqlite3.node');
  if (!fs.existsSync(file)) {
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(file, Buffer.from(sea.getAsset('better_sqlite3.node')));
  }
  const mod = { exports: {} };
  process.dlopen(mod, file);
  global.__BOXY_SQLITE = mod.exports;
  global.__BOXY_ASSET = (name) => { try { return Buffer.from(sea.getAsset(name)); } catch { return null; } };
}

async function startLocal({ open = true } = {}) {
  const besideExe = path.join(exeDir, 'boxy-data');
  const dataDir = process.env.DATA_DIR || (isSea && writableDir(besideExe) ? besideExe : path.join(appDir, 'data'));
  const ip = lanAddress();
  process.env.DATA_DIR = dataDir;
  process.env.PORT = String(LOCAL_PORT);
  process.env.BASE_URL = process.env.BASE_URL || `http://${ip}:${LOCAL_PORT}`;
  if (!process.env.TZ && Intl.DateTimeFormat().resolvedOptions().timeZone) {
    process.env.TZ = Intl.DateTimeFormat().resolvedOptions().timeZone;
  }

  loadEmbedded();
  const { start } = require('../src/server.js');
  try {
    await start(LOCAL_PORT);
  } catch (e) {
    if (e.code === 'EADDRINUSE') {
      console.log(`\n  Port ${LOCAL_PORT} is already in use. Is Boxy already running?\n`);
      openWindow(`http://localhost:${LOCAL_PORT}`);
      return pause(1);
    }
    throw e;
  }

  const line = '  ' + '-'.repeat(52);
  console.log(`
${line}
   BOXY  v${pkg.version}  is running on this PC
${line}
   On this PC:    http://localhost:${LOCAL_PORT}
   Phones/labels: ${process.env.BASE_URL}
   Data folder:   ${dataDir}

   If Windows asks about network access, click Allow
   so phones on your Wi-Fi can scan labels.

   Keep this window open. Close it to stop Boxy.
${line}
`);
  if (open) openWindow(`http://localhost:${LOCAL_PORT}`);
  return new Promise(() => {}); // keep running
}

// ---------------------------------------------------------------------------
// setup window

function setupPage({ error, server } = {}) {
  const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  return `<!doctype html><html><head><meta charset="utf-8"><title>Boxy setup</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="icon" href="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"><rect x="4" y="4" width="24" height="24" rx="5" fill="#141414"/></svg>')}">
<style>
*{box-sizing:border-box;margin:0;padding:0}
body{font-family:"Segoe UI",Inter,system-ui,sans-serif;color:#141414;background:#fff;padding:36px 28px}
.brand{font-weight:800;display:flex;align-items:center;gap:8px;font-size:15px}
.brand i{width:11px;height:11px;background:#141414;border-radius:2px}
h1{font-size:30px;letter-spacing:-.02em;margin:26px 0 6px}
.muted{color:#8a8a8a;font-size:14px;margin-bottom:24px}
.opt{border:1px solid #e4e4e4;border-radius:16px;padding:18px;margin-bottom:14px}
.opt h2{font-size:17px;margin-bottom:4px}
.opt p{color:#8a8a8a;font-size:13.5px;line-height:1.4;margin-bottom:14px}
input{width:100%;border:1px solid #ddd;border-radius:12px;padding:12px 14px;font:inherit;font-size:15px;outline:0;margin-bottom:10px}
input:focus{border-color:#999}
button{width:100%;border:0;border-radius:12px;padding:14px;font:inherit;font-weight:600;font-size:15px;background:#141414;color:#fff;cursor:pointer}
button.alt{background:#fff;color:#141414;border:1px solid #d6d6d6}
button:disabled{opacity:.5;cursor:default}
.err{color:#c0392b;font-size:13.5px;margin:-4px 0 16px}
#msg{font-size:13.5px;color:#8a8a8a;margin-top:10px;min-height:18px}
</style></head><body>
<div class="brand"><i></i>Boxy</div>
<h1>How do you run Boxy?</h1>
<p class="muted">You can change this later by running Boxy.exe --setup.</p>
${error ? `<p class="err">${esc(error)}</p>` : ''}
<div class="opt">
  <h2>Connect to my Boxy server</h2>
  <p>You already run Boxy somewhere, like in Docker on a home server.</p>
  <input id="server" value="${esc(server || '')}" placeholder="192.168.1.50:8892" autocomplete="off" spellcheck="false">
  <button id="connect">Connect</button>
</div>
<div class="opt">
  <h2>Run Boxy on this PC</h2>
  <p>No server needed. Your totes are saved on this computer, and phones on your Wi-Fi can scan labels while this PC is on.</p>
  <button class="alt" id="local">Run on this PC</button>
</div>
<div id="msg" role="status"></div>
<script>
const msg = document.getElementById('msg');
async function choose(body, btn) {
  document.querySelectorAll('button').forEach(b => b.disabled = true);
  msg.style.color = '#8a8a8a';
  msg.textContent = body.mode === 'remote' ? 'Checking that server…' : 'Starting Boxy…';
  try {
    const r = await fetch('/choose', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json();
    if (!r.ok) throw new Error(j.error);
    msg.textContent = 'Opening Boxy… You can close this window.';
    if (j.opened) { setTimeout(() => window.close(), 400); } else { location.href = j.url; }
  } catch (e) {
    msg.style.color = '#c0392b';
    msg.textContent = e instanceof TypeError
      ? 'Lost contact with Boxy.exe. Is its black window still open? Run Boxy.exe again.'
      : (e.message || 'Something went wrong.');
    document.querySelectorAll('button').forEach(b => b.disabled = false);
  }
}
document.getElementById('connect').onclick = () => choose({ mode: 'remote', server: document.getElementById('server').value });
document.getElementById('server').onkeydown = (e) => { if (e.key === 'Enter') document.getElementById('connect').click(); };
document.getElementById('local').onclick = () => choose({ mode: 'local' });
</script></body></html>`;
}

function runSetup(opts = {}) {
  return new Promise((resolve) => {
    const srv = http.createServer(async (req, res) => {
      const send = (code, obj) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (req.method === 'GET' && req.url === '/') {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(setupPage(opts));
      }
      if (req.method === 'POST' && req.url === '/choose') {
        let raw = '';
        for await (const chunk of req) { raw += chunk; if (raw.length > 4096) break; }
        let body = {};
        try { body = JSON.parse(raw); } catch {}
        if (body.mode === 'remote') {
          const server = normalize(body.server);
          if (!server) return send(400, { error: "That doesn't look like an address." });
          if (!(await reachable(server))) return send(400, { error: `Can't reach Boxy at ${server}. Check the address and that the server is running.` });
          writeConfig({ mode: 'remote', server });
          // Open the real Boxy window (with camera access for this server), then close setup.
          openWindow(server);
          send(200, { url: server, opened: !NO_WINDOW });
          srv.close();
          return resolve('remote');
        }
        if (body.mode === 'local') {
          writeConfig({ mode: 'local' });
          // Start the server before answering, so the window can go straight to it.
          resolve(startLocalAfterSetup(() => {
            openWindow(`http://localhost:${LOCAL_PORT}`);
            send(200, { url: `http://localhost:${LOCAL_PORT}`, opened: !NO_WINDOW });
          }, (e) => send(500, { error: e.message })));
          srv.close();
          return;
        }
        return send(400, { error: 'Pick an option.' });
      }
      res.writeHead(404); res.end();
    });
    srv.listen(0, '127.0.0.1', () => {
      const url = `http://127.0.0.1:${srv.address().port}/`;
      console.log(`\n  Boxy setup is open in a window.\n  Keep this black window open until setup finishes.\n`);
      openWindow(url, { profile: 'setup' });
    });
  });
}

// Used when "Run on this PC" is picked in the setup window: that window is already
// open, so start the server without opening a second one, then let the window go there.
async function startLocalAfterSetup(ok, fail) {
  const running = startLocal({ open: false });
  running.catch(fail);
  try {
    await waitForPort(LOCAL_PORT, 15000);
    ok();
  } catch (e) {
    fail(e);
  }
  return running;
}

function waitForPort(port, ms) {
  const until = Date.now() + ms;
  return new Promise((resolve, reject) => {
    const tryOnce = () => {
      const req = http.get({ host: '127.0.0.1', port, path: '/healthz', timeout: 1000 }, (res) => { res.resume(); resolve(); });
      req.on('error', () => (Date.now() > until ? reject(new Error('Boxy did not start.')) : setTimeout(tryOnce, 250)));
      req.on('timeout', () => req.destroy());
    };
    tryOnce();
  });
}

function pause(code) {
  if (!process.stdin.isTTY) return process.exit(code);
  console.log('Press Enter to close.');
  process.stdin.once('data', () => process.exit(code));
}

// ---------------------------------------------------------------------------
// main

async function main() {
  const forceSetup = process.argv.includes('--setup');
  const forced = process.env.BOXY_MODE; // "local" or "remote", for scripts and tests
  let cfg = readConfig();
  if (forced === 'local') cfg = { mode: 'local' };

  if (!cfg || forceSetup) {
    const mode = await runSetup({ server: cfg?.server });
    if (mode === 'remote') setTimeout(() => process.exit(0), 500);
    return;
  }

  if (cfg.mode === 'remote') {
    if (await reachable(cfg.server)) {
      openWindow(cfg.server);
      return setTimeout(() => process.exit(0), 500);
    }
    const mode = await runSetup({ server: cfg.server, error: `Can't reach your Boxy server at ${cfg.server}.` });
    if (mode === 'remote') setTimeout(() => process.exit(0), 500);
    return;
  }

  return startLocal();
}

main().catch((e) => {
  console.error('\n  Boxy hit a problem:', e && e.stack || e);
  pause(1);
});
