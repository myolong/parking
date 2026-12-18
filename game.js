// 주차의 신 — 위에서 내려다본 아파트 지하주차장 주차 게임
// 길이 단위는 m(미터). 화면에는 SC(1m당 픽셀)를 곱해서 그린다.
'use strict';
(() => {
  const $ = id => document.getElementById(id);
  const cv = $('game');
  const ctx = cv.getContext('2d');
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];
  const angDiff = (a, b) => { let d = (a - b) % (Math.PI * 2); if (d > Math.PI) d -= Math.PI * 2; if (d < -Math.PI) d += Math.PI * 2; return d; };

  // ───── 차와 규칙 ─────
  const CAR = { L: 4.6, W: 1.85, WB: 2.75, REAR: 1.35, MAXST: 0.62 }; // REAR: 차 중심에서 뒷바퀴 축까지
  const VF = 2.3, VR = 1.6;            // 전진·후진 최고 속도(m/s)
  const START_TIME = 45, MAX_SCRAPE = 5;
  // 주차 성공 시 더해 주는 시간: 다음 층이 지하 3층 이상이면 10초 더
  const addTime = nextFloor => nextFloor >= 3 ? 25 : 15;
  const MIN_FLOOR_TIME = 35; // 새 층을 시작할 때 최소 보장 시간
  const HOLD = 1.0;                    // 칸 안에서 멈춰 있어야 하는 시간
  const ANG_OK = 8 * Math.PI / 180;
  const SW = 2.5, DEPTH = 5.2, PGAP = 0.8; // 칸 폭, 칸 깊이, 기둥 자리
  const COLORS = [
    { name: '빨강', body: '#d8433a', roof: '#ef6b5f' },
    { name: '파랑', body: '#2f6fd6', roof: '#5a92ec' },
    { name: '하양', body: '#e9ecef', roof: '#ffffff' },
    { name: '노랑', body: '#f0b81c', roof: '#ffd35a' },
  ];
  const PARKED = ['#3b3f46', '#e8e8e6', '#9aa1aa', '#1f2a44', '#7b1e22', '#cfc6b4', '#2d4f3a', '#5b6470', '#f2f2f0', '#4a4f57'];

  // ───── 저장 ─────
  const SAVE_KEY = 'parking.save';
  let save = { best: 0, bestFloor: 0, color: 0, plays: 0 };
  try { Object.assign(save, JSON.parse(localStorage.getItem(SAVE_KEY) || '{}')); } catch (e) { /* 무시 */ }
  const store = () => { try { localStorage.setItem(SAVE_KEY, JSON.stringify(save)); } catch (e) { /* 무시 */ } };

  // ───── 화면 크기 ─────
  let W = 0, H = 0, DPR = 1, SC = 20;
  const HUD = 56;
  function resize() {
    const pc = window.innerWidth >= 900 && window.innerHeight >= 600 && matchMedia('(pointer:fine)').matches;
    document.body.classList.toggle('pc', pc);
    const r = cv.getBoundingClientRect();
    DPR = Math.min(2, window.devicePixelRatio || 1);
    W = r.width; H = r.height;
    cv.width = Math.round(W * DPR); cv.height = Math.round(H * DPR);
    SC = W / 17.6;
  }
  window.addEventListener('resize', resize);

  // ───── 소리 ─────
  let ac = null;
  function audio() {
    if (!ac) { try { ac = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { ac = null; } }
    if (ac && ac.state === 'suspended') ac.resume();
    return ac;
  }
  function tone(f, dur, vol = 0.12, type = 'sine', when = 0) {
    const a = ac; if (!a) return;
    const t = a.currentTime + when;
    const o = a.createOscillator(), g = a.createGain();
    o.type = type; o.frequency.value = f;
    g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
  }
  function thud() {
    const a = ac; if (!a) return;
    const len = Math.floor(a.sampleRate * 0.25), buf = a.createBuffer(1, len, a.sampleRate), d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
    const s = a.createBufferSource(), f = a.createBiquadFilter(), g = a.createGain();
    s.buffer = buf; f.type = 'lowpass'; f.frequency.value = 500; g.gain.value = 0.9;
    s.connect(f).connect(g).connect(a.destination); s.start();
    tone(90, 0.2, 0.25, 'triangle');
  }
  const ding = () => { tone(988, 0.18, 0.14, 'sine'); tone(1319, 0.35, 0.14, 'sine', 0.12); };
  const beep = () => tone(1450, 0.07, 0.07, 'square');

  // ───── 충돌(회전된 사각형 OBB) ─────
  // 사각형: {x, y, a(각도), hx(앞뒤 반길이), hy(좌우 반폭)}
  function corners(o) {
    const c = Math.cos(o.a), s = Math.sin(o.a);
    const pts = [];
    for (const [u, v] of [[1, 1], [1, -1], [-1, -1], [-1, 1]]) {
      const lx = u * o.hx, ly = v * o.hy;
      pts.push({ x: o.x + lx * c - ly * s, y: o.y + lx * s + ly * c });
    }
    return pts;
  }
  function overlap(A, B) {
    const ca = corners(A), cb = corners(B);
    for (const o of [A, B]) {
      for (const ang of [o.a, o.a + Math.PI / 2]) {
        const ax = Math.cos(ang), ay = Math.sin(ang);
        let a0 = Infinity, a1 = -Infinity, b0 = Infinity, b1 = -Infinity;
        for (const p of ca) { const d = p.x * ax + p.y * ay; a0 = Math.min(a0, d); a1 = Math.max(a1, d); }
        for (const p of cb) { const d = p.x * ax + p.y * ay; b0 = Math.min(b0, d); b1 = Math.max(b1, d); }
        if (a1 < b0 || b1 < a0) return false;
      }
    }
    return true;
  }
  // 점과 사각형 사이 거리(안에 있으면 0)
  function pointDist(px, py, o) {
    const c = Math.cos(o.a), s = Math.sin(o.a);
    const dx = px - o.x, dy = py - o.y;
    const lx = dx * c + dy * s, ly = -dx * s + dy * c;
    const qx = Math.max(Math.abs(lx) - o.hx, 0), qy = Math.max(Math.abs(ly) - o.hy, 0);
    return Math.hypot(qx, qy);
  }
  function localOf(px, py, o) {
    const c = Math.cos(o.a), s = Math.sin(o.a);
    const dx = px - o.x, dy = py - o.y;
    return { x: dx * c + dy * s, y: -dx * s + dy * c };
  }

  // ───── 층 설계 ─────
  // 층마다 칸 여유(gap)는 '양옆 차 사이 빈 공간 - 내 차 폭'(m)
  const FLOORS = [
    null,
    { kind: 'perp', gap: 1.2, aisle: 7.0, hint: '초록 칸에 차를 넣고 잠깐 멈추세요' },
    { kind: 'perp', gap: 1.0, aisle: 6.5, hint: '후진으로 넣으면 +30점!' },
    { kind: 'perp', gap: 0.8, aisle: 6.5, pillar: true, hint: '기둥 조심!' },
    { kind: 'perp', gap: 0.7, aisle: 6.5, pillar: true, skew: true, villain: true, hint: '선 넘은 차에 두 칸 차지한 차까지…' },
    { kind: 'perp', gap: 0.6, aisle: 6.5, dbl: true, hint: '이중주차! 막은 차를 손가락으로 밀어 치우세요' },
    { kind: 'perp', gap: 0.45, aisle: 6.5, kei: true, peds: true, hint: '경차 칸… 지나가는 주민도 조심!' },
    { kind: 'para', gap: 1.4, aisle: 6.5, hint: '벽 쪽 평행주차' },
  ];
  function floorSpec(n) {
    if (n < FLOORS.length) return FLOORS[n];
    const loop = n - FLOORS.length;                 // 0, 1, 2 …
    const base = FLOORS[4 + Math.floor(Math.random() * 4)];
    const tight = Math.min(0.3, 0.05 * (1 + Math.floor(loop / 2)));
    return Object.assign({}, base, {
      gap: Math.max(base.kind === 'para' ? 1.0 : 0.35, base.gap - tight),
      hint: '지하 ' + n + '층… 점점 좁아져요',
    });
  }

  let F = null; // 현재 층
  function slotY(i) { return -4 - (i * SW + Math.floor(i / 3) * PGAP) - SW / 2; }

  function parkedCar(x, y, a, opt = {}) {
    const L = opt.L || rnd(4.3, 4.9), Wd = opt.W || rnd(1.75, 1.9);
    return { kind: 'car', x, y, a, hx: L / 2, hy: Wd / 2, color: opt.color || pick(PARKED), tag: opt.tag || '' };
  }

  function buildFloor(n) {
    const sp = floorSpec(n);
    const A = sp.aisle, half = A / 2;
    const N = 9;
    const lenY = N * SW + 2 * PGAP;
    const top = -4 - lenY - 7;           // 위쪽 벽(돌아 나올 공간)
    const bottom = 5;                    // 아래쪽 벽(입구)
    const f = {
      n, sp, A, top, bottom,
      obs: [], slots: [], movers: [], decor: [], target: null, kei: false,
      xL: -(half + DEPTH), xR: half + DEPTH,
    };
    const side = Math.random() < 0.5 ? -1 : 1;     // 목표 칸이 있는 쪽 (-1 왼쪽, 1 오른쪽)
    let ti;
    if (sp.pillar) ti = pick([2, 3, 5, 6]);         // 기둥 바로 옆 칸
    else ti = pick([1, 4]);                          // 무리 가운데 칸
    if (sp.kind === 'para') ti = -1;

    // 벽
    const wallT = 0.6;
    f.obs.push({ kind: 'wall', x: 0, y: top - wallT / 2, a: 0, hx: 15, hy: wallT / 2 });
    f.obs.push({ kind: 'wall', x: 0, y: bottom + wallT / 2, a: 0, hx: 15, hy: wallT / 2 });

    for (const s of [-1, 1]) {
      const para = sp.kind === 'para' && s === side;
      const depth = para ? 2.3 : DEPTH;
      const wx = s * (half + depth + wallT / 2);
      f.obs.push({ kind: 'wall', x: wx, y: (top + bottom) / 2, a: 0, hx: wallT / 2, hy: (bottom - top) / 2 + 1 });
      if (s === -1) f.xL = -(half + depth); else f.xR = half + depth;

      if (para) {
        // 평행주차 줄: 차들이 길 방향으로 서 있고, 그 사이 한 칸이 비어 있다
        const cx = s * (half + 1.15);
        const gapLen = CAR.L + sp.gap;
        const ty = -4 - rnd(9, 13);
        const slot = { x: cx, y: ty, a: Math.PI / 2, hx: gapLen / 2 + 0.05, hy: 1.15, para: true };
        f.target = slot; f.slots.push(slot);
        // 앞뒤로 차를 줄지어 세운다
        let yb = ty + gapLen / 2;
        while (yb < bottom - 3) { const L = rnd(4.3, 4.9); f.obs.push(parkedCar(cx + rnd(-0.08, 0.08), yb + L / 2 + 0.2, -Math.PI / 2, { L })); yb += L + rnd(0.7, 1.4); }
        let yt = ty - gapLen / 2;
        while (yt > top + 4) { const L = rnd(4.3, 4.9); f.obs.push(parkedCar(cx + rnd(-0.08, 0.08), yt - L / 2 - 0.05, -Math.PI / 2, { L })); yt -= L + rnd(0.7, 1.4); }
        f.decor.push({ kind: 'paraLine', x: cx, s });
        continue;
      }

      for (let i = 0; i < N; i++) {
        const y = slotY(i), x = s * (half + DEPTH / 2);
        const slot = { x, y, a: 0, hx: DEPTH / 2, hy: SW / 2, side: s, i };
        f.slots.push(slot);
        if (s === side && i === ti) {
          if (sp.kei) { slot.hy = 2.3 / 2; f.kei = true; }
          f.target = slot;
        }
      }
      // 기둥: 무리 사이, 길 쪽 모서리
      for (let g = 1; g < 3; g++) {
        const y = slotY(g * 3 - 1) - SW / 2 - PGAP / 2;
        f.obs.push({ kind: 'pillar', x: s * (half + 0.45), y, a: 0, hx: 0.42, hy: 0.42 });
      }
    }

    // 세워진 차들
    {
      const T = f.target;
      for (const sl of f.slots) {
        if (sl === T || sl.para) continue;
        const nb = sl.side === T.side && Math.abs(sl.i - T.i) === 1;
        if (!nb && Math.random() < 0.04) continue;   // 드물게 빈칸(장애인 칸 표시)
        const a = (Math.random() < 0.5 ? 0 : Math.PI);
        const L = rnd(4.3, 4.9), Wd = rnd(1.75, 1.9);
        let y = sl.y + rnd(-0.12, 0.12);
        let ang = a;
        let x = sl.side * (sp.aisle / 2 + DEPTH - L / 2 - rnd(0.15, 0.4));
        if (nb) {
          // 목표 칸 쪽으로 붙은 이웃 차: 안쪽 끝이 (내 차 폭 + gap)/2 거리에
          const dir = Math.sign(sl.y - T.y);
          y = T.y + dir * ((CAR.W + sp.gap) / 2 + Wd / 2);
          if (sp.skew) { ang += rnd(0.05, 0.1) * (Math.random() < 0.5 ? 1 : -1); x += sl.side * -rnd(0.2, 0.5); y += dir * 0.12; }
        }
        f.obs.push(parkedCar(x, y, ang, { L, W: Wd }));
      }
      // 빈칸은 장애인 주차 칸으로 표시해서 '여긴 안 돼요'
      for (const sl of f.slots) {
        if (sl === T || sl.para) continue;
        const filled = f.obs.some(o => o.kind === 'car' && Math.abs(o.y - sl.y) < 1.2 && Math.sign(o.x) === sl.side);
        if (!filled) sl.blue = true;
      }
      if (sp.villain && !T.para) {
        // 맞은편, 한두 칸 위에 두 칸을 비스듬히 차지하고 길로 튀어나온 차
        const vi = clamp(T.i + 1, 0, N - 2);
        const s2 = -T.side;
        const vy = (slotY(vi) + slotY(vi + 1)) / 2;
        f.obs = f.obs.filter(o => !(o.kind === 'car' && Math.sign(o.x) === s2 && Math.abs(o.y - vy) < SW * 1.3));
        for (const sl of f.slots) if (sl.side === s2 && Math.abs(sl.y - vy) < SW * 1.3) sl.blue = false;
        const vx = s2 * (sp.aisle / 2 + DEPTH / 2 - 0.9);
        f.obs.push(parkedCar(vx, vy, (s2 > 0 ? Math.PI : 0) + s2 * 0.42, { L: 4.9, W: 1.9, color: '#111317', tag: 'villain' }));
      }
      if (sp.dbl && !T.para) {
        // 이중주차: 목표 칸 바로 앞 길에 서 있는 차. 손가락으로 위아래로 민다
        const x = T.side * (sp.aisle / 2 - 1.1);
        const c = parkedCar(x, T.y, -Math.PI / 2, { L: 4.6, W: 1.85, color: '#8a8f98', tag: 'dbl' });
        c.drag = true;
        f.obs.push(c);
        f.dbl = c;
      }
    }

    // 지나가는 주민·자전거
    if (sp.peds) {
      const T = f.target;
      f.movers.push({ kind: 'ped', x: 0, y: T.y + rnd(5, 7), a: 0, hx: 0.28, hy: 0.28, vx: 0.9, vy: 0, min: -half + 0.5, max: half - 0.5, axis: 'x', hit: 0, color: pick(['#e57a3a', '#3a8ee5', '#8e5ad8']) });
      f.movers.push({ kind: 'bike', x: -T.side * 1.6, y: top + 3, a: Math.PI / 2, hx: 0.9, hy: 0.3, vx: 0, vy: 2.2, min: top + 3, max: bottom - 2, axis: 'y', hit: 0, color: '#2b8f6b' });
    }

    // 바닥 얼룩(층마다 다르게)
    for (let k = 0; k < 18; k++) f.decor.push({ kind: 'stain', x: rnd(-8, 8), y: rnd(top, bottom), r: rnd(0.3, 1.2) });
    F = f;
  }

  // ───── 게임 상태 ─────
  const P = { x: 0, y: 2, a: -Math.PI / 2, v: 0, steer: 0, hx: CAR.L / 2, hy: CAR.W / 2 };
  let G = null;
  function newGame() {
    G = {
      state: 'play', time: START_TIME, score: 0, floor: 1, parked: 0, scrapes: 0, perfect: 0, rearIn: 0,
      floorScrapes: 0, floorTime: 0, hold: 0, touching: false, shake: 0, pops: [], toast: null,
      trans: 0, contUsed: false, why: '', beepT: 0, flash: 0,
    };
    startFloor(1);
  }
  function startFloor(n) {
    buildFloor(n);
    if (n > 1) G.time = Math.max(G.time, MIN_FLOOR_TIME);
    G.floor = n; G.floorScrapes = 0; G.floorTime = 0; G.hold = 0;
    P.x = 0; P.y = 2.2; P.a = -Math.PI / 2; P.v = 0; P.steer = 0; wheelVal = 0;
    camY = P.y - 4;
    showToast('지하 ' + n + '층 · ' + F.sp.hint, 3);
  }
  function showToast(text, dur = 2) { if (G) G.toast = { text, t: dur }; }
  function pop(text, color = '#fff', big = false) { G.pops.push({ text, color, t: 0, big }); }

  // ───── 입력 ─────
  let fwd = false, rev = false, wheelVal = 0, wheelHeld = false;
  const keys = {};
  function bindPedal(el, set) {
    const on = e => { e.preventDefault(); audio(); set(true); el.classList.add('on'); };
    const off = e => { e.preventDefault(); set(false); el.classList.remove('on'); };
    el.addEventListener('pointerdown', e => { el.setPointerCapture(e.pointerId); on(e); });
    el.addEventListener('pointerup', off);
    el.addEventListener('pointercancel', off);
    el.addEventListener('lostpointercapture', off);
    el.addEventListener('contextmenu', e => e.preventDefault());
  }
  bindPedal($('btnFwd'), v => { fwd = v; });
  bindPedal($('btnRev'), v => { rev = v; });

  const wheelBox = $('wheelBox'), wheelEl = $('wheel');
  let wStartX = 0, wStartVal = 0, wPid = null;
  wheelBox.addEventListener('pointerdown', e => {
    e.preventDefault(); audio();
    wPid = e.pointerId; wheelBox.setPointerCapture(e.pointerId);
    wStartX = e.clientX; wStartVal = wheelVal; wheelHeld = true;
  });
  wheelBox.addEventListener('pointermove', e => {
    if (e.pointerId !== wPid) return;
    wheelVal = clamp(wStartVal + (e.clientX - wStartX) / 75, -1, 1);
  });
  const wEnd = e => { if (e.pointerId === wPid) { wPid = null; wheelHeld = false; } };
  wheelBox.addEventListener('pointerup', wEnd);
  wheelBox.addEventListener('pointercancel', wEnd);
  wheelBox.addEventListener('lostpointercapture', wEnd);

  window.addEventListener('keydown', e => {
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', ' '].includes(e.key)) e.preventDefault();
    keys[e.key] = true; audio();
  });
  window.addEventListener('keyup', e => { keys[e.key] = false; });
  window.addEventListener('blur', () => { for (const k in keys) keys[k] = false; fwd = rev = false; });

  // 이중주차 차 끌기
  let drag = null;
  function toWorld(cx, cy) { return { x: (cx - W / 2) / SC, y: (cy - HUD) / SC + camY }; }
  cv.addEventListener('pointerdown', e => {
    audio();
    if (!G || G.state !== 'play' || !F.dbl) return;
    const r = cv.getBoundingClientRect();
    const w = toWorld(e.clientX - r.left, e.clientY - r.top);
    if (pointDist(w.x, w.y, F.dbl) < 0.8) {
      drag = { pid: e.pointerId, y0: w.y, cy0: F.dbl.y };
      cv.setPointerCapture(e.pointerId);
    }
  });
  cv.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.pid) return;
    const r = cv.getBoundingClientRect();
    const w = toWorld(e.clientX - r.left, e.clientY - r.top);
    const c = F.dbl, oldY = c.y;
    const want = drag.cy0 + (w.y - drag.y0);
    // 조금씩 옮기며 다른 것과 겹치면 멈춘다
    const steps = Math.ceil(Math.abs(want - c.y) / 0.05);
    for (let k = 0; k < steps; k++) {
      const ny = c.y + Math.sign(want - c.y) * Math.min(0.05, Math.abs(want - c.y));
      const prev = c.y; c.y = ny;
      if (overlap(c, P) || F.obs.some(o => o !== c && overlap(c, o))) { c.y = prev; break; }
    }
    if (Math.abs(c.y - oldY) > 0.001) c.moved = true;
  });
  const dEnd = e => { if (drag && e.pointerId === drag.pid) drag = null; };
  cv.addEventListener('pointerup', dEnd);
  cv.addEventListener('pointercancel', dEnd);

  // ───── 물리 ─────
  function hitsAny(o) {
    for (const b of F.obs) if (overlap(o, b)) return b;
    return null;
  }
  function stepCar(dt) {
    const kF = fwd || keys.ArrowUp, kR = rev || keys.ArrowDown;
    // 핸들: 키보드는 누르는 동안 꺾이고, 떼면 가운데로
    const kL = keys.ArrowLeft, kRt = keys.ArrowRight;
    if (kL || kRt) wheelVal = clamp(wheelVal + (kRt ? 1 : -1) * 2.2 * dt, -1, 1);
    else if (!wheelHeld) wheelVal = Math.abs(wheelVal) < 1.2 * dt ? 0 : wheelVal - Math.sign(wheelVal) * 1.2 * dt;
    P.steer = wheelVal * CAR.MAXST;

    let target = 0;
    if (kF && !kR) target = VF; else if (kR && !kF) target = -VR;
    const acc = target === 0 ? 9 : 3.2;
    if (P.v < target) P.v = Math.min(target, P.v + acc * dt); else P.v = Math.max(target, P.v - acc * dt);
    if (Math.abs(P.v) < 1e-3) { P.v = 0; G.touching = false; return; }

    // 뒷바퀴 축 기준 자전거 모형
    const n = Math.max(1, Math.ceil(Math.abs(P.v) * dt / 0.03));
    const h = dt / n;
    for (let k = 0; k < n; k++) {
      const c = Math.cos(P.a), s = Math.sin(P.a);
      let rx = P.x - c * CAR.REAR, ry = P.y - s * CAR.REAR;
      rx += P.v * c * h; ry += P.v * s * h;
      const na = P.a + P.v / CAR.WB * Math.tan(P.steer) * h;
      const nx = rx + Math.cos(na) * CAR.REAR, ny = ry + Math.sin(na) * CAR.REAR;
      const test = { x: nx, y: ny, a: na, hx: P.hx, hy: P.hy };
      const hit = hitsAny(test);
      if (hit) {
        if (!G.touching) scrape(hit);
        G.touching = true;
        P.v = 0;
        return;
      }
      P.x = nx; P.y = ny; P.a = na;
    }
    G.touching = false;
  }

  function scrape(hit) {
    G.scrapes++; G.floorScrapes++;
    G.shake = 0.35; G.flash = 0.25;
    thud();
    if (navigator.vibrate) { try { navigator.vibrate(80); } catch (e) { /* 무시 */ } }
    const what = hit.kind === 'pillar' ? '기둥' : hit.kind === 'wall' ? '벽' : '옆 차';
    pop(what + ' 쿵! 보험료 +20%', '#ff8a6a');
    if (G.scrapes >= MAX_SCRAPE) endGame('보험사에서 전화가 왔어요 📞');
  }

  function stepMovers(dt) {
    for (const m of F.movers) {
      if (m.hit > 0) { m.hit -= dt; continue; }
      const old = { x: m.x, y: m.y };
      if (m.axis === 'x') {
        m.x += m.vx * dt;
        if (m.x > m.max || m.x < m.min) { m.vx = -m.vx; m.x = clamp(m.x, m.min, m.max); }
        m.a = m.vx > 0 ? 0 : Math.PI;
      } else {
        m.y += m.vy * dt;
        if (m.y > m.max) m.y = m.min;
      }
      if (overlap(m, P)) {
        m.x = old.x; m.y = old.y;
        m.hit = 1.6;
        G.time = Math.max(0, G.time - 5);
        pop((m.kind === 'ped' ? '어이쿠! ' : '따르릉! ') + '−5초', '#ffd34d');
        tone(520, 0.15, 0.1, 'triangle');
      }
    }
  }

  // 주차 판정
  function parkState() {
    const T = F.target;
    const pts = corners(P);
    let inside = true;
    for (const p of pts) {
      const l = localOf(p.x, p.y, T);
      if (Math.abs(l.x) > T.hx + 0.05 || Math.abs(l.y) > T.hy + 0.05) { inside = false; break; }
    }
    let d = Math.abs(angDiff(P.a, T.a));
    d = Math.min(d, Math.PI - d);
    return { inside, ang: d, ok: inside && d < ANG_OK };
  }

  function succeed() {
    const T = F.target;
    const ps = parkState();
    const l = localOf(P.x, P.y, T);
    const latRoom = Math.max(0.05, T.hy - CAR.W / 2);
    const lat = clamp(Math.abs(l.y) / latRoom, 0, 1);
    const acc = Math.round(100 * (1 - 0.55 * lat - 0.45 * (ps.ang / ANG_OK)));
    // 후진 주차: 차 앞이 길 쪽을 보고 있으면
    let rearIn;
    if (T.para) rearIn = false;
    else { const facing = Math.cos(P.a) * Math.sign(T.x); rearIn = facing < 0; }
    let add = 100;
    const lines = [];
    if (acc >= 90) { add += 50; G.perfect++; lines.push(['한 번에 쏙!', '#7dffb0']); }
    if (rearIn) { add += 30; G.rearIn++; lines.push(['후진 주차 +30', '#9fd0ff']); }
    if (G.floorTime < 10) { add += 30; lines.push(['빠름 +30', '#ffe27a']); }
    if (G.floorScrapes === 0) { add += 20; lines.push(['긁힘 없음 +20', '#ffffff']); }
    G.score += add; G.parked++;
    const plus = addTime(G.floor + 1);
    G.time += plus;
    G.lastAcc = acc;
    ding();
    pop('딸깍! +' + add + '점 · +' + plus + '초', '#7dffb0', true);
    lines.forEach((ln, k) => setTimeout(() => pop(ln[0], ln[1]), 250 * (k + 1)));
    G.state = 'trans'; G.trans = 0;
  }

  function endGame(why) {
    if (G.state === 'over') return;
    G.state = 'over'; G.why = why;
    fwd = rev = false;
    document.querySelectorAll('.pedal').forEach(b => b.classList.remove('on'));
    setTimeout(showResult, 900);
  }

  // ───── 칭호 ─────
  function rankTitle() {
    const n = G.parked, sc = G.scrapes;
    if (sc >= MAX_SCRAPE) return n <= 2 ? ['보험사가 제일 아끼는 고객', '오늘도 보험사에 큰 기여를 하셨습니다.'] : ['벽과 친한 사람', '주차는 했는데… 차가 좀 아파요.'];
    if (n >= 8 && sc <= 1) return ['주차의 신', '이 정도면 경비 아저씨도 박수 칩니다.'];
    if (n >= 6) return ['베테랑 기사님', '좁은 칸도 문제없는 노련한 손놀림.'];
    if (n >= 4) return ['평범한 주민', '이중주차도 밀어 봤다면 이미 생활의 달인.'];
    if (n >= 2 && G.rearIn === 0) return ['후진은 무서워', '앞으로만 넣는 정직한 운전.'];
    return ['초보운전 스티커', '천천히 하셔도 됩니다. 뒤차가 기다려 줄 거예요.'];
  }

  function showResult() {
    const [t, d] = rankTitle();
    G.rank = t;
    const deep = G.parked > 0 ? '지하 ' + G.parked + '층까지' : '지하 1층에서';
    $('resWhy').textContent = G.why;
    $('resTitle').textContent = t;
    $('resDesc').textContent = d;
    const rows = [
      ['주차한 칸', G.parked + '칸 (' + deep + ')'],
      ['한 번에 쏙', G.perfect + '번'],
      ['후진 주차', G.rearIn + '번'],
      ['긁힘', G.scrapes + '번'],
    ];
    $('resTable').innerHTML = rows.map(r => '<tr><td>' + r[0] + '</td><td>' + r[1] + '</td></tr>').join('') +
      '<tr class="total"><td>점수</td><td>' + G.score.toLocaleString('ko-KR') + '점</td></tr>';
    let rec = '';
    if (G.score > save.best) { save.best = G.score; rec = '🎉 내 최고 기록!'; }
    save.bestFloor = Math.max(save.bestFloor, G.parked);
    save.plays++;
    store();
    $('resNew').textContent = rec;
    $('btnCont').classList.toggle('hide', G.contUsed || G.parked < 1);
    show('result');
  }

  // ───── 그리기 ─────
  let camY = 0;
  const X = x => W / 2 + x * SC;
  const Y = y => HUD + (y - camY) * SC;

  function rr(x, y, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }

  function drawCar(o, body, roof, player) {
    ctx.save();
    ctx.translate(X(o.x), Y(o.y)); ctx.rotate(o.a); ctx.scale(SC, SC);
    const L = o.hx * 2, Wd = o.hy * 2;
    // 그림자
    ctx.fillStyle = 'rgba(0,0,0,.28)'; rr(-L / 2 + 0.08, -Wd / 2 + 0.12, L, Wd, 0.45); ctx.fill();
    // 바퀴
    ctx.fillStyle = '#15171a';
    const fa = player ? P.steer : 0;
    for (const [wx, wy, st] of [[L / 2 - 0.95, -Wd / 2, fa], [L / 2 - 0.95, Wd / 2, fa], [-L / 2 + 0.9, -Wd / 2, 0], [-L / 2 + 0.9, Wd / 2, 0]]) {
      ctx.save(); ctx.translate(wx, wy); ctx.rotate(st); ctx.fillRect(-0.33, -0.13, 0.66, 0.26); ctx.restore();
    }
    // 몸통
    ctx.fillStyle = body; rr(-L / 2, -Wd / 2, L, Wd, 0.42); ctx.fill();
    ctx.lineWidth = 0.05; ctx.strokeStyle = 'rgba(0,0,0,.35)'; ctx.stroke();
    // 앞·뒤 유리와 지붕
    ctx.fillStyle = '#26303b';
    rr(L / 2 - 1.75, -Wd / 2 + 0.2, 0.7, Wd - 0.4, 0.18); ctx.fill();       // 앞 유리
    rr(-L / 2 + 0.65, -Wd / 2 + 0.25, 0.5, Wd - 0.5, 0.15); ctx.fill();     // 뒷 유리
    ctx.fillStyle = roof; rr(-L / 2 + 1.15, -Wd / 2 + 0.22, L - 2.9, Wd - 0.44, 0.2); ctx.fill();
    // 빛 반사
    ctx.fillStyle = 'rgba(255,255,255,.25)'; rr(L / 2 - 1.65, -Wd / 2 + 0.28, 0.18, Wd - 0.56, 0.08); ctx.fill();
    // 전조등·후미등
    ctx.fillStyle = '#fff7c2';
    ctx.fillRect(L / 2 - 0.12, -Wd / 2 + 0.15, 0.1, 0.38); ctx.fillRect(L / 2 - 0.12, Wd / 2 - 0.53, 0.1, 0.38);
    const braking = player && P.v === 0;
    const reversing = player && (P.v < 0);
    ctx.fillStyle = reversing ? '#ffffff' : braking ? '#ff3b2f' : '#a3231b';
    ctx.fillRect(-L / 2 + 0.02, -Wd / 2 + 0.15, 0.1, 0.38); ctx.fillRect(-L / 2 + 0.02, Wd / 2 - 0.53, 0.1, 0.38);
    // 사이드 미러
    ctx.fillStyle = body;
    ctx.fillRect(L / 2 - 1.75, -Wd / 2 - 0.16, 0.22, 0.18); ctx.fillRect(L / 2 - 1.75, Wd / 2 - 0.02, 0.22, 0.18);
    if (player) { ctx.lineWidth = 0.08; ctx.strokeStyle = '#ffcf3a'; rr(-L / 2 - 0.08, -Wd / 2 - 0.08, L + 0.16, Wd + 0.16, 0.5); ctx.stroke(); }
    ctx.restore();
  }

  function drawStripes(x, y, w, h) {
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, w, h); ctx.clip();
    ctx.fillStyle = '#f2c31b'; ctx.fillRect(x, y, w, h);
    ctx.fillStyle = '#1f1f1f';
    const st = Math.max(6, SC * 0.35);
    for (let k = -h; k < w + h; k += st * 2) { ctx.beginPath(); ctx.moveTo(x + k, y); ctx.lineTo(x + k + st, y); ctx.lineTo(x + k + st - h, y + h); ctx.lineTo(x + k - h, y + h); ctx.fill(); }
    ctx.restore();
  }

  function draw(now) {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.fillStyle = '#1d2128'; ctx.fillRect(0, 0, W, H);
    if (!F) return;
    ctx.save();
    if (G && G.shake > 0) ctx.translate(rnd(-1, 1) * G.shake * 14, rnd(-1, 1) * G.shake * 14);

    // 바닥
    ctx.fillStyle = '#6a7079';
    ctx.fillRect(X(F.xL), Y(F.top), (F.xR - F.xL) * SC, (F.bottom - F.top) * SC);
    // 통로(조금 더 매끈한 에폭시 초록)
    ctx.fillStyle = '#4f7a66';
    ctx.fillRect(X(-F.A / 2), Y(F.top), F.A * SC, (F.bottom - F.top) * SC);
    for (const d of F.decor) if (d.kind === 'stain') {
      ctx.fillStyle = 'rgba(0,0,0,.07)'; ctx.beginPath(); ctx.ellipse(X(d.x), Y(d.y), d.r * SC, d.r * 0.6 * SC, 0, 0, 7); ctx.fill();
    }
    // 통로 가운데 화살표
    ctx.fillStyle = 'rgba(255,255,255,.55)';
    for (let y = F.bottom - 3; y > F.top + 2; y -= 7) {
      const cx = X(0), cy = Y(y), s = SC;
      ctx.beginPath(); ctx.moveTo(cx, cy - 1.1 * s); ctx.lineTo(cx + 0.55 * s, cy - 0.3 * s); ctx.lineTo(cx + 0.2 * s, cy - 0.3 * s);
      ctx.lineTo(cx + 0.2 * s, cy + 0.9 * s); ctx.lineTo(cx - 0.2 * s, cy + 0.9 * s); ctx.lineTo(cx - 0.2 * s, cy - 0.3 * s); ctx.lineTo(cx - 0.55 * s, cy - 0.3 * s); ctx.fill();
    }
    // 주차 칸
    const blink = 0.5 + 0.5 * Math.sin(now / 230);
    for (const sl of F.slots) {
      ctx.save(); ctx.translate(X(sl.x), Y(sl.y)); ctx.rotate(sl.a);
      const w = sl.hx * 2 * SC, h = sl.hy * 2 * SC;
      if (sl === F.target) {
        ctx.fillStyle = 'rgba(63,196,119,' + (0.28 + 0.3 * blink) + ')'; ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.fillStyle = 'rgba(255,255,255,.9)'; ctx.font = '800 ' + Math.round(SC * (F.kei ? 0.7 : 1.1)) + 'px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.save(); ctx.rotate(-sl.a);
        ctx.fillText(F.kei ? '경차' : 'P', 0, 0); ctx.restore();
      } else if (sl.blue) {
        ctx.fillStyle = 'rgba(60,110,220,.35)'; ctx.fillRect(-w / 2, -h / 2, w, h);
        ctx.fillStyle = 'rgba(255,255,255,.8)'; ctx.font = Math.round(SC * 1.0) + 'px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('♿', 0, 0);
      }
      ctx.strokeStyle = sl === F.target ? '#ffffff' : 'rgba(255,255,255,.75)'; ctx.lineWidth = Math.max(1.5, SC * 0.1);
      if (sl.para) { ctx.strokeRect(-w / 2, -h / 2, w, h); }
      else {
        // 길 쪽은 열린 칸 (양옆과 안쪽 선)
        const inner = sl.side > 0 ? -w / 2 : w / 2;
        ctx.beginPath(); ctx.moveTo(inner, -h / 2); ctx.lineTo(-inner, -h / 2); ctx.lineTo(-inner, h / 2); ctx.lineTo(inner, h / 2); ctx.stroke();
      }
      ctx.restore();
    }
    // 평행주차 줄 선
    for (const d of F.decor) if (d.kind === 'paraLine') {
      ctx.strokeStyle = 'rgba(255,255,255,.6)'; ctx.lineWidth = Math.max(1.5, SC * 0.1);
      ctx.beginPath(); ctx.moveTo(X(d.x - d.s * 1.15), Y(F.top)); ctx.lineTo(X(d.x - d.s * 1.15), Y(F.bottom)); ctx.stroke();
    }
    // 벽·기둥
    for (const o of F.obs) {
      if (o.kind === 'wall') {
        const x = X(o.x - o.hx), y = Y(o.y - o.hy), w = o.hx * 2 * SC, h = o.hy * 2 * SC;
        ctx.fillStyle = '#3a3f47'; ctx.fillRect(x, y, w, h);
        // 길 쪽 가장자리 줄무늬
        const t = SC * 0.18;
        if (o.hx > o.hy) drawStripes(x, o.y < 0 ? y + h - t : y, w, t);
        else drawStripes(o.x < 0 ? x + w - t : x, y, t, h);
      } else if (o.kind === 'pillar') {
        const x = X(o.x - o.hx), y = Y(o.y - o.hy), w = o.hx * 2 * SC;
        ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.fillRect(x + 3, y + 4, w, w);
        drawStripes(x, y, w, w);
        ctx.fillStyle = '#d7dadf'; ctx.fillRect(x + w * 0.2, y + w * 0.2, w * 0.6, w * 0.6);
        ctx.fillStyle = '#4a4f57'; ctx.font = '700 ' + Math.round(w * 0.3) + 'px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText('B' + F.n, x + w / 2, y + w / 2 + 1);
      }
    }
    // 입구 표시
    ctx.fillStyle = 'rgba(255,255,255,.75)'; ctx.font = '700 ' + Math.round(SC * 0.42) + 'px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('▲ 입구 · 지하 ' + F.n + '층', X(0), Y(F.bottom + 0.32));

    // 세워진 차들
    for (const o of F.obs) if (o.kind === 'car') {
      const roof = shade(o.color, 0.12);
      drawCar(o, o.color, roof, false);
      if (o.tag === 'dbl') {
        ctx.fillStyle = '#fff'; ctx.font = '800 ' + Math.round(SC * 0.55) + 'px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText(o.moved ? '' : '👆 위아래로 밀기', X(o.x), Y(o.y + o.hx + 0.6));
        ctx.fillText('N', X(o.x), Y(o.y) + 4);
      }
      if (o.tag === 'villain') {
        ctx.font = Math.round(SC * 0.9) + 'px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('😤', X(o.x), Y(o.y) + 6);
      }
    }
    // 주민·자전거
    for (const m of F.movers) {
      ctx.save(); ctx.translate(X(m.x), Y(m.y)); ctx.rotate(m.a);
      if (m.kind === 'ped') {
        ctx.fillStyle = 'rgba(0,0,0,.25)'; ctx.beginPath(); ctx.ellipse(2, 3, SC * 0.35, SC * 0.3, 0, 0, 7); ctx.fill();
        ctx.fillStyle = m.color; ctx.beginPath(); ctx.ellipse(0, 0, SC * 0.22, SC * 0.34, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#3a2a1e'; ctx.beginPath(); ctx.arc(0, 0, SC * 0.16, 0, 7); ctx.fill();
      } else {
        ctx.strokeStyle = '#222'; ctx.lineWidth = SC * 0.1;
        ctx.beginPath(); ctx.moveTo(-SC * 0.8, 0); ctx.lineTo(SC * 0.8, 0); ctx.stroke();
        ctx.fillStyle = m.color; ctx.beginPath(); ctx.ellipse(0, 0, SC * 0.25, SC * 0.3, 0, 0, 7); ctx.fill();
        ctx.fillStyle = '#3a2a1e'; ctx.beginPath(); ctx.arc(SC * 0.1, 0, SC * 0.15, 0, 7); ctx.fill();
      }
      ctx.restore();
      if (m.hit > 0) bubble(X(m.x), Y(m.y) - SC * 0.8, m.kind === 'ped' ? '어이쿠!' : '따르릉!');
    }

    // 후진 가이드선
    if (G && G.state === 'play' && (P.v < 0 || rev || keys.ArrowDown)) drawGuide();

    // 내 차
    const col = COLORS[save.color] || COLORS[0];
    drawCar(P, col.body, col.roof, true);

    // 주차 진행 원
    if (G && G.hold > 0 && G.state === 'play') {
      ctx.strokeStyle = '#7dffb0'; ctx.lineWidth = 5; ctx.lineCap = 'round';
      ctx.beginPath(); ctx.arc(X(P.x), Y(P.y), SC * 1.2, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * (G.hold / HOLD)); ctx.stroke();
    }
    ctx.restore();

    // 목표가 화면 밖이면 화살표
    if (G && G.state === 'play') {
      const ty = Y(F.target.y);
      if (ty < HUD + 10 || ty > H - 10) {
        const up = ty < HUD + 10;
        const ax = X(F.target.x), ay = up ? HUD + 22 : H - 22;
        ctx.fillStyle = '#3fc477';
        ctx.beginPath();
        if (up) { ctx.moveTo(ax, ay - 12); ctx.lineTo(ax + 12, ay + 6); ctx.lineTo(ax - 12, ay + 6); }
        else { ctx.moveTo(ax, ay + 12); ctx.lineTo(ax + 12, ay - 6); ctx.lineTo(ax - 12, ay - 6); }
        ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = '700 12px sans-serif'; ctx.textAlign = 'center';
        ctx.fillText('빈칸', ax, up ? ay + 20 : ay - 14);
      }
    }

    // 붉은 번쩍
    if (G && G.flash > 0) { ctx.fillStyle = 'rgba(255,60,40,' + G.flash + ')'; ctx.fillRect(0, 0, W, H); }

    drawHud();
    drawSensor();

    // 떠오르는 글자
    if (G) {
      let k = 0;
      for (const p of G.pops) {
        const a = clamp(1.6 - p.t, 0, 1);
        ctx.globalAlpha = a;
        ctx.font = '800 ' + (p.big ? 22 : 17) + 'px sans-serif'; ctx.textAlign = 'center';
        ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(0,0,0,.7)';
        const y = H * 0.38 - p.t * 30 + k * 26;
        ctx.strokeText(p.text, W / 2, y); ctx.fillStyle = p.color; ctx.fillText(p.text, W / 2, y);
        ctx.globalAlpha = 1; k++;
      }
      if (G.toast) {
        const a = clamp(G.toast.t * 2, 0, 1);
        ctx.globalAlpha = a;
        ctx.font = '700 15px sans-serif'; ctx.textAlign = 'center';
        const tw = Math.min(W - 24, ctx.measureText(G.toast.text).width + 28);
        ctx.fillStyle = 'rgba(20,24,30,.85)'; rr(W / 2 - tw / 2, HUD + 10, tw, 34, 17); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.textBaseline = 'middle'; ctx.fillText(G.toast.text, W / 2, HUD + 27);
        ctx.textBaseline = 'alphabetic'; ctx.globalAlpha = 1;
      }
      if (G.state === 'trans') {
        const a = clamp((G.trans - 0.6) / 0.4, 0, 1);
        ctx.fillStyle = 'rgba(10,12,16,' + a + ')'; ctx.fillRect(0, 0, W, H);
        if (a > 0.3) {
          ctx.globalAlpha = a; ctx.fillStyle = '#fff'; ctx.font = '800 26px sans-serif'; ctx.textAlign = 'center';
          ctx.fillText('지하 ' + (G.floor + 1) + '층으로…', W / 2, H / 2); ctx.globalAlpha = 1;
        }
      }
    }
  }

  function bubble(x, y, text) {
    ctx.font = '700 13px sans-serif'; ctx.textAlign = 'center';
    const w = ctx.measureText(text).width + 14;
    ctx.fillStyle = '#fff'; rr(x - w / 2, y - 22, w, 22, 10); ctx.fill();
    ctx.fillStyle = '#222'; ctx.textBaseline = 'middle'; ctx.fillText(text, x, y - 11); ctx.textBaseline = 'alphabetic';
  }

  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const f = c => clamp(Math.round(c + (255 - c) * amt), 0, 255);
    return 'rgb(' + f(n >> 16) + ',' + f((n >> 8) & 255) + ',' + f(n & 255) + ')';
  }

  // 후진할 때 차 뒤로 그려지는 예상 경로
  function drawGuide() {
    const sim = { x: P.x, y: P.y, a: P.a };
    const left = [], right = [];
    for (let k = 0; k <= 30; k++) {
      const c = Math.cos(sim.a), s = Math.sin(sim.a);
      const bx = sim.x - c * CAR.L / 2, by = sim.y - s * CAR.L / 2;
      left.push([bx - s * CAR.W / 2, by + c * CAR.W / 2]);
      right.push([bx + s * CAR.W / 2, by - c * CAR.W / 2]);
      // 0.1m 뒤로
      let rx = sim.x - c * CAR.REAR - c * 0.1, ry = sim.y - s * CAR.REAR - s * 0.1;
      sim.a += -0.1 / CAR.WB * Math.tan(P.steer);
      sim.x = rx + Math.cos(sim.a) * CAR.REAR; sim.y = ry + Math.sin(sim.a) * CAR.REAR;
    }
    ctx.lineWidth = 3; ctx.lineCap = 'round';
    for (const line of [left, right]) {
      for (let k = 1; k < line.length; k++) {
        ctx.strokeStyle = k < 10 ? 'rgba(255,70,50,.9)' : k < 20 ? 'rgba(255,210,60,.85)' : 'rgba(110,230,140,.8)';
        ctx.beginPath(); ctx.moveTo(X(line[k - 1][0]), Y(line[k - 1][1])); ctx.lineTo(X(line[k][0]), Y(line[k][1])); ctx.stroke();
      }
    }
  }

  // 센서: 움직이는 쪽 범퍼와 가장 가까운 장애물 거리
  let sensorD = 9;
  function measureSensor() {
    const dirSign = (P.v < 0 || ((rev || keys.ArrowDown) && !(fwd || keys.ArrowUp))) ? -1 : 1;
    const c = Math.cos(P.a), s = Math.sin(P.a);
    let best = 9;
    for (let k = -2; k <= 2; k++) {
      const off = k / 2 * (CAR.W / 2);
      const px = P.x + c * dirSign * CAR.L / 2 - s * off, py = P.y + s * dirSign * CAR.L / 2 + c * off;
      for (const o of F.obs) best = Math.min(best, pointDist(px, py, o));
    }
    // 옆면도 조금 본다
    for (const t of [-0.35, 0, 0.35]) for (const sd of [-1, 1]) {
      const px = P.x + c * t * CAR.L - s * sd * CAR.W / 2, py = P.y + s * t * CAR.L + c * sd * CAR.W / 2;
      for (const o of F.obs) best = Math.min(best, pointDist(px, py, o) + 0.15);
    }
    return best;
  }
  function drawSensor() {
    if (!G || G.state !== 'play') return;
    if (sensorD > 1.4) return;
    const lvl = sensorD < 0.3 ? 3 : sensorD < 0.6 ? 2 : sensorD < 1.0 ? 1 : 0;
    const colors = ['#7dd87d', '#ffd34d', '#ff9a3c', '#ff4a3a'];
    const x = 18, y = H - 34;
    ctx.fillStyle = 'rgba(20,24,30,.7)'; rr(x - 8, y - 14, 64, 40, 10); ctx.fill();
    for (let k = 0; k < 4; k++) {
      ctx.fillStyle = k <= lvl ? colors[k] : 'rgba(255,255,255,.15)';
      ctx.fillRect(x + k * 12, y + 6 - k * 4, 9, 8 + k * 4);
    }
    ctx.fillStyle = '#fff'; ctx.font = '700 10px sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(Math.round(sensorD * 100) + 'cm', x, y - 2);
  }

  function drawHud() {
    ctx.fillStyle = '#20252c'; ctx.fillRect(0, 0, W, HUD);
    ctx.fillStyle = '#3a404a'; ctx.fillRect(0, HUD - 3, W, 3);
    if (!G) return;
    // 층
    ctx.fillStyle = '#ffcf3a'; rr(10, 10, 48, 36, 8); ctx.fill();
    ctx.fillStyle = '#1d2128'; ctx.font = '900 20px sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('B' + G.floor, 34, 29);
    // 시간
    const t = Math.max(0, G.time);
    ctx.fillStyle = t < 10 ? (Math.floor(t * 4) % 2 ? '#ff6b5a' : '#fff') : '#fff';
    ctx.font = '900 26px sans-serif'; ctx.textAlign = 'left';
    ctx.fillText(Math.ceil(t) + '초', 68, 30);
    // 점수
    ctx.fillStyle = '#c9d1db'; ctx.font = '700 12px sans-serif';
    ctx.fillText('점수', W / 2 - 4, 20);
    ctx.fillStyle = '#fff'; ctx.font = '800 17px sans-serif';
    ctx.fillText(G.score.toLocaleString('ko-KR'), W / 2 - 4, 38);
    // 보험료
    const bx = W - 104;
    ctx.fillStyle = '#c9d1db'; ctx.font = '700 12px sans-serif'; ctx.fillText('보험료', bx, 20);
    for (let k = 0; k < MAX_SCRAPE; k++) {
      ctx.fillStyle = k < G.scrapes ? '#ff5a45' : 'rgba(255,255,255,.18)';
      rr(bx + k * 19, 30, 15, 12, 3); ctx.fill();
    }
    ctx.textBaseline = 'alphabetic';
  }

  // ───── 메인 루프 ─────
  let last = 0;
  function loop(now) {
    const dt = Math.min(0.05, (now - last) / 1000 || 0);
    last = now;
    if (G) update(dt);
    draw(now);
    // 핸들 그림
    wheelEl.style.transform = 'rotate(' + (wheelVal * 200) + 'deg)';
    requestAnimationFrame(loop);
  }

  function update(dt) {
    G.shake = Math.max(0, G.shake - dt);
    G.flash = Math.max(0, G.flash - dt);
    for (const p of G.pops) p.t += dt;
    G.pops = G.pops.filter(p => p.t < 1.6);
    if (G.toast) { G.toast.t -= dt; if (G.toast.t <= 0) G.toast = null; }

    if (G.state === 'play') {
      G.time -= dt; G.floorTime += dt;
      stepCar(dt);
      stepMovers(dt);
      const ps = parkState();
      if (ps.ok && P.v === 0) {
        G.hold += dt;
        if (G.hold >= HOLD) succeed();
      } else G.hold = 0;
      // 센서 소리
      const moving = P.v !== 0 || fwd || rev || keys.ArrowUp || keys.ArrowDown;
      sensorD = moving ? measureSensor() : 9;
      if (sensorD < 1.4) {
        G.beepT -= dt;
        const iv = sensorD < 0.3 ? 0.09 : sensorD < 0.6 ? 0.18 : sensorD < 1.0 ? 0.32 : 0.55;
        if (G.beepT <= 0) { beep(); G.beepT = iv; }
      } else G.beepT = 0;
      if (G.time <= 0 && G.state === 'play') { G.time = 0; endGame('퇴근 시간 끝! ⏰'); }
    } else if (G.state === 'trans') {
      G.trans += dt;
      if (G.trans >= 1.3) {
        G.state = 'play';
        startFloor(G.floor + 1);
      }
    }
    // 카메라: 차를 화면 아래쪽 2/3 지점에
    const viewH = (H - HUD) / SC;
    const want = P.y - viewH * 0.62;
    camY += (want - camY) * Math.min(1, dt * 5);
    camY = clamp(camY, F.top - 1, F.bottom + 1 - viewH);
  }

  // ───── 화면 전환 ─────
  function show(id) { document.querySelectorAll('.overlay').forEach(o => o.classList.toggle('show', o.id === id)); }
  function hideAll() { document.querySelectorAll('.overlay').forEach(o => o.classList.remove('show')); }
  document.querySelectorAll('[data-close]').forEach(b => b.addEventListener('click', () => {
    const id = b.getAttribute('data-close');
    $(id).classList.remove('show');
    if (id === 'how' && (!G || G.state !== 'play')) show('title');
    if (id === 'cardBox') show('result');
  }));

  function renderTitle() {
    const box = $('colors'); box.innerHTML = '';
    COLORS.forEach((c, i) => {
      const b = document.createElement('button');
      b.style.background = c.body; b.title = c.name; b.setAttribute('aria-label', c.name);
      if (i === save.color) b.classList.add('on');
      b.onclick = () => { save.color = i; store(); renderTitle(); };
      box.appendChild(b);
    });
    $('best').innerHTML = save.best > 0 ? '내 최고 기록 <b>' + save.best.toLocaleString('ko-KR') + '점</b> · 지하 ' + save.bestFloor + '층까지' : '남은 빈칸은 딱 하나. 긁지 말고 한 번에!';
  }

  $('btnStart').onclick = () => { audio(); hideAll(); newGame(); };
  $('btnHow').onclick = () => show('how');
  $('btnAgain').onclick = () => { window.Ads.interstitial(() => { hideAll(); newGame(); }); };
  $('btnHome').onclick = () => { G = null; renderTitle(); buildFloor(1); P.x = 0; P.y = 2.2; P.a = -Math.PI / 2; camY = P.y - 10; show('title'); };
  $('btnCont').onclick = () => {
    window.Ads.rewarded(ok => {
      if (!ok) return;
      G.contUsed = true;
      G.scrapes = Math.min(G.scrapes, MAX_SCRAPE - 2);
      G.time = Math.max(G.time, 20);
      G.state = 'play'; G.touching = true;
      hideAll();
      showToast('보험 처리 완료! 보험료 내리고 시간 20초', 2.5);
    });
  };
  $('btnCard').onclick = () => {
    window.ResultCard.draw($('cardCv'), {
      title: G.rank, parked: G.parked, perfect: G.perfect, scrapes: G.scrapes, rearIn: G.rearIn, score: G.score,
      color: (COLORS[save.color] || COLORS[0]).body,
    });
    show('cardBox');
  };
  const cardText = () => '주차의 신에서 지하 ' + G.parked + '층까지 주차! 칭호: ' + G.rank + ' 🚗 https://myolong.github.io/parking/';
  $('btnCardShare').onclick = () => window.ResultCard.share($('cardCv'), 'parking.png', cardText());
  $('btnCardSave').onclick = () => window.ResultCard.save($('cardCv'), 'parking.png');

  // 화면을 내리면 잠시 멈춤
  document.addEventListener('visibilitychange', () => { fwd = rev = false; last = performance.now(); });

  // 시작
  resize();
  buildFloor(1);
  camY = P.y - 10;
  renderTitle();
  requestAnimationFrame(t => { last = t; loop(t); });
  // 테스트용
  window.__parking = { get G() { return G; }, P, get F() { return F; }, CAR, startFloor: n => { if (G) startFloor(n); }, build: n => buildFloor(n), hits: o => hitsAny(o), park: () => parkState() };
})();
