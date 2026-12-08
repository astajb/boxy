// Boxy camera scanner: a "Scan" button that reads tote labels with the camera.
// Shown only where the browser allows camera access (localhost, HTTPS, or Boxy.exe).
(() => {
  const btn = document.getElementById('scan-btn');
  const inAndroidApp = /BoxyApp\//.test(navigator.userAgent); // has its own native scanner
  const canUseCamera = !!(window.isSecureContext && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  let onFound = null; // what to do with a scanned code; default opens it

  // Other pages (like Move) can ask for a scan: BoxyScan.scan(code => ...).
  window.BoxyScan = {
    available: (inAndroidApp && !!(window.BoxyApp && window.BoxyApp.scan)) || canUseCamera,
    scan(cb, title) {
      if (inAndroidApp && window.BoxyApp && window.BoxyApp.scan) {
        window.__boxyScanResult = (code) => { window.__boxyScanResult = null; cb(code); };
        window.BoxyApp.scan();
        return;
      }
      if (canUseCamera) open(cb, title);
    },
  };

  if (inAndroidApp || !canUseCamera) return;
  if (btn) btn.hidden = false;

  let stream, raf, detector, overlay, video, canvas, ctx, cameras = [], camIndex = 0;

  const codeFrom = (text) => {
    const m = String(text).match(/\/t\/([0-9A-Za-z]{4})(?![0-9A-Za-z])/);
    if (m) return m[1].toUpperCase();
    const t = String(text).trim();
    return /^[0-9A-Za-z]{4}$/.test(t) ? t.toUpperCase() : null;
  };

  function loadJsQR() {
    if (window.jsQR) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = '/vendor/jsQR.js';
      s.onload = resolve;
      s.onerror = () => reject(new Error('Could not load the QR reader.'));
      document.head.appendChild(s);
    });
  }

  function build() {
    overlay = document.createElement('div');
    overlay.className = 'scanner';
    overlay.innerHTML = `
      <video playsinline muted></video>
      <div class="scan-frame"></div>
      <div class="scan-top"><span class="scan-title">Point at a Boxy label</span></div>
      <div class="scan-msg" role="status"></div>
      <div class="scan-actions">
        <button type="button" class="scan-flip" hidden>Switch camera</button>
        <button type="button" class="scan-cancel">Cancel</button>
      </div>`;
    document.body.appendChild(overlay);
    video = overlay.querySelector('video');
    canvas = document.createElement('canvas');
    ctx = canvas.getContext('2d', { willReadFrequently: true });
    overlay.querySelector('.scan-cancel').onclick = close;
    overlay.querySelector('.scan-flip').onclick = flip;
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && overlay.isConnected) close(); });
  }

  const say = (t) => { overlay.querySelector('.scan-msg').textContent = t || ''; };

  async function startCamera() {
    stopCamera();
    const constraints = cameras.length
      ? { video: { deviceId: { exact: cameras[camIndex].deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } } }
      : { video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } } };
    stream = await navigator.mediaDevices.getUserMedia(constraints);
    video.srcObject = stream;
    await video.play();
    // Now that permission is granted, device labels are available: prefer the rear camera.
    if (!cameras.length) {
      cameras = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput');
      const current = stream.getVideoTracks()[0].getSettings().deviceId;
      camIndex = Math.max(0, cameras.findIndex((c) => c.deviceId === current));
      const rear = cameras.findIndex((c) => /back|rear|environment/i.test(c.label));
      if (rear >= 0 && rear !== camIndex) { camIndex = rear; return startCamera(); }
      overlay.querySelector('.scan-flip').hidden = cameras.length < 2;
    }
  }

  function stopCamera() {
    cancelAnimationFrame(raf);
    if (stream) stream.getTracks().forEach((t) => t.stop());
    stream = null;
  }

  async function flip() {
    camIndex = (camIndex + 1) % cameras.length;
    try { await startCamera(); tick(); } catch (e) { say(e.message); }
  }

  async function readFrame() {
    if (video.readyState < 2) return null;
    if (detector) {
      const found = await detector.detect(video);
      return found[0] && found[0].rawValue;
    }
    const w = 640, h = Math.round((video.videoHeight / video.videoWidth) * w) || 480;
    canvas.width = w; canvas.height = h;
    ctx.drawImage(video, 0, 0, w, h);
    const r = window.jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
    return r && r.data;
  }

  function tick() {
    raf = requestAnimationFrame(async () => {
      if (!stream) return;
      try {
        const text = await readFrame();
        if (text) {
          const code = codeFrom(text);
          if (code) {
            say(`Found ${code}`);
            if (navigator.vibrate) navigator.vibrate(60);
            stopCamera();
            if (onFound) { const cb = onFound; close(); cb(code); } else { location.href = '/t/' + code; }
            return;
          }
          say("That's not a Boxy label.");
        }
      } catch { /* keep trying */ }
      tick();
    });
  }

  async function open(cb, title) {
    onFound = typeof cb === 'function' ? cb : null;
    if (!overlay) build();
    overlay.querySelector('.scan-title').textContent = title || 'Point at a Boxy label';
    overlay.hidden = false;
    document.body.classList.add('scanning');
    say('Starting camera…');
    try {
      if ('BarcodeDetector' in window) {
        try {
          const formats = await window.BarcodeDetector.getSupportedFormats();
          if (formats.includes('qr_code')) detector = new window.BarcodeDetector({ formats: ['qr_code'] });
        } catch { detector = null; }
      }
      if (!detector) await loadJsQR();
      await startCamera();
      say('');
      tick();
    } catch (e) {
      const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
      const none = e && (e.name === 'NotFoundError' || e.name === 'OverconstrainedError');
      say(denied ? 'Camera access was blocked. Allow it in the address bar or site settings.'
        : none ? 'No camera found on this device.'
        : (e && e.message) || 'Could not start the camera.');
    }
  }

  function close() {
    stopCamera();
    if (overlay) overlay.hidden = true;
    document.body.classList.remove('scanning');
  }

  if (btn) btn.addEventListener('click', () => open());
  window.addEventListener('pagehide', stopCamera);
})();
