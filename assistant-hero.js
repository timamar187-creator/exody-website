/**
 * assistant-hero.js — the Assistant hero (22.12.26).
 *
 * Three Exlings, the Assistant's own characters, rendered from the app's real
 * 3D models into a transparent loop: one hears the request, the two beside it
 * turn to listen, go off to check the calendar and the inbox, and report back.
 * The canvas over the film draws what they are doing in the site's own
 * language, timed to the film's clock. The scroll scrubs the first seconds;
 * once the move completes the loop plays. Same contract as router-hero.js.
 */
const LOOP_S = 9;             // the film's length
const SCRUB_S = 3.2;          // seconds of film played across the scrub
const ASK = 'What’s on my plate today?';
const ANSWER = 'Design review at 14:00. Dana and Noa are waiting on replies — drafts are ready.';
const ANSWER_MID = 'Design review at 14:00. Two replies are drafted and waiting.';
const ANSWER_SHORT = 'Review at 14:00 · 2 replies drafted';
// what each side character is doing, and when (film seconds)
const SIDE = [
  { at: 3.7, done: 6.1, off: 7.7, label: 'CALENDAR', work: 'reading today', result: '3 events today', tint: '#f5c542' },
  { at: 4.0, done: 6.5, off: 7.9, label: 'INBOX', work: 'scanning mail', result: '2 need a reply', tint: '#f58780' },
];
// Two compositions: the full stage, and a compact one for narrow hosts.
const FULL = { W: 1000, H: 545, F: 1, FILM: { x: 150, y: 112, w: 700, h: 350 }, side: true, footerRight: true,
  ASKY: 92, ANSY: 470, SIDEX: [62, 938], SIDEY: 250, SIDEW: 168 };
// the product box on a desktop is closer to square: the film takes the width, the helpers' chips sit above them
const MID = { W: 720, H: 600, F: 1.1, FILM: { x: 10, y: 150, w: 700, h: 350 }, side: true, sideAbove: true, footerRight: true,
  ASKY: 98, ANSY: 508, SIDEX: [40, 680], SIDEY: 146, SIDEW: 172 };
const COMPACT = { W: 620, H: 500, F: 1.22, FILM: { x: 0, y: 128, w: 620, h: 310 }, side: false, footerRight: false,
  ASKY: 104, ANSY: 424, SIDEX: [0, 0], SIDEY: 0, SIDEW: 0 };
