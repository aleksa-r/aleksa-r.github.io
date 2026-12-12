(() => {
  const cv = document.getElementById('monitor');
  const out = document.getElementById('count');
  const ctx = cv.getContext('2d');
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const C = { text: '#DCE4EE', muted: '#8698AF', line: '#1E2F47', signal: '#78AEFF', alert: '#F2B33D' };
  const MONO = '"Martian Mono", ui-monospace, Menlo, monospace';
  const N = 200, WIN = 40, ZT = 3.2, STEP_MS = 110;

  // Seeded generator so the first frame is the same for everyone.
  let seed = 4021;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const gauss = () => { let u = 0; while (!u) u = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd()); };

  // Slow mean-reverting level + noise with volatility clustering + rare injected shocks.
  let x = 0, s2 = 1, e = 0, shock = 0, t = 0, flagged = 0;
  const pts = [];
  function step() {
    x = 0.985 * x + 0.32 * gauss();
    s2 = 0.06 + 0.1 * e * e + 0.84 * s2;
    e = Math.sqrt(s2) * gauss();
    shock *= 0.3;
    if (rnd() < 0.016) shock = (rnd() < 0.5 ? -1 : 1) * (5.5 + 4 * rnd());
    const v = 3 * x + 0.55 * e + shock;
    let z = 0;
    if (pts.length >= WIN) {
      let m = 0, q = 0;
      for (let i = pts.length - WIN; i < pts.length; i++) m += pts[i].v;
      m /= WIN;
      for (let i = pts.length - WIN; i < pts.length; i++) q += (pts[i].v - m) ** 2;
      z = (v - m) / Math.sqrt(q / (WIN - 1) || 1);
    }
    const flag = Math.abs(z) > ZT;
    pts.push({ t: t++, v, z, flag });
    if (pts.length > N + 2) pts.shift();
    return flag;
  }
  for (let i = 0; i < N + 2; i++) step();

  // Forecast from the last points: damped linear trend, band widens with sqrt(horizon).
  function forecast(HORIZON) {
    const k = 24, tail = pts.slice(-k).filter(p => !p.flag);
    const n = tail.length; let sx = 0, sy = 0, sxy = 0, sxx = 0;
    tail.forEach((p, i) => { sx += i; sy += p.v; sxy += i * p.v; sxx += i * i; });
    const b = (n * sxy - sx * sy) / (n * sxx - sx * sx || 1), a = (sy - b * sx) / n;
    let r = 0; tail.forEach((p, i) => r += (p.v - (a + b * i)) ** 2);
    const sd = Math.sqrt(r / Math.max(n - 2, 1)) + 0.25;
    const last = a + b * (n - 1), f = [];
    for (let h = 0; h <= HORIZON; h++) {
      const m = last + b * (1 - Math.pow(0.93, h)) / 0.07;
      const w = 1.96 * sd * Math.sqrt(1 + 0.35 * h);
      f.push({ m, lo: m - w, hi: m + w });
    }
    return f;
  }

  let W = 0, H = 0, dpr = 1, yMin = -6, yMax = 6, hover = null;
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    const r = cv.getBoundingClientRect();
    W = r.width; H = r.height;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    draw(0);
  }

  function draw(frac) {
    if (!W) return;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    const nowX = W * 0.78, vis = Math.min(N, Math.floor(nowX / 3)), dx = nowX / (vis - 1), padT = 30, padB = 22;
    const start = pts.length - vis - 1;
    const fc = forecast(Math.ceil((W - nowX) / dx) + 1);
    const xOf = i => nowX - ((pts.length - 1 - i) + frac) * dx;
    const shown = pts.slice(start);

    // Ease the vertical scale toward the visible range.
    let lo = Infinity, hi = -Infinity;
    shown.forEach(p => { lo = Math.min(lo, p.v); hi = Math.max(hi, p.v); });
    fc.forEach(p => { lo = Math.min(lo, p.lo); hi = Math.max(hi, p.hi); });
    const span = hi - lo || 1; lo -= span * 0.08; hi += span * 0.08;
    yMin += (lo - yMin) * 0.06; yMax += (hi - yMax) * 0.06;
    const yOf = v => padT + (1 - (v - yMin) / (yMax - yMin)) * (H - padT - padB);

    // Grid
    ctx.strokeStyle = C.line; ctx.lineWidth = 1;
    for (let g = 1; g < 5; g++) { const y = Math.round(padT + g * (H - padT - padB) / 5) + 0.5; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }

    // "Now" marker
    const lastX = xOf(pts.length - 1);
    ctx.setLineDash([2, 4]); ctx.strokeStyle = C.muted;
    ctx.beginPath(); ctx.moveTo(Math.round(lastX) + 0.5, padT - 12); ctx.lineTo(Math.round(lastX) + 0.5, H - padB + 6); ctx.stroke();
    ctx.setLineDash([]);
    ctx.font = `400 10px ${MONO}`; ctx.fillStyle = C.muted; ctx.textBaseline = 'alphabetic';
    ctx.fillText('now', lastX + 6, padT - 6);
    if (W > 560) { ctx.textAlign = 'right'; ctx.fillText(`t = ${pts[pts.length - 1].t}`, W - 2, padT - 6); ctx.textAlign = 'left'; }

    // Forecast band and mean
    const fx = h => lastX + h * dx;
    ctx.fillStyle = 'rgba(120,174,255,0.16)';
    ctx.beginPath();
    fc.forEach((p, h) => h ? ctx.lineTo(fx(h), yOf(p.hi)) : ctx.moveTo(fx(h), yOf(p.hi)));
    for (let h = fc.length - 1; h >= 0; h--) ctx.lineTo(fx(h), yOf(fc[h].lo));
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = C.signal; ctx.lineWidth = 1.5; ctx.setLineDash([5, 5]);
    ctx.beginPath(); fc.forEach((p, h) => h ? ctx.lineTo(fx(h), yOf(p.m)) : ctx.moveTo(fx(h), yOf(p.m))); ctx.stroke();
    ctx.setLineDash([]);

    // Signal
    ctx.strokeStyle = C.text; ctx.lineWidth = 1.5; ctx.lineJoin = 'round';
    ctx.beginPath();
    pts.forEach((p, i) => { if (i < start) return; const X = xOf(i); i > start ? ctx.lineTo(X, yOf(p.v)) : ctx.moveTo(X, yOf(p.v)); });
    ctx.stroke();

    // Flags
    ctx.font = `500 10px ${MONO}`;
    pts.forEach((p, i) => {
      if (!p.flag || i < start) return;
      const X = xOf(i), Y = yOf(p.v);
      if (X < -20) return;
      ctx.strokeStyle = C.alert; ctx.lineWidth = 1.5;
      ctx.strokeRect(Math.round(X - 7) + 0.5, Math.round(Y - 7) + 0.5, 14, 14);
      ctx.fillStyle = C.alert;
      const up = Y > padT + 28;
      ctx.fillText(`z ${p.z.toFixed(1)}`, X - 14, up ? Y - 14 : Y + 25);
    });

    // Hover crosshair
    if (hover !== null) {
      const i = Math.max(start, Math.min(pts.length - 1, Math.round(pts.length - 1 - frac - (nowX - hover) / dx)));
      const p = pts[i], X = xOf(i), Y = yOf(p.v);
      if (hover <= lastX + dx) {
        ctx.strokeStyle = 'rgba(220,228,238,0.35)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(Math.round(X) + 0.5, padT - 12); ctx.lineTo(Math.round(X) + 0.5, H - padB + 6); ctx.stroke();
        ctx.fillStyle = C.text; ctx.beginPath(); ctx.arc(X, Y, 3, 0, Math.PI * 2); ctx.fill();
        const label = `t ${p.t}   x ${p.v.toFixed(2)}   z ${p.z.toFixed(2)}`;
        ctx.font = `400 10px ${MONO}`;
        const tw = ctx.measureText(label).width, lx = Math.min(Math.max(X + 10, 4), W - tw - 14);
        ctx.fillStyle = '#0E1A2B'; ctx.fillRect(lx - 6, H - padB - 6, tw + 12, 20);
        ctx.fillStyle = p.flag ? C.alert : C.text; ctx.fillText(label, lx, H - padB + 8);
      }
    }
  }

  cv.addEventListener('pointermove', ev => { const r = cv.getBoundingClientRect(); hover = ev.clientX - r.left; if (paused) draw(0); });
  cv.addEventListener('pointerleave', () => { hover = null; if (paused) draw(0); });

  new ResizeObserver(resize).observe(cv);

  let paused = reduce, visible = true, last = performance.now(), acc = 0;
  if (!reduce) {
    new IntersectionObserver(es => { visible = es[0].isIntersecting; }).observe(cv);
    const loop = now => {
      const dt = Math.min(now - last, 250); last = now;
      if (visible) {
        acc += dt;
        while (acc >= STEP_MS) { acc -= STEP_MS; if (step()) out.value = ++flagged; }
        draw(acc / STEP_MS);
      }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  } else {
    yMin = -12; yMax = 12; for (let k = 0; k < 80; k++) draw(0);
  }
  if (document.fonts) document.fonts.ready.then(() => draw(0));
})();
// Build the email link at runtime so the address never appears in the page source.
(() => {
  const a = document.getElementById('mail');
  if (!a) return;
  const addr = ['aleksaradosavcevic', 'gmail.com'].join('@');
  a.href = 'mailto:' + addr + '?subject=' + encodeURIComponent('Hello from your website');
  const btn = document.getElementById('copy'), note = document.getElementById('copied');
  if (btn && navigator.clipboard) {
    btn.hidden = false;
    btn.addEventListener('click', () => {
      navigator.clipboard.writeText(addr).then(
        () => { note.textContent = 'Copied'; setTimeout(() => { note.textContent = ''; }, 2500); },
        () => { note.textContent = addr; }
      );
    });
  }
})();

// A hello for anyone who opens the developer console. Every word is wrapped in integral signs.
(() => {
  const wrap = s => s.replace(/[\p{L}\p{N}'’-]+/gu, w => `∫${w}∫`);
  const title = wrap('Hi, fellow engineer.');
  const body = wrap('You found the console, so you probably read the source too. ' +
    'Machine learning for fintech and security is what I do.') +
    '\n' + wrap('Say hello: aleksaradosavcevic at gmail dot com');
  console.log(`%c${title}%c\n${body}`, 'font: 700 14px monospace; color: #F2B33D;', 'font: 12px monospace;');
})();
