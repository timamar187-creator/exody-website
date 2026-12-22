/**
 * pilot-hero.js — the ExoPilot hero (22.12.26).
 *
 * A Mac desktop drawn on a canvas (wallpaper, menu bar, Dock, a window in the
 * macOS dark appearance): a spoken command lands, ExoPilot's own cursor travels to the Dock, opens the app, clicks into
 * the window, types, presses the button — and every action is logged as it
 * happens. The halo around the screen is the one ExoPilot shows on a real Mac
 * while it is in control. The scroll scrubs the first command; once the move
 * completes it runs live. Same contract as router-hero.js.
 */
const TINT = '#f99c00';
const OK = '#69ffab';
// Each command: what was said, the app it opens (dock slot), the window it
// works in, what it types and the button that finishes the job.
const COMMANDS = [
  {
    say: 'Reply to Dana — tell her Thursday works',
    app: 'Mail', slot: 1, title: 'Re: Design review',
    rows: ['Dana Levi', 'Can we move the review to Thursday?'],
    field: 'Thursday works. See you at 14:00.',
    button: 'Send',
    log: ['open  Mail', 'click  Reply', 'type  33 chars', 'click  Send'],
  },
  {
    say: 'Put lunch with Noa on Friday at one',
    app: 'Calendar', slot: 2, title: 'New event',
    rows: ['Friday', '13:00 – 14:00'],
    field: 'Lunch with Noa',
    button: 'Add',
    log: ['open  Calendar', 'click  New event', 'type  14 chars', 'click  Add'],
  },
  {
    say: 'Rename the export to final-v2',
    app: 'Finder', slot: 0, title: 'Downloads',
    rows: ['export.mov', '248 MB · today'],
    field: 'final-v2.mov',
    button: 'Rename',
    log: ['open  Finder', 'click  export.mov', 'type  12 chars', 'click  Rename'],
  },
];
// Two compositions: the full stage, and a compact one for narrow hosts (the
// mobile work box), where the same drawing would shrink its type to 4px.
const FULL = { W: 1000, H: 545, F: 1, SCR: { x: 62, y: 128, w: 596, h: 322 }, LOG: { x: 700, y: 128, w: 240, h: 58, gap: 8 },
  SAY: { x: 62, y: 76, w: 596, h: 34 }, log: true, footerRight: true };
// the product box on a desktop is closer to square than to a banner: stack the log under the screen
const MID = { W: 720, H: 600, F: 1.1, SCR: { x: 40, y: 130, w: 640, h: 330 }, LOG: { x: 40, y: 474, w: 151, h: 40, gap: 12 },
  SAY: { x: 40, y: 80, w: 640, h: 36 }, log: true, logRow: true, footerRight: true };
const COMPACT = { W: 620, H: 500, F: 1.22, SCR: { x: 22, y: 136, w: 576, h: 276 }, LOG: null,
  SAY: { x: 22, y: 82, w: 576, h: 40 }, log: false, footerRight: false };
const CYCLE_S = 6.4;          // seconds per command when live
const SCRUB_CMDS = 1.0;       // commands played across the scrub

// phase windows inside one command (0…1)
const PH = { say: [0, 0.14], toDock: [0.14, 0.29], open: [0.30, 0.42], toRow: [0.42, 0.55], type: [0.57, 0.76], toBtn: [0.76, 0.87], done: [0.885, 1] };
const CLICKS = [0.295, 0.56, 0.88];