const TINT = '#57ded3';
const OK = '#69ffab';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t) => 1 - Math.pow(1 - t, 3);
const fade = (t, a, b, c, d) => clamp((t - a) / (b - a)) * (1 - clamp((t - c) / (d - c)));
const hex = (h, a) => {
  const n = parseInt(h.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};
// Transparent film: WebKit plays HEVC with alpha and ignores the alpha of a
// VP9 WebM; Chromium and Firefox are the other way round.
function filmSource() {
  const ua = navigator.userAgent;
  const webkit = /AppleWebKit/.test(ua) && !/Chrome|Chromium|Edg|OPR|Android/.test(ua);
  const ios = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  return webkit || ios ? 'assets/film/exlings.mov' : 'assets/film/exlings.webm';
}

export function createAssistantHero(host) {
  const cv = host.querySelector('canvas');
  const video = host.querySelector('video');
  const ctx = cv.getContext('2d');
  let L = FULL, dpr = 1, cw = 0, ch = 0, sc = 1, ox = 0, oy = 0;
  let live = false, running = false, raf = 0, armed = false, scrubT = 0;

  function arm() {
    if (armed) return;
    armed = true;
    video.muted = true; video.loop = true; video.playsInline = true; video.preload = 'auto';
    video.src = filmSource();
    video.addEventListener('loadeddata', () => host.classList.add('is-ready'), { once: true });
    video.load();
  }
  function resize() {
    const r = host.getBoundingClientRect();
    if (!r.width || !r.height) return false;
    L = r.width < 440 ? COMPACT : r.width / r.height < 1.45 ? MID : FULL;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    if (cw !== r.width || ch !== r.height) {
      cw = r.width; ch = r.height;
      cv.width = Math.round(cw * dpr); cv.height = Math.round(ch * dpr);
    }
    sc = Math.min(cw / L.W, ch / L.H);
    ox = (cw - L.W * sc) / 2; oy = (ch - L.H * sc) / 2;
    const f = L.FILM;
    video.style.left = `${ox + f.x * sc}px`; video.style.top = `${oy + f.y * sc}px`;
    video.style.width = `${f.w * sc}px`; video.style.height = `${f.h * sc}px`;
    return true;
  }
  const clock = () => (video.readyState >= 2 ? video.currentTime : live ? 0 : scrubT) % LOOP_S;

  // ---------------------------------------------------------------- drawing
  function cornered(x, y, w, h, color, len = 12, full = false) {
    ctx.strokeStyle = color; ctx.lineWidth = 1;
    if (full) { ctx.strokeRect(x + 0.5, y + 0.5, w, h); return; }
    const l = Math.min(len, w / 3, h / 3);
    ctx.beginPath();
    ctx.moveTo(x, y + l); ctx.lineTo(x, y); ctx.lineTo(x + l, y);
    ctx.moveTo(x + w - l, y); ctx.lineTo(x + w, y); ctx.lineTo(x + w, y + l);
    ctx.moveTo(x + w, y + h - l); ctx.lineTo(x + w, y + h); ctx.lineTo(x + w - l, y + h);
    ctx.moveTo(x + l, y + h); ctx.lineTo(x, y + h); ctx.lineTo(x, y + h - l);
    ctx.stroke();
  }
  function text(str, x, y, font, color, align = 'left', tracking = 0) {
    ctx.font = font; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
    if (!tracking) { ctx.fillText(str, x, y); return; }
    let cx = x;
    if (align !== 'left') {
      let w = 0; for (const c of str) w += ctx.measureText(c).width + tracking;
      cx = align === 'center' ? x - w / 2 : x - w;
      ctx.textAlign = 'left';
    }
    for (const c of str) { ctx.fillText(c, cx, y); cx += ctx.measureText(c).width + tracking; }
  }
  const width = (str, font) => { ctx.font = font; return ctx.measureText(str).width; };

  function draw() {
    if (!resize()) return;
    const t = clock();
    const { W, H } = L;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    ctx.translate(ox, oy); ctx.scale(sc, sc);

    const MONO = (px, w = 400) => `${w} ${Math.round(px * L.F)}px "IBM Plex Mono", ui-monospace, monospace`;
    const SANS = (px, w = 300) => `${w} ${Math.round(px * L.F)}px "Montserrat", -apple-system, sans-serif`;
    const border = '#404040', dim = '#71717a', mid = '#a1a1aa', hi = '#d4d4d8', top = '#fafafa';
    const mx = L === FULL ? 62 : L === MID ? 40 : 22, mr = W - mx;

    // header line
    text('ASSISTANT · EXLINGS', mx, 40 * L.F, MONO(11), mid, 'left', 2.2);
    if (L.footerRight) text('MAIL · CALENDAR · MEETINGS', mr, 40 * L.F, MONO(11), dim, 'right', 2.2);
    ctx.strokeStyle = border; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(mx, 60 * L.F + 0.5); ctx.lineTo(mr, 60 * L.F + 0.5); ctx.stroke();

    // ---- what you asked (while the middle one listens)
    const askA = fade(t, 0.9, 1.3, 5.2, 5.6);
    if (askA > 0) {
      const f = SANS(14, 400);
      const said = ASK.slice(0, Math.round(ease(clamp((t - 1.0) / 1.5)) * ASK.length));
      const full = `“${ASK}”`, w = width(full, f) + 58, h = 34 * L.F, x = W / 2 - w / 2, y = L.ASKY - h / 2;
      ctx.globalAlpha = askA;
      cornered(x, y, w, h, t < 3.3 ? hi : border, 10, t < 3.3);
      for (let i = 0; i < 4; i++) {
        const talking = t < 2.6;
        const amp = talking ? 0.35 + 0.65 * Math.abs(Math.sin(t * (7 + i * 1.9) + i * 1.3)) : 0.2;
        const bh = (h - 16) * amp;
        ctx.fillStyle = talking ? TINT : dim; ctx.fillRect(x + 14 + i * 6, y + h / 2 - bh / 2, 3, bh);
      }
      text(`“${said}${said.length === ASK.length ? '”' : ''}`, x + 44, y + h / 2 + 0.5, f, top);
      ctx.globalAlpha = 1;
    }

    // ---- the two helpers and what each is fetching
    if (L.side) {
      SIDE.forEach((s, i) => {
        const a = fade(t, s.at, s.at + 0.35, s.off, s.off + 0.4);
        if (a <= 0) return;
        const done = t >= s.done, w = L.SIDEW, h = 62, y = L.SIDEY;
        const x = i === 0 ? L.SIDEX[0] : L.SIDEX[1] - w;
        ctx.globalAlpha = a;
        if (done) { ctx.fillStyle = hex(OK, 0.07); ctx.fillRect(x, y, w, h); }
        cornered(x, y, w, h, done ? OK : s.tint, 12, true);
        ctx.fillStyle = done ? OK : s.tint; ctx.fillRect(x + 14, y + 16, 6, 6);
        text(s.label, x + 28, y + 19.5, MONO(10), done ? OK : mid, 'left', 2);
        const dots = '.'.repeat(1 + Math.floor((t * 3) % 3));
        text(done ? s.result : s.work + dots, x + 14, y + 42, SANS(13.5, 400), top);
        if (done) text('✓', x + w - 14, y + 19.5, MONO(12), OK, 'right');
        // a short lead from the chip toward its character
        ctx.strokeStyle = hex(done ? OK : s.tint, 0.5); ctx.setLineDash([3, 5]);
        ctx.beginPath();
        if (L.sideAbove) { ctx.moveTo(x + w / 2, y + h); ctx.lineTo(x + w / 2, y + h + 24); }
        else if (i === 0) { ctx.moveTo(x + w, y + h / 2); ctx.lineTo(x + w + 26, y + h / 2); }
        else { ctx.moveTo(x, y + h / 2); ctx.lineTo(x - 26, y + h / 2); }
        ctx.stroke(); ctx.setLineDash([]);
        ctx.globalAlpha = 1;
      });
    }

    // ---- the answer, spoken by the middle one
    const ansA = fade(t, 5.5, 5.8, 8.2, 8.6);
    if (ansA > 0) {
      const line = L === FULL ? ANSWER : L === MID ? ANSWER_MID : ANSWER_SHORT;
      const f = SANS(L === COMPACT ? 13 : 14, 400);
      const n = Math.round(clamp((t - 5.6) / 1.5) * line.length);
      ctx.globalAlpha = ansA;
      text(line.slice(0, n), W / 2 - width(line, f) / 2, L.ANSY, f, top);
      ctx.globalAlpha = 1;
    }

    // ---- footer figures
    ctx.strokeStyle = border; ctx.beginPath(); ctx.moveTo(mx, H - 62 * L.F + 0.5); ctx.lineTo(mr, H - 62 * L.F + 0.5); ctx.stroke();
    text('Six Exlings · pick yours', mx, H - 36 * L.F, SANS(17, 300), '#dfff3f');
    if (L.footerRight) text('LIVES ON YOUR DESKTOP · ANSWERS OUT LOUD', mr, H - 36 * L.F, MONO(10), dim, 'right', 1.8);
    else text('ON YOUR DESKTOP', mr, H - 36 * L.F, MONO(10), dim, 'right', 1.8);
  }

  // ---------------------------------------------------------------- loop
  function frame() {
    if (!running) return;
    draw();
    raf = requestAnimationFrame(frame);
  }
  const api = {
    /** scroll-scrub: t 0→1 plays the first seconds of the film */
    scrub(t) {
      arm();
      if (!live) {
        scrubT = clamp(t) * SCRUB_S;
        if (video.readyState >= 1 && Math.abs(video.currentTime - scrubT) > 0.03) video.currentTime = scrubT;
      }
      api.start();
    },
    setLive(on) {
      if (on && !live) { live = true; arm(); video.play().catch(() => {}); }
      if (!on && live) { live = false; video.pause(); }
    },
    start() { if (running) return; arm(); running = true; raf = requestAnimationFrame(frame); },
    stop() { running = false; cancelAnimationFrame(raf); video.pause(); },
    draw,
  };
  return api;
}