// the Apple mark of the menu bar (the same glyph as the site's download button)
const APPLE = new Path2D('M12.152 6.896c-.948 0-2.415-1.078-3.96-1.04-2.04.027-3.91 1.183-4.961 3.014-2.117 3.675-.546 9.103 1.519 12.09 1.013 1.454 2.208 3.09 3.792 3.039 1.52-.065 2.09-.987 3.935-.987 1.831 0 2.35.987 3.96.948 1.637-.026 2.676-1.48 3.676-2.948 1.156-1.688 1.636-3.325 1.662-3.415-.039-.013-3.182-1.221-3.22-4.857-.026-3.04 2.48-4.494 2.597-4.559-1.429-2.09-3.623-2.324-4.39-2.376-2-.156-3.675 1.09-4.61 1.09zM15.53 3.83c.843-1.012 1.4-2.427 1.245-3.83-1.207.052-2.662.805-3.532 1.818-.78.896-1.454 2.338-1.273 3.714 1.338.104 2.715-.688 3.559-1.701');
const CURSOR = new Image();
CURSOR.src = new URL('./assets/exopilot-cursor.png', import.meta.url).href;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const span = (ph, [a, b]) => clamp((ph - a) / (b - a));
const ease = (t) => 1 - Math.pow(1 - t, 3);
const easeIO = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const hex = (h, a) => {
  const n = parseInt(h.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
};
const mix = (a, b, t) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
// a pointer path with a little arc, never a straight ruler line
const arc = (a, b, t) => {
  const m = mix(a, b, t), d = Math.hypot(b.x - a.x, b.y - a.y);
  const lift = Math.sin(Math.PI * t) * d * 0.12;
  return { x: m.x + lift * 0.35, y: m.y - lift };
};

export function createPilotHero(host) {
  const cv = host.querySelector('canvas');
  const ctx = cv.getContext('2d');
  let L = FULL, dpr = 1, cw = 0, ch = 0, sc = 1, ox = 0, oy = 0;
  let p = 0;                 // progress in commands (float)
  let live = false, running = false, raf = 0, lastNow = 0, clock = 0;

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
    return true;
  }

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
  function fit(str, maxW, font) {
    ctx.font = font;
    if (ctx.measureText(str).width <= maxW) return str;
    let s = str;
    while (s.length > 2 && ctx.measureText(s + '…').width > maxW) s = s.slice(0, -1);
    return s + '…';
  }
  function rr(x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  // Dock icons, drawn here in the macOS shape (rounded square, soft gradient).
  // 0 Finder · 1 Mail · 2 Calendar · 3 Safari · 4 Notes
  function appIcon(i, x, y, s) {
    const u = s / 26, r = s * 0.23;
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 4 * u; ctx.shadowOffsetY = 1.5 * u;
    let g = ctx.createLinearGradient(x, y, x, y + s);
    if (i === 1) { g.addColorStop(0, '#62cdff'); g.addColorStop(1, '#0a6cf5'); }
    else if (i === 0) { g.addColorStop(0, '#3fc0ff'); g.addColorStop(1, '#1273ea'); }
    else { g.addColorStop(0, '#ffffff'); g.addColorStop(1, '#e4e4ea'); }
    ctx.fillStyle = g; rr(x, y, s, s, r); ctx.fill();
    ctx.restore();
    ctx.save(); rr(x, y, s, s, r); ctx.clip();
    ctx.lineCap = 'round';
    if (i === 0) {
      ctx.fillStyle = '#eaf3fd';
      ctx.beginPath(); ctx.moveTo(x + s * 0.54, y); ctx.lineTo(x + s, y); ctx.lineTo(x + s, y + s); ctx.lineTo(x + s * 0.6, y + s);
      ctx.quadraticCurveTo(x + s * 0.44, y + s * 0.6, x + s * 0.54, y); ctx.fill();
      ctx.strokeStyle = '#12305c'; ctx.lineWidth = 1.5 * u;
      ctx.beginPath(); ctx.moveTo(x + s * 0.3, y + s * 0.3); ctx.lineTo(x + s * 0.3, y + s * 0.43);
      ctx.moveTo(x + s * 0.72, y + s * 0.3); ctx.lineTo(x + s * 0.72, y + s * 0.43); ctx.stroke();
      ctx.beginPath(); ctx.arc(x + s * 0.5, y + s * 0.42, s * 0.33, Math.PI * 0.2, Math.PI * 0.8); ctx.stroke();
    } else if (i === 1) {
      ctx.fillStyle = '#fff'; rr(x + s * 0.17, y + s * 0.28, s * 0.66, s * 0.46, 2.4 * u); ctx.fill();
      ctx.strokeStyle = '#2b8ef7'; ctx.lineWidth = 1.3 * u; ctx.lineJoin = 'round';
      ctx.beginPath(); ctx.moveTo(x + s * 0.2, y + s * 0.32); ctx.lineTo(x + s * 0.5, y + s * 0.55); ctx.lineTo(x + s * 0.8, y + s * 0.32); ctx.stroke();
    } else if (i === 2) {
      ctx.font = `700 ${5.6 * u}px -apple-system, "Helvetica Neue", sans-serif`; ctx.fillStyle = '#ff3b30'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('FRI', x + s / 2, y + s * 0.23);
      ctx.font = `400 ${14.5 * u}px -apple-system, "Helvetica Neue", sans-serif`; ctx.fillStyle = '#1c1c1e';
      ctx.fillText('25', x + s / 2, y + s * 0.63);
    } else if (i === 3) {
      const c = ctx.createLinearGradient(x, y, x, y + s); c.addColorStop(0, '#2fc3ff'); c.addColorStop(1, '#1667f0');
      ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x + s / 2, y + s / 2, s * 0.39, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ff453a'; ctx.beginPath(); ctx.moveTo(x + s * 0.72, y + s * 0.28); ctx.lineTo(x + s * 0.44, y + s * 0.44); ctx.lineTo(x + s * 0.56, y + s * 0.56); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.moveTo(x + s * 0.28, y + s * 0.72); ctx.lineTo(x + s * 0.44, y + s * 0.44); ctx.lineTo(x + s * 0.56, y + s * 0.56); ctx.fill();
    } else {
      ctx.fillStyle = '#ffd60a'; ctx.fillRect(x, y, s, s * 0.27);
      ctx.strokeStyle = '#c7c7cc'; ctx.lineWidth = 1 * u;
      for (let k = 0; k < 3; k++) { ctx.beginPath(); ctx.moveTo(x + s * 0.2, y + s * (0.45 + k * 0.17)); ctx.lineTo(x + s * (k === 2 ? 0.6 : 0.8), y + s * (0.45 + k * 0.17)); ctx.stroke(); }
    }
    ctx.restore();
  }
  // ExoPilot's own cursor, exactly as the app shows it (same image, same tint).
  function pointer(x, y, press) {
    const k = 1.35 * (1 - 0.12 * press);
    if (CURSOR.complete && CURSOR.naturalWidth) { ctx.drawImage(CURSOR, x - 9 * k, y - 9 * k, 32 * k, 32 * k); return; }
    ctx.save(); ctx.translate(x, y); ctx.scale(k, k);
    ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(15, 6); ctx.lineTo(8, 9); ctx.lineTo(5, 16); ctx.closePath();
    ctx.fillStyle = '#ff6ad5'; ctx.fill(); ctx.restore();
  }
  // the click ring of the real overlay: mint, expanding from the tip
  function ripple(x, y, age) {
    if (age <= 0 || age >= 1) return;
    const r = 7 + 15 * ease(age);
    ctx.save();
    ctx.shadowColor = 'rgba(54,236,197,.5)'; ctx.shadowBlur = 10;
    ctx.strokeStyle = `rgba(127,240,210,${1 - 0.7 * age})`; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
    ctx.restore();
  }

  function draw() {
    if (!resize()) return;
    const done = Math.floor(p), ph = p - done;
    const cmd = COMMANDS[done % COMMANDS.length];
    const { W, H, SCR, SAY, LOG } = L;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cw, ch);
    ctx.translate(ox, oy); ctx.scale(sc, sc);

    const MONO = (px, w = 400) => `${w} ${Math.round(px * L.F)}px "IBM Plex Mono", ui-monospace, monospace`;
    const SANS = (px, w = 300) => `${w} ${Math.round(px * L.F)}px "Montserrat", -apple-system, sans-serif`;
    const border = '#404040', dim = '#71717a', mid = '#a1a1aa', hi = '#d4d4d8', top = '#fafafa';
    const mx = SCR.x, mr = W - SCR.x;
    const pulseLog = 0.55 + 0.45 * Math.sin(clock * 2.4);

    // header line
    text('EXOPILOT · IN CONTROL', mx, 40 * L.F, MONO(11), mid, 'left', 2.2);
    if (L.footerRight) text('VOICE · NATIVE INPUT', mr, 40 * L.F, MONO(11), dim, 'right', 2.2);
    ctx.strokeStyle = border; ctx.lineWidth = 1;
    ctx.beginPath(); ctx.moveTo(mx, 60 * L.F + 0.5); ctx.lineTo(mr, 60 * L.F + 0.5); ctx.stroke();

    // ---- the spoken command: a level meter, then the words
    const sayT = span(ph, PH.say);
    cornered(SAY.x, SAY.y, SAY.w, SAY.h, sayT < 1 ? hi : border, 10, sayT < 1);
    const bars = 5, bx = SAY.x + 14, by = SAY.y + SAY.h / 2;
    for (let i = 0; i < bars; i++) {
      const talking = sayT > 0 && sayT < 1;
      const amp = talking ? 0.35 + 0.65 * Math.abs(Math.sin(clock * (7 + i * 1.7) + i * 1.3)) : 0.18;
      const bh = (SAY.h - 14) * amp;
      ctx.fillStyle = talking ? TINT : dim;
      ctx.fillRect(bx + i * 6, by - bh / 2, 3, bh);
    }
    const sayFont = SANS(14, 400);
    const said = cmd.say.slice(0, Math.round(ease(sayT) * cmd.say.length));
    text(fit(`“${said}${sayT >= 1 ? '”' : ''}`, SAY.w - 70, sayFont), bx + bars * 6 + 12, by, sayFont, sayT > 0 ? top : dim);

    // ---- the screen: a Mac desktop (wallpaper, menu bar, Dock, a real window)
    const openT = ease(span(ph, PH.open));
    const typeT = span(ph, PH.type);
    const doneT = span(ph, PH.done);
    const active = ph > PH.say[1];
    const pulse = 0.5 + 0.5 * Math.sin(clock * 1.85);
    const SYS = (px, w = 400) => `${w} ${px}px -apple-system, BlinkMacSystemFont, "SF Pro Text", "Helvetica Neue", "Segoe UI", sans-serif`;
    const BLUE = '#0a84ff', R = 9;
    // the glow outside the display, then the display itself
    const haloA = active ? (0.62 + 0.38 * pulse) * (1 - 0.6 * doneT) : 0.16;
    ctx.save();
    ctx.shadowColor = `rgba(139,92,246,${0.7 * haloA})`; ctx.shadowBlur = 30;
    ctx.fillStyle = '#05050a'; rr(SCR.x, SCR.y, SCR.w, SCR.h, R); ctx.fill();
    ctx.restore();
    ctx.save();
    rr(SCR.x, SCR.y, SCR.w, SCR.h, R); ctx.clip();
    // wallpaper
    let g = ctx.createLinearGradient(SCR.x, SCR.y, SCR.x + SCR.w, SCR.y + SCR.h);
    g.addColorStop(0, '#16224f'); g.addColorStop(0.5, '#3a2a78'); g.addColorStop(1, '#a23a6a');
    ctx.fillStyle = g; ctx.fillRect(SCR.x, SCR.y, SCR.w, SCR.h);
    const blob = (fx, fy, fr, c0) => {
      const cx = SCR.x + SCR.w * fx, cy = SCR.y + SCR.h * fy, r = SCR.w * fr;
      const b = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
      b.addColorStop(0, c0); b.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = b; ctx.fillRect(SCR.x, SCR.y, SCR.w, SCR.h);
    };
    blob(0.12, 1.02, 0.5, 'rgba(255,148,92,.85)'); blob(0.92, 0.02, 0.55, 'rgba(64,156,255,.8)');
    blob(0.6, 0.72, 0.42, 'rgba(214,82,170,.5)'); blob(0.2, 0.1, 0.4, 'rgba(92,72,220,.55)');
    // menu bar
    const mb = 20, my = SCR.y + mb / 2 + 0.5;
    ctx.fillStyle = 'rgba(22,22,30,.42)'; ctx.fillRect(SCR.x, SCR.y, SCR.w, mb);
    ctx.save(); ctx.translate(SCR.x + 11, SCR.y + 4.2); ctx.scale(0.47, 0.47); ctx.fillStyle = '#fff'; ctx.fill(APPLE); ctx.restore();
    const appName = openT > 0.5 ? cmd.app : 'Finder';
    text(appName, SCR.x + 31, my, SYS(10.5, 700), '#fff');
    ctx.font = SYS(10.5, 700); let menuX = SCR.x + 31 + ctx.measureText(appName).width + 13;
    for (const m of ['File', 'Edit', 'View', 'Window', 'Help']) { text(m, menuX, my, SYS(10.5, 400), 'rgba(255,255,255,.92)'); ctx.font = SYS(10.5, 400); menuX += ctx.measureText(m).width + 13; }
    let sx = SCR.x + SCR.w - 10;
    text('Tue 22 Dec  9:41', sx, my, SYS(10.5, 500), '#fff', 'right'); ctx.font = SYS(10.5, 500); sx -= ctx.measureText('Tue 22 Dec  9:41').width + 12;
    // battery
    ctx.strokeStyle = 'rgba(255,255,255,.75)'; ctx.lineWidth = 1; rr(sx - 20, my - 4.5, 18, 9, 2.6); ctx.stroke();
    ctx.fillStyle = '#fff'; rr(sx - 18.5, my - 3, 13, 6, 1.4); ctx.fill(); ctx.fillRect(sx - 1, my - 1.5, 1.5, 3); sx -= 32;
    // wi-fi
    ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.5; ctx.lineCap = 'round';
    for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc(sx, my + 4, 2.2 + i * 3, -Math.PI * 0.75, -Math.PI * 0.25); ctx.stroke(); }
    ctx.lineCap = 'butt'; sx -= 20;
    // Exody in the menu bar: lit while ExoPilot is driving
    ctx.fillStyle = active ? `rgba(125,211,252,${0.65 + 0.35 * pulse})` : 'rgba(255,255,255,.5)';
    ctx.beginPath(); ctx.arc(sx, my, 3, 0, Math.PI * 2); ctx.fill();
    // Dock
    const dockN = 5, ds = 27, dg = 7, dw = dockN * ds + (dockN - 1) * dg + 14, dh = ds + 12;
    const dx = SCR.x + (SCR.w - dw) / 2, dy = SCR.y + SCR.h - dh - 7;
    ctx.fillStyle = 'rgba(46,46,58,.5)'; rr(dx, dy, dw, dh, 11); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,.2)'; ctx.lineWidth = 0.8; rr(dx + 0.4, dy + 0.4, dw - 0.8, dh - 0.8, 11); ctx.stroke();
    const icon = (i) => ({ x: dx + 7 + i * (ds + dg), y: dy + 5 });
    for (let i = 0; i < dockN; i++) {
      const q = icon(i), on = i === cmd.slot;
      const hop = on ? Math.sin(Math.PI * span(ph, [CLICKS[0], CLICKS[0] + 0.1])) * 9 : 0;
      appIcon(i, q.x, q.y - hop, ds);
      if (i === 0 || (on && openT > 0)) { ctx.fillStyle = 'rgba(255,255,255,.85)'; ctx.beginPath(); ctx.arc(q.x + ds / 2, dy + dh - 2.6, 1.3, 0, Math.PI * 2); ctx.fill(); }
    }
    // window
    const ww = Math.min(380, SCR.w - 150), wh = 178;
    const wx = SCR.x + (SCR.w - ww) / 2, wy = SCR.y + mb + 16;
    const rowP = { x: wx + 90, y: wy + 62 }, btnP = { x: wx + ww - 52, y: wy + wh - 24 };
    if (openT > 0) {
      const s = 0.8 + 0.2 * openT, cxw = wx + ww / 2, cyw = wy + wh / 2 + (1 - openT) * 60;
      ctx.save(); ctx.globalAlpha = openT;
      ctx.translate(cxw, cyw); ctx.scale(s, s); ctx.translate(-wx - ww / 2, -wy - wh / 2);
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.55)'; ctx.shadowBlur = 26; ctx.shadowOffsetY = 10;
      ctx.fillStyle = '#1e1e20'; rr(wx, wy, ww, wh, 10); ctx.fill(); ctx.restore();
      ctx.save(); rr(wx, wy, ww, wh, 10); ctx.clip();
      ctx.fillStyle = '#2c2c2f'; ctx.fillRect(wx, wy, ww, 28);
      ctx.fillStyle = 'rgba(0,0,0,.5)'; ctx.fillRect(wx, wy + 28, ww, 0.8);
      ctx.restore();
      ctx.strokeStyle = 'rgba(255,255,255,.16)'; ctx.lineWidth = 0.8; rr(wx + 0.4, wy + 0.4, ww - 0.8, wh - 0.8, 10); ctx.stroke();
      ['#ff5f57', '#febc2e', '#28c840'].forEach((c, i) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(wx + 15 + i * 14.5, wy + 14, 4.4, 0, Math.PI * 2); ctx.fill(); });
      text(cmd.title, wx + ww / 2, wy + 14.5, SYS(11, 600), 'rgba(255,255,255,.86)', 'center');
      // the row the pointer selects
      const sel = ph > CLICKS[1];
      if (sel) { ctx.fillStyle = BLUE; rr(wx + 10, wy + 38, ww - 20, 46, 6); ctx.fill(); }
      appIcon(cmd.slot, wx + 20, wy + 48, 26);
      text(cmd.rows[0], wx + 56, wy + 54, SYS(12, 600), '#fff');
      text(fit(cmd.rows[1], ww - 84, SYS(11, 400)), wx + 56, wy + 70, SYS(11, 400), sel ? 'rgba(255,255,255,.85)' : 'rgba(235,235,245,.6)');
      // the field it types into
      const fx = wx + 20, fy = wy + 96, fw = ww - 40, fh = 30;
      const focus = sel && typeT < 1;
      if (focus) { ctx.fillStyle = 'rgba(10,132,255,.45)'; rr(fx - 2.5, fy - 2.5, fw + 5, fh + 5, 8); ctx.fill(); }
      ctx.fillStyle = '#2b2b2e'; rr(fx, fy, fw, fh, 6); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,.14)'; ctx.lineWidth = 0.8; rr(fx + 0.4, fy + 0.4, fw - 0.8, fh - 0.8, 6); ctx.stroke();
      const typed = cmd.field.slice(0, Math.round(typeT * cmd.field.length));
      const tf = SYS(12, 400);
      text(typed, fx + 10, fy + fh / 2 + 0.5, tf, '#fff');
      if (sel && doneT === 0 && Math.sin(clock * 9) > -0.2) {
        ctx.font = tf; const tw = ctx.measureText(typed).width;
        ctx.fillStyle = BLUE; ctx.fillRect(fx + 11 + tw, fy + 7, 1.4, fh - 14);
      }
      // the button that finishes it
      const bw = 76, bh = 24, bxx = wx + ww - bw - 20, byy = wy + wh - bh - 12;
      const pressed = ph > CLICKS[2], ready = typeT >= 1;
      ctx.fillStyle = pressed ? '#30d158' : ready ? BLUE : 'rgba(255,255,255,.14)'; rr(bxx, byy, bw, bh, 6); ctx.fill();
      text(pressed ? `${cmd.button === 'Send' ? 'Sent' : 'Done'} ✓` : cmd.button, bxx + bw / 2, byy + bh / 2 + 0.5, SYS(11.5, 500), '#fff', 'center');
      ctx.restore();
    }

    // ---- ExoPilot's own cursor: rest → Dock icon → row → button
    const rest = { x: SCR.x + SCR.w * 0.8, y: SCR.y + SCR.h * 0.4 };
    const dq = icon(cmd.slot), dockP = { x: dq.x + ds / 2, y: dq.y + ds / 2 };
    let pos = rest;
    if (ph >= PH.toDock[0]) pos = arc(rest, dockP, easeIO(span(ph, PH.toDock)));
    if (ph >= PH.toRow[0]) pos = arc(dockP, rowP, easeIO(span(ph, PH.toRow)));
    if (ph >= PH.toBtn[0]) pos = arc(rowP, btnP, easeIO(span(ph, PH.toBtn)));
    if (ph >= PH.done[0]) pos = arc(btnP, rest, easeIO(span(ph, [0.93, 1])));
    let press = 0;
    for (const c of CLICKS) {
      ripple(c === CLICKS[0] ? dockP.x : c === CLICKS[1] ? rowP.x : btnP.x, c === CLICKS[0] ? dockP.y : c === CLICKS[1] ? rowP.y : btnP.y, (ph - c) / 0.11);
      press = Math.max(press, 1 - Math.abs(ph - c) / 0.02);
    }
    pointer(pos.x, pos.y, clamp(press));
    // the halo ExoPilot lays over the screen while it is in control
    ctx.lineWidth = 3;
    ctx.shadowColor = `rgba(56,189,248,${0.75 * haloA})`; ctx.shadowBlur = 46;
    ctx.strokeStyle = `rgba(56,189,248,${0.5 * haloA})`; rr(SCR.x - 1, SCR.y - 1, SCR.w + 2, SCR.h + 2, R + 1); ctx.stroke();
    ctx.shadowColor = `rgba(139,92,246,${haloA})`; ctx.shadowBlur = 20;
    ctx.strokeStyle = `rgba(139,92,246,${0.95 * haloA})`; rr(SCR.x - 1, SCR.y - 1, SCR.w + 2, SCR.h + 2, R + 1); ctx.stroke(); ctx.stroke();
    ctx.restore();
    ctx.strokeStyle = 'rgba(255,255,255,.22)'; ctx.lineWidth = 1; rr(SCR.x + 0.5, SCR.y + 0.5, SCR.w - 1, SCR.h - 1, R); ctx.stroke();

    // ---- the action log
    const steps = [ph > CLICKS[0] ? 1 : 0, ph > CLICKS[1] ? 1 : 0, typeT >= 1 ? 1 : 0, ph > CLICKS[2] ? 1 : 0];
    const cur = steps.indexOf(0);
    const nDone = steps.reduce((a, b) => a + b, 0);
    if (L.log) {
      if (!L.logRow) text('ACTIONS', LOG.x, LOG.y - 18, MONO(10), dim, 'left', 2);
      cmd.log.forEach((line, i) => {
        const x = L.logRow ? LOG.x + i * (LOG.w + LOG.gap) : LOG.x;
        const y = L.logRow ? LOG.y : LOG.y + i * (LOG.h + LOG.gap);
        const ok = steps[i] === 1, now = i === cur && active;
        if (now) { ctx.fillStyle = hex(TINT, 0.08 + 0.05 * pulseLog); ctx.fillRect(x, y, LOG.w, LOG.h); }
        cornered(x, y, LOG.w, LOG.h, now ? TINT : ok ? '#52525b' : border, L.logRow ? 8 : 12, now);
        ctx.fillStyle = ok ? OK : now ? TINT : '#3f3f46'; ctx.fillRect(x + (L.logRow ? 10 : 14), y + LOG.h / 2 - 3, 6, 6);
        text(line, x + (L.logRow ? 24 : 30), y + LOG.h / 2, MONO(L.logRow ? 9.5 : 12), ok || now ? top : dim);
        if (!L.logRow) text(ok ? '✓' : now ? '···' : '', x + LOG.w - 14, y + LOG.h / 2, MONO(12), ok ? OK : TINT, 'right');
      });
    } else {
      const line = nDone >= 4 ? 'done' : active ? cmd.log[Math.max(0, cur)] : 'listening';
      text(`→ ${line}`, W / 2, SCR.y + SCR.h + 26, MONO(12), nDone >= 4 ? OK : hi, 'center');
    }

    // ---- footer figures
    ctx.strokeStyle = border; ctx.beginPath(); ctx.moveTo(mx, H - 62 * L.F + 0.5); ctx.lineTo(mr, H - 62 * L.F + 0.5); ctx.stroke();
    const total = done * 4 + nDone;
    text(`${total} action${total === 1 ? '' : 's'} on your Mac`, mx, H - 36 * L.F, SANS(17, 300), '#dfff3f');
    if (L.footerRight) text('TOUCH THE MOUSE · IT HANDS BACK CONTROL', mr, H - 36 * L.F, MONO(10), dim, 'right', 1.8);
    else text('YOU STAY IN CHARGE', mr, H - 36 * L.F, MONO(10), dim, 'right', 1.8);
  }

  // ---------------------------------------------------------------- loop
  function frame(now) {
    if (!running) return;
    const dt = lastNow ? Math.min(0.05, (now - lastNow) / 1000) : 0;
    lastNow = now; clock += dt;
    if (live) p += dt / CYCLE_S;
    draw();
    raf = requestAnimationFrame(frame);
  }
  const api = {
    /** scroll-scrub: t 0→1 plays the first command; keep drawing so the halo keeps breathing */
    scrub(t) {
      if (!live) p = clamp(t) * SCRUB_CMDS * 0.999;
      api.start();
    },
    setLive(on) {
      if (on && !live) { live = true; }
      if (!on && live) { live = false; }
    },
    start() { if (running) return; running = true; lastNow = 0; raf = requestAnimationFrame(frame); },
    stop() { running = false; cancelAnimationFrame(raf); },
    draw,
  };
  return api;
}
