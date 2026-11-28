/* views.js — 搜索 PPI / 相控阵火控雷达（B-SCOPE / RHI / A-SCOPE / ARRAY） */
window.PB_VIEWS = (function () {
  "use strict";
  const D = window.PB_DEFS;
  const PI = Math.PI, TAU = PI * 2, RAD = PI / 180;

  const O = () => (window.PB_OPTIONS ? window.PB_OPTIONS.get() : {
    scopeRange: 100, units: "km", showGrid: true, showScan: true,
    showTrail: true, showNoise: true, fcMode: "bs",
  });

  let c1, c2, x1, x2;
  let c3, x3;                    // 铁穹近程搜索雷达
  let stageEl = null;
  let hist = new Map();
  let misTrail = new Map();
  let particles = [];
  let scanAngle = 0;
  let ironScan = 0;              // 铁穹雷达扫描角
  let twsSweep = 0;              // TWS 竖线位置（-1 左边界 … +1 右边界）
  let twsDir = 1;                // 扫描方向
  let lastHistT = 0;
  let fireRange = D.VIEW.fireRange;
  let shake = 0;
  let fcMode = "bs";
  let C = null;

  const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
  const wrapDeg = (a) => ((a % 360) + 360) % 360;
  const deltaDeg = (a, b) => { let d = wrapDeg(a - b); if (d > 180) d -= 360; return d; };
  const bearing = (x, y) => wrapDeg(Math.atan2(x, y) / RAD);
  const dist2 = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const elevation = (x, y, alt) => Math.atan2(alt, Math.max(1, Math.hypot(x, y))) / RAD;
  const fmtDist = (m) => window.PB_OPTIONS ? window.PB_OPTIONS.fmtDist(m) : (m / 1000).toFixed(1) + " km";
  const fmtAlt = (m) => (m / 1000).toFixed(1) + "km";
  const fmtNum = (n, d) => Number(n).toFixed(d == null ? 0 : d);
  const pad2 = (n) => (n < 10 ? "0" + n : "" + n);
  const sign = (n) => (n >= 0 ? "+" : "");

  function mono(size, bold) {
    return (bold ? "600 " : "") + Math.round(size) + "px " +
      '"Cascadia Mono","Consolas","Courier New",monospace';
  }
  function ui(size, bold) {
    return (bold ? "600 " : "") + Math.round(size) + "px " +
      '"Bahnschrift","DIN Alternate","Microsoft YaHei UI","Microsoft YaHei",sans-serif';
  }

  function refreshTheme() {
    if (typeof document === "undefined" || !document.documentElement) return;
    const cs = getComputedStyle(document.documentElement);
    const g = (k, d) => (cs.getPropertyValue(k) || "").trim() || d;
    C = {
      acc: g("--grn", "#57ff8f"),
      acc2: g("--grn2", "#2fd36b"),
      dim: g("--grn-dim", "#2b8a51"),
      red: g("--red", "#ff5f5f"),
      blu: g("--blu", "#66b8ff"),
      amb: g("--amb", "#ffc857"),
      ylw: g("--ylw", "#ffe36b"),
      cyn: g("--cyn", "#4fe8dc"),
      cynblu: g("--cyn-blu", "#3fd4ff"),
      txt: g("--txt", "#c9ecd5"),
      txtDim: g("--txt-dim", "#79a88a"),
      faint: g("--txt-faint", "#4d7059"),
      line: g("--line", "#173122"),
      line2: g("--line2", "#254b33"),
      grid: g("--gridline", g("--grn", "#57ff8f")),
      key: g("--key", g("--grn", "#57ff8f")),
      tactical: (document.documentElement.dataset.theme || "green") === "tactical",
    };
  }
  function col() { if (!C) refreshTheme(); return C; }

  function hexA(hex, a) {
    // #rrggbb → rgba()
    if (!hex || hex[0] !== "#") return hex;
    const h = hex.length === 4
      ? "#" + hex[1] + hex[1] + hex[2] + hex[2] + hex[3] + hex[3]
      : hex;
    const n = parseInt(h.slice(1), 16);
    return "rgba(" + ((n >> 16) & 255) + "," + ((n >> 8) & 255) + "," + (n & 255) + "," + a + ")";
  }

  function init(cvs1, cvs2, cvs3) {
    c1 = cvs1; c2 = cvs2;
    x1 = c1.getContext("2d");
    x2 = c2.getContext("2d");
    if (cvs3) { c3 = cvs3; x3 = c3.getContext("2d"); }
    stageEl = document.getElementById("stage");
    refreshTheme();
    fcMode = O().fcMode || "bs";
  }

  function shakeStage(sec) { if (shake < sec) shake = sec; }

  function reset() {
    hist.clear();
    misTrail.clear();
    particles = [];
    lastHistT = 0;
    fireRange = D.VIEW.fireRange;
    fcMode = O().fcMode || "bs";
  }

  function setFcMode(m) {
    if (["bs", "tws", "rhi", "as", "arr"].indexOf(m) >= 0) fcMode = m;
  }
  function getFcMode() { return fcMode; }
  function cycleFcMode() {
    const order = ["bs", "tws", "rhi", "as", "arr"];
    fcMode = order[(order.indexOf(fcMode) + 1) % order.length];
    return fcMode;
  }

  // 世界(m) → 搜索 PPI 屏幕坐标
  function scopeM() {
    const o = O();
    return (o.scopeRange || 100) * 1000;
  }
  const RING_INSET = 46;          // 表盘环到画布边缘的余量（放方位数字）
  function w2s(x, y, size) {
    const s = (size / 2 - RING_INSET) / scopeM();
    return { x: size / 2 + x * s, y: size / 2 - y * s };
  }

  // ============================================================
  // 铁穹近程搜索雷达（EL/M-2084 · 琥珀色表盘）
  // ============================================================
  function renderIron(dt) {
    const E = window.PB_ENGINE;
    if (!x3 || !E) return;
    const S = E.S();
    const size = c3.width || 320;
    const c = col();
    const IRON = D.IRON;
    const am = c.amb, am2 = c.ylw;
    const cx = size / 2, cy = size / 2, rr = size / 2 - 22;
    const R = IRON.radarRange;
    const on = S && S.iron && S.iron.radarOn;
    ironScan = (ironScan + dt * (on ? 2.4 : 0.5)) % TAU;
    const pr = ironScan;                                   // 扫描角
    x3.clearRect(0, 0, size, size);
    const bg = x3.createRadialGradient(cx, cy, 4, cx, cy, size * .72);
    bg.addColorStop(0, c.tactical ? "#0a0906" : "#120e05");
    bg.addColorStop(.7, "#070503");
    bg.addColorStop(1, "#030201");
    x3.fillStyle = bg; x3.fillRect(0, 0, size, size);

    if (!on) {
      x3.strokeStyle = hexA(am, .35); x3.lineWidth = 1.4;
      x3.beginPath(); x3.arc(cx, cy, rr, 0, TAU); x3.stroke();
      x3.textAlign = "center";
      x3.fillStyle = hexA(am, .8); x3.font = ui(13, true);
      x3.fillText("IRON DOME", cx, cy - 6);
      x3.fillStyle = hexA(am, .5); x3.font = mono(11);
      x3.fillText("RADAR STANDBY", cx, cy + 14);
      x3.textAlign = "left";
      return;
    }

    // 扫描余晖
    try {
      const g = x3.createConicGradient(pr, cx, cy);
      g.addColorStop(0, hexA(am, .22));
      g.addColorStop(.12, hexA(am, .02));
      g.addColorStop(.4, "rgba(0,0,0,0)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      x3.fillStyle = g;
      x3.beginPath(); x3.arc(cx, cy, rr, 0, TAU); x3.fill();
    } catch (e) {}

    // 量程环（4 / 8 / 12 km）
    x3.font = mono(9);
    for (let i = 1; i <= 3; i++) {
      const r = rr * i / 3;
      x3.strokeStyle = hexA(am, i === 3 ? .5 : .18); x3.lineWidth = i === 3 ? 2 : 1;
      x3.beginPath(); x3.arc(cx, cy, r, 0, TAU); x3.stroke();
      x3.fillStyle = hexA(am, .55);
      x3.fillText(String(R * i / 3 / 1000 | 0) + "km", cx + r * .7071 + 3, cy - r * .7071 - 3);
    }
    // 刻度环 + 十字线
    for (let a = 0; a < 360; a += 15) {
      const rad = a * RAD, maj = a % 45 === 0;
      x3.strokeStyle = hexA(am, maj ? .7 : .3); x3.lineWidth = maj ? 1.6 : 1;
      x3.beginPath();
      x3.moveTo(cx + Math.sin(rad) * (rr - (maj ? 8 : 4)), cy - Math.cos(rad) * (rr - (maj ? 8 : 4)));
      x3.lineTo(cx + Math.sin(rad) * rr, cy - Math.cos(rad) * rr);
      x3.stroke();
    }
    x3.strokeStyle = hexA(am2, .4); x3.lineWidth = 1.4;
    x3.beginPath();
    x3.moveTo(cx - rr, cy); x3.lineTo(cx + rr, cy);
    x3.moveTo(cx, cy - rr); x3.lineTo(cx, cy + rr);
    x3.stroke();

    // 阵地环（中心为发射阵地）
    x3.strokeStyle = hexA(am2, .9); x3.lineWidth = 2;
    x3.beginPath(); x3.arc(cx, cy, Math.max(6, IRON.selfRadius / R * rr), 0, TAU); x3.stroke();
    x3.fillStyle = hexA(am2, .95);
    x3.fillRect(cx - 3, cy - 3, 6, 6);

    // 扫描线
    const sx = cx + Math.sin(pr) * rr, sy = cy - Math.cos(pr) * rr;
    const lg = x3.createLinearGradient(cx, cy, sx, sy);
    lg.addColorStop(0, hexA(am, .12));
    lg.addColorStop(1, hexA(am, .85));
    x3.strokeStyle = lg; x3.lineWidth = 1.8;
    x3.beginPath(); x3.moveTo(cx, cy); x3.lineTo(sx, sy); x3.stroke();

    if (!S) return;
    // 近程空情：12km 内所有接触点（含杂波）
    const h2s = (x, y) => ({ x: cx + x / R * rr, y: cy - y / R * rr });
    const inRange = S.targets.filter(tg => !tg.destroyed && !tg.expired && dist2(tg.x, tg.y, 0, 0) <= R * 1.02);
    inRange.forEach(tg => {
      const q = h2s(tg.x, tg.y);
      const cut = tg.def.isClutter;
      const col1 = cut ? hexA(am, .45) : (tg.def.ballistic ? c.red : (tg.def.isMunition ? c.red : am));
      x3.save();
      x3.globalAlpha = cut ? .5 : 1;
      x3.strokeStyle = col1; x3.fillStyle = col1; x3.lineWidth = 1.6;
      if (tg.def.isMunition || tg.def.ballistic) {
        x3.beginPath();
        x3.moveTo(q.x, q.y - 5); x3.lineTo(q.x + 5, q.y); x3.lineTo(q.x, q.y + 5); x3.lineTo(q.x - 5, q.y);
        x3.closePath(); x3.fill();
      } else {
        x3.beginPath();
        x3.moveTo(q.x, q.y - 5); x3.lineTo(q.x + 4.4, q.y + 3.5); x3.lineTo(q.x - 4.4, q.y + 3.5);
        x3.closePath(); x3.stroke();
      }
      // 逼近率矢量
      const vl = 8 + Math.min(1, (tg.v || 0) / 400) * 8;
      x3.beginPath(); x3.moveTo(q.x, q.y);
      x3.lineTo(q.x + Math.sin(tg.course) * vl, q.y - Math.cos(tg.course) * vl);
      x3.stroke();
      x3.restore();
    });

    // 拦截事件（Tamir 出架 → 命中闪光）
    (S.iron.shots || []).forEach(s => {
      const q = h2s(s.x, s.y);
      const age = clamp((S.t - s.t) / 1.6, 0, 1);
      x3.strokeStyle = hexA(s.hit ? c.ylw : c.red, .85 * (1 - age));
      x3.lineWidth = 1.6; x3.setLineDash([4, 4]);
      x3.beginPath(); x3.moveTo(cx, cy); x3.lineTo(q.x, q.y); x3.stroke();
      x3.setLineDash([]);
      if (s.hit) {
        x3.strokeStyle = hexA(c.ylw, .9 * (1 - age));
        x3.beginPath(); x3.arc(q.x, q.y, 4 + age * 12, 0, TAU); x3.stroke();
      }
    });

    // 状态读数
    const ir = S.iron;
    x3.font = mono(10, true);
    x3.fillStyle = ir.rounds > 0 ? am : c.red;
    x3.fillText("TAMIR ×" + ir.rounds, 8, size - 20);
    x3.fillStyle = hexA(am, .6); x3.font = mono(9);
    x3.fillText("KILLS " + ir.kills, 8, size - 8);
    x3.textAlign = "right";
    x3.fillStyle = hexA(am, .6); x3.font = mono(9);
    x3.fillText(inRange.length + " CONTACT", size - 8, size - 8);
    x3.textAlign = "left";
  }

  // ============================================================
  // 搜索雷达 PPI
  // ============================================================
  function renderSearch(dt) {
    const E = window.PB_ENGINE, S = E.S();
    const size = 1120;
    if (!x1) return;
    const o = O();
    scanAngle = (scanAngle + dt * (S && S.phase === "LIVE" ? PI : PI * 0.55)) % TAU;
    if (shake > 0) shake -= dt;
    if (stageEl) {
      stageEl.style.transform = shake > 0
        ? "translate(" + (Math.random() - 0.5) * shake * 14 + "px," + (Math.random() - 0.5) * shake * 14 + "px)"
        : "";
    }

    const c = col();
    x1.clearRect(0, 0, size, size);
    const bg = x1.createRadialGradient(size / 2, size / 2, 20, size / 2, size / 2, size * .7);
    bg.addColorStop(0, c.tactical ? "#070a0c" : "#07120c");
    bg.addColorStop(.62, c.tactical ? "#020405" : "#040d08");
    bg.addColorStop(1, "#010503");
    x1.fillStyle = bg;
    x1.fillRect(0, 0, size, size);

    if (!S) return;
    const R = scopeM();
    const cx = size / 2, cy = size / 2, rr = size / 2 - RING_INSET;

    // 扫描余晖
    if (o.showScan) {
      try {
        const g = x1.createConicGradient(scanAngle, cx, cy);
        g.addColorStop(0, hexA(c.grid, .17));
        g.addColorStop(.10, hexA(c.grid, .015));
        g.addColorStop(.32, "rgba(0,0,0,0)");
        g.addColorStop(1, "rgba(0,0,0,0)");
        x1.fillStyle = g;
        x1.beginPath(); x1.arc(cx, cy, rr, 0, TAU); x1.fill();
      } catch (e) {}
    }

    // 网格 / 量程环（可关闭）
    if (o.showGrid) {
      for (let i = 1; i <= 3; i++) {
        const r = rr * i / 4;
        x1.strokeStyle = hexA(c.grid, .12); x1.lineWidth = 1.4;
        x1.beginPath(); x1.arc(cx, cy, r, 0, TAU); x1.stroke();
        x1.fillStyle = c.tactical ? hexA(c.grid, .5) : c.faint; x1.font = mono(15);
        x1.fillText(fmtDist(R * i / 4).replace(" ", ""), cx + r * .7071 + 6, cy - r * .7071 - 6);
      }
    }

    // 表盘刻度环（青）
    const bez = c.cyn;
    x1.strokeStyle = hexA(bez, .13); x1.lineWidth = 10;
    x1.beginPath(); x1.arc(cx, cy, rr - 3, 0, TAU); x1.stroke();
    x1.strokeStyle = hexA(bez, .9); x1.lineWidth = 3;
    x1.beginPath(); x1.arc(cx, cy, rr, 0, TAU); x1.stroke();
    for (let a = 0; a < 360; a += 5) {
      const rad = a * RAD;
      const maj = a % 30 === 0;
      const r1 = rr, r0 = rr - (maj ? 17 : 8);
      x1.strokeStyle = maj ? hexA(bez, .85) : hexA(bez, .36);
      x1.lineWidth = maj ? 2.2 : 1.1;
      x1.beginPath();
      x1.moveTo(cx + Math.sin(rad) * r0, cy - Math.cos(rad) * r0);
      x1.lineTo(cx + Math.sin(rad) * r1, cy - Math.cos(rad) * r1);
      x1.stroke();
    }

    // 方位标尺：每 30° 一个数字（值 = 度/10），四方位用 N/E/S/W
    const CARD = { 0: "N", 90: "E", 180: "S", 270: "W" };
    x1.textAlign = "center";
    for (let a = 0; a < 360; a += 30) {
      const rad = a * RAD, lr = rr + 24;
      const lx = cx + Math.sin(rad) * lr, ly = cy - Math.cos(rad) * lr;
      if (CARD[a]) {
        x1.fillStyle = c.txt; x1.font = mono(20, true);
        x1.fillText(CARD[a], lx, ly + 7);
      } else {
        x1.fillStyle = hexA(bez, .78); x1.font = mono(17);
        x1.fillText(String(a / 10), lx, ly + 6);
      }
    }
    x1.textAlign = "left";

    // 十字线：贯穿整盘（白/浅色）
    x1.strokeStyle = hexA(c.txt, .48); x1.lineWidth = 2;
    x1.beginPath();
    x1.moveTo(cx - rr, cy); x1.lineTo(cx + rr, cy);
    x1.moveTo(cx, cy - rr); x1.lineTo(cx, cy + rr);
    x1.stroke();

    // 本阵地内圈（黄）
    const cR = rr * .22;
    x1.strokeStyle = hexA(c.ylw, .3); x1.lineWidth = 7;
    x1.beginPath(); x1.arc(cx, cy, cR, 0, TAU); x1.stroke();
    x1.strokeStyle = hexA(c.ylw, .95); x1.lineWidth = 2.4;
    x1.beginPath(); x1.arc(cx, cy, cR, 0, TAU); x1.stroke();

    // 对 RCS 5 目标的标称探测圈
    const detR = Math.min(D.RADAR.capR, D.RADAR.baseR) * (S.radarMul || 1);
    if (detR <= R) {
      x1.setLineDash([8, 10]);
      x1.strokeStyle = hexA(c.grid, .18); x1.lineWidth = 1.5;
      x1.beginPath(); x1.arc(cx, cy, detR / R * rr, 0, TAU); x1.stroke();
      x1.setLineDash([]);
    }

    // 扫描线
    if (o.showScan) {
      const sx = cx + Math.sin(scanAngle) * rr;
      const sy = cy - Math.cos(scanAngle) * rr;
      const grad = x1.createLinearGradient(cx, cy, sx, sy);
      grad.addColorStop(0, hexA(c.grid, .15));
      grad.addColorStop(1, hexA(c.grid, .9));
      x1.strokeStyle = grad; x1.lineWidth = 2.5;
      x1.beginPath(); x1.moveTo(cx, cy); x1.lineTo(sx, sy); x1.stroke();
    }

    drawBattery(x1, cx, cy, S, (x, y) => w2s(x, y, size));

    // 锁定辐射线：自中心指向每个已锁定目标（支持多目标同时锁定）
    const locks = S.locks || [];
    locks.forEach((tid, i) => {
      const lt = S.tracks.find(t => t.tid === tid);
      if (!lt) return;
      const p = w2s(lt.x, lt.y, size);
      x1.strokeStyle = hexA(c.red, .16); x1.lineWidth = 9;      // 外辉光
      x1.beginPath(); x1.moveTo(cx, cy); x1.lineTo(p.x, p.y); x1.stroke();
      const lg = x1.createLinearGradient(cx, cy, p.x, p.y);
      lg.addColorStop(0, hexA(c.red, .12));
      lg.addColorStop(.45, hexA(c.red, .55));
      lg.addColorStop(1, hexA(c.red, .95));
      x1.strokeStyle = lg; x1.lineWidth = 3;
      x1.beginPath(); x1.moveTo(cx, cy); x1.lineTo(p.x, p.y); x1.stroke();
      // 目标端锁定框（红）
      const lr = 15, lw = 8;
      x1.strokeStyle = hexA(c.red, .95); x1.lineWidth = 2.4;
      [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(cnr => {
        x1.beginPath();
        x1.moveTo(p.x + cnr[0] * lr, p.y + cnr[1] * lr - cnr[1] * lw);
        x1.lineTo(p.x + cnr[0] * lr, p.y + cnr[1] * lr);
        x1.lineTo(p.x + cnr[0] * lr - cnr[0] * lw, p.y + cnr[1] * lr);
        x1.stroke();
      });
      x1.fillStyle = c.red;
      x1.beginPath(); x1.arc(p.x, p.y, 3, 0, TAU); x1.fill();
      x1.font = mono(13, true);
      x1.fillText("LK" + (i + 1), p.x + lr + 4, p.y - lr + 2);
    });
    if (locks.length) {                                          // 中心发射源
      x1.fillStyle = c.red;
      x1.beginPath(); x1.arc(cx, cy, 4, 0, TAU); x1.fill();
    }

    // 连杀支援态势
    if (S.support) {
      const irUntil = S.support.iron ? S.support.iron.until : 0;
      if (irUntil > S.t) {
        const irR = 12000 / R * rr;
        x1.strokeStyle = hexA(c.cyn, .55); x1.lineWidth = 1.6; x1.setLineDash([4, 6]);
        x1.beginPath(); x1.arc(cx, cy, irR, 0, TAU); x1.stroke();
        x1.setLineDash([]);
        x1.fillStyle = c.cyn; x1.font = mono(12, true);
        x1.fillText("IRON DOME", cx + irR * .7071 + 4, cy - irR * .7071 - 4);
      }
      const fUntil = S.support.f16 ? S.support.f16.until : 0;
      if (fUntil > S.t && S.support.f16.planes) {
        S.support.f16.planes.forEach(p => {
          const q = w2s(p.x, p.y, size);
          x1.fillStyle = c.blu;
          x1.beginPath();
          x1.moveTo(q.x, q.y - 7); x1.lineTo(q.x + 6, q.y + 5); x1.lineTo(q.x - 6, q.y + 5);
          x1.closePath(); x1.fill();
          x1.font = mono(12, true);
          x1.fillText("F-16", q.x + 9, q.y + 4);
        });
      }
      const awUntil = S.support.awacs ? S.support.awacs.until : 0;
      if (awUntil > S.t) {
        x1.fillStyle = c.cyn; x1.font = mono(14, true);
        x1.fillText("AWACS C2 LINK", 18, 50);
      }
    }

    // 尾迹采样（可关闭）
    if (o.showTrail && S.t - lastHistT > .55) {
      lastHistT = S.t;
      S.tracks.forEach(tr => {
        if (!hist.has(tr.tid)) hist.set(tr.tid, []);
        const h = hist.get(tr.tid);
        h.push({ x: tr.x, y: tr.y, alt: tr.alt });
        if (h.length > 12) h.shift();
      });
    }

    // 干扰源测向频闪
    S.tracks.forEach(tr => {
      const tg = S.targets.find(t => t.id === tr.tid);
      if (tg && tg.def.jammer && !tg.destroyed) drawJamStrobe(x1, cx, cy, rr, bearing(tg.x, tg.y), S.t);
    });

    // 航迹 / 导弹 / 粒子
    S.tracks.forEach(tr => drawTrack(x1, tr, S, size));
    S.missiles.forEach(m => {
      if (m.dead) return;
      const p = w2s(m.x, m.y, size);
      const support = m.source === "f16";
      x1.fillStyle = support ? c.cyn : c.key;
      x1.beginPath();
      x1.moveTo(p.x, p.y - 6); x1.lineTo(p.x + 5, p.y + 4); x1.lineTo(p.x - 5, p.y + 4);
      x1.closePath(); x1.fill();
      x1.font = mono(14, true); x1.fillStyle = support ? c.cyn : hexA(c.key, .9);
      x1.fillText(support ? "AIM-120" : m.id, p.x + 8, p.y - 6);
    });
    renderParticles(x1, size, dt);

    // 图例
    drawLegend(x1, size, o);

    // TBM 预警
    if (S.tbmAlertRecent > 0) {
      S.tbmAlertRecent -= dt;
      const on = Math.floor(S.t * 4) % 2 === 0;
      x1.textAlign = "center";
      x1.fillStyle = on ? c.red : hexA(c.red, .45);
      x1.font = mono(25, true);
      x1.fillText("!! TBM ALERT · 弹道导弹再入 !!", size / 2, 46);
      x1.textAlign = "left";
    }

    // 顶部模式条
    const jammers = S.targets.filter(t => !t.destroyed && t.def.jammer).length;
    const maxLk = (window.PB_ENGINE && window.PB_ENGINE.MAX_LOCKS) || 4;
    x1.fillStyle = c.faint; x1.font = mono(14);
    const modeTxt = "PPI · 3D SEARCH · " + (S.scanInterval || D.RADAR.scanInterval).toFixed(1) + "s";
    x1.fillText(modeTxt, 16, size - 16);
    if (locks.length) {
      x1.fillStyle = c.red;
      x1.fillText(" · LOCK " + locks.length + "/" + maxLk, 16 + x1.measureText(modeTxt).width, size - 16);
    }
    x1.textAlign = "right";
    x1.fillText((jammers ? "ECCM ACTIVE · JAM STROBE" : "ECCM STANDBY") + " · " + String(S.tracks.length).padStart(2, "0") + " TRK", size - 16, size - 16);
    x1.textAlign = "left";
  }

  function drawLegend(g, size, o) {
    const c = col();
    const items = [
      ["△", c.ylw, "UNKNOWN"],
      ["◇", c.red, "HOSTILE"],
      ["○", c.blu, "FRIEND"],
      ["◇", c.red, "TBM"],
      ["▽", c.amb, "CRUISE"],
    ];
    let x = 18, y = size - 52;
    g.font = mono(13);
    items.forEach(it => {
      g.fillStyle = it[1];
      g.fillText(it[0], x, y);
      g.fillStyle = c.faint;
      g.fillText(it[2], x + 18, y);
      x += 18 + g.measureText(it[2]).width + 18;
    });
    g.fillStyle = c.faint; g.font = mono(13);
    g.fillText("RNG " + fmtDist(scopeM()) + " · UNIT " + (o.units === "nm" ? "NM" : "KM"), 18, size - 30);
  }

  function drawJamStrobe(g, cx, cy, rr, brg, t) {
    const c = col();
    const rad = brg * RAD;
    g.save();
    g.translate(cx, cy);
    g.rotate(rad);
    for (let i = 0; i < 12; i++) {
      const a = -0.5 + i * 0.09;
      const len = rr * (0.55 + Math.random() * 0.42);
      g.strokeStyle = hexA(c.red, 0.06 + Math.random() * 0.13);
      g.lineWidth = 1 + Math.random() * 2;
      g.beginPath();
      g.moveTo(Math.sin(a) * rr * 0.18, -Math.cos(a) * rr * 0.18);
      g.lineTo(Math.sin(a) * len, -Math.cos(a) * len);
      g.stroke();
    }
    g.restore();
    // 方位标记
    const px = cx + Math.sin(rad) * (rr - 18), py = cy - Math.cos(rad) * (rr - 18);
    g.fillStyle = c.red; g.font = mono(14, true);
    g.fillText("JAM", px - 12, py - 10);
  }

  function drawBattery(g, cx, cy, S, proj) {
    const c = col();
    const p0 = proj(0, 0);
    g.strokeStyle = c.key; g.lineWidth = 2.2;
    g.strokeRect(p0.x - 10, p0.y - 10, 20, 20);
    g.fillStyle = c.key; g.font = mono(14, true);
    g.fillText("ECS", p0.x + 15, p0.y + 5);
    S.launchers.forEach(ls => {
      const p = proj(ls.dx, ls.dy);
      g.fillStyle = ls.state === "OPERATE" ? c.key : (ls.state === "OFFLINE" ? "#663333" : c.amb);
      g.fillRect(p.x - 4.5, p.y - 4.5, 9, 9);
      g.fillStyle = c.faint; g.font = mono(11);
      g.fillText(ls.id, p.x + 7, p.y + 4);
    });
  }

  function drawTrack(g, tr, S, size) {
    const c = col();
    let wx = tr.x, wy = tr.y;
    if (tr.jammed && !tr.burnActive && O().showNoise) {
      wx += (Math.random() - .5) * 2200;
      wy += (Math.random() - .5) * 2200;
    }
    const p = w2s(wx, wy, size);
    const tg = S.targets.find(t => t.id === tr.tid);
    // 杂波：散乱回波闪烁抖动、不画尾迹；伪装型则与真目标完全一致
    const isCutter = tg && tg.def.isClutter;
    if (isCutter && !tg.mimic) {
      p.x += (Math.random() - .5) * 16;
      p.y += (Math.random() - .5) * 16;
    }
    const isTBM = tg && tg.def.ballistic;
    const isCM = tg && tg.type === "CRUISE";
    const isMun = tg && tg.def.isMunition;
    const isStrike = tg && tg.type === "STRIKE";
    let color = c.ylw, sym = "unk";
    if (isTBM) { color = c.red; sym = "tbm"; }
    else if (isMun) { color = tg.def.arm ? c.red : c.amb; sym = "mun"; }
    else if (tr.iff === "FRIENDLY") { color = c.blu; sym = "friend"; }
    else if (tr.hostile) { color = c.red; sym = "hostile"; }
    else if (isCM) { color = c.amb; sym = "cm"; }

    // 尾迹（散乱杂波不形成稳定航迹线，伪装型才有）
    if (O().showTrail && !(isCutter && !tg.mimic)) {
      const h = hist.get(tr.tid);
      if (h && h.length > 1) {
        g.strokeStyle = hexA(color, .32); g.lineWidth = 1.5;
        g.beginPath();
        h.forEach((pt, i) => {
          const q = w2s(pt.x, pt.y, size);
          i === 0 ? g.moveTo(q.x, q.y) : g.lineTo(q.x, q.y);
        });
        g.stroke();
      }
    }

    g.save();
    g.globalAlpha = (tr.confirmed ? 1 : .42) * (isCutter && !tg.mimic ? .45 + Math.random() * .4 : 1);
    g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 2;
    const r = isTBM ? 11 : 8;
    if (sym === "friend") {
      g.beginPath(); g.arc(p.x, p.y, r, 0, TAU); g.stroke();
    } else if (sym === "hostile" || sym === "tbm") {
      g.beginPath();
      g.moveTo(p.x, p.y - r); g.lineTo(p.x + r, p.y); g.lineTo(p.x, p.y + r); g.lineTo(p.x - r, p.y);
      g.closePath(); g.stroke();
      if (sym === "tbm") {
        g.beginPath(); g.arc(p.x, p.y, 2.4, 0, TAU); g.fill();
      }
    } else if (sym === "cm") {
      g.beginPath();
      g.moveTo(p.x, p.y + r); g.lineTo(p.x + r, p.y - r); g.lineTo(p.x - r, p.y - r);
      g.closePath(); g.stroke();
    } else if (sym === "mun") {
      g.beginPath();
      g.moveTo(p.x, p.y - 6); g.lineTo(p.x + 6, p.y); g.lineTo(p.x, p.y + 6); g.lineTo(p.x - 6, p.y);
      g.closePath(); g.stroke();
      g.beginPath(); g.moveTo(p.x - 9, p.y); g.lineTo(p.x + 9, p.y); g.stroke();
    } else {
      g.beginPath();
      g.moveTo(p.x, p.y - r); g.lineTo(p.x + r * .9, p.y + r * .7); g.lineTo(p.x - r * .9, p.y + r * .7);
      g.closePath(); g.stroke();
    }

    // 速度矢量
    const course = tr.course == null ? Math.atan2(tr.vx, tr.vy) : tr.course;
    const vl = 24 + (tr.v || 0) * .05;
    g.strokeStyle = hexA(color, .8); g.lineWidth = 1.6;
    g.beginPath(); g.moveTo(p.x, p.y);
    g.lineTo(p.x + Math.sin(course) * vl, p.y - Math.cos(course) * vl);
    g.stroke();

    // 标签
    g.font = mono(14);
    g.fillStyle = color;
    g.fillText("T" + pad2(tr.trkNo), p.x + 12, p.y + 16);
    if (tg && (isMun || isStrike)) { g.fillStyle = color; g.fillText(tg.def.code, p.x + 40, p.y + 16); }
    if (tr.ch) { g.fillStyle = c.key; g.fillText("CH" + tr.ch, p.x + ((tg && (isMun || isStrike)) ? 66 : 40), p.y + 16); }
    if (tr.hostile) { g.fillStyle = c.red; g.fillText("H", p.x + 12, p.y - 10); }
    if (tr.authorized) { g.fillStyle = c.key; g.fillText("AUTH", p.x + 26, p.y - 10); }
    if (tr.engaging) { g.fillStyle = c.amb; g.fillText("ENG", p.x + 12, p.y + 30); }
    if (tr.jammed) { g.fillStyle = c.ylw; g.fillText(tr.burnActive ? "BURN" : "JAM", p.x - 46, p.y - 10); }
    if (tr.evading) { g.fillStyle = c.amb; g.fillText("EVADE:" + String(tr.evadeMode || "").toUpperCase(), p.x + 12, p.y + 44); }

    // Hook 框 + 数据块
    if (S.hookId === tr.tid) {
      g.strokeStyle = "#ffffff"; g.lineWidth = 1.4;
      g.strokeRect(p.x - 17, p.y - 17, 34, 34);
      const bx = clamp(p.x + 26, 10, size - 230);
      const by = clamp(p.y - 92, 10, size - 100);
      g.strokeStyle = "rgba(255,255,255,.5)";
      g.beginPath(); g.moveTo(p.x + 17, p.y - 17); g.lineTo(bx, by + 60); g.stroke();
      g.fillStyle = "rgba(2,8,4,.9)";
      g.fillRect(bx, by, 214, 78);
      g.strokeStyle = hexA(c.key, .5); g.strokeRect(bx, by, 214, 78);
      g.fillStyle = c.key; g.font = mono(14, true);
      g.fillText("TRK-" + pad2(tr.trkNo) + " · " + fmtDist(Math.hypot(tr.x, tr.y)), bx + 8, by + 17);
      g.fillStyle = c.txt; g.font = mono(13);
      g.fillText("V " + fmtNum(tr.v) + " m/s  HDG " + pad2(Math.round(course / RAD)), bx + 8, by + 35);
      g.fillText("ALT " + fmtAlt(tr.alt) + "  RCS " + (tr.rcs || 0).toFixed(1) + "m²", bx + 8, by + 52);
      g.fillStyle = c.faint; g.font = mono(12);
      g.fillText("IFF " + (tr.iff || "—") + "  " + (tr.class || "UNK"), bx + 8, by + 69);
    }
    g.restore();
  }

  function renderParticles(g, size, dt) {
    particles.forEach(pt => {
      pt.life -= dt;
      pt.x += pt.vx * dt; pt.y += pt.vy * dt;
      const a = Math.max(0, pt.life / pt.life0);
      const p = w2s(pt.x, pt.y, size);
      g.fillStyle = pt.c.replace("$A", a.toFixed(2));
      g.beginPath(); g.arc(p.x, p.y, pt.r * a + 1, 0, TAU); g.fill();
    });
    particles = particles.filter(pt => pt.life > 0);
  }

  function spawnExplosion(wx, wy, big) {
    shake = big ? .8 : .4;
    const n = big ? 46 : 24;
    for (let i = 0; i < n; i++) {
      const a = Math.random() * TAU;
      const sp = (big ? 900 : 500) * (.3 + Math.random());
      particles.push({
        x: wx, y: wy,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: .9 + Math.random() * .8, life0: 1.4,
        r: big ? 9 : 5,
        c: ["rgba(255,180,80,$A)", "rgba(255,120,40,$A)", "rgba(255,240,180,$A)"][i % 3],
      });
    }
  }

  // ============================================================
  // 火控雷达
  // ============================================================
  function selectedTrack(S) {
    const E = window.PB_ENGINE;
    return S.tracks.find(t => t.engaging) || E.hooked();
  }

  function renderFire(dt) {
    const E = window.PB_ENGINE, S = E.S();
    const size = 1120;
    if (!x2) return;
    const c = col();
    x2.clearRect(0, 0, size, size);
    const bg = x2.createRadialGradient(size / 2, size / 2, 20, size / 2, size / 2, size * .7);
    bg.addColorStop(0, c.tactical ? "#070a0c" : "#0a1410");
    bg.addColorStop(.65, c.tactical ? "#020405" : "#050d08");
    bg.addColorStop(1, "#010503");
    x2.fillStyle = bg; x2.fillRect(0, 0, size, size);

    if (!S || S.phase === "PREP") {
      drawIdleFire(x2, size, "FCR STANDBY · ARRAY WARM-UP", S);
      return;
    }
    // TWS 为全空域模式：无需先指定单条航迹
    if (fcMode === "tws") {
      renderTWS(x2, size, dt);
      return;
    }
    const tr = selectedTrack(S);
    if (!tr) {
      drawIdleFire(x2, size, "NO DESIGNATED TRACK · SEARCH", S);
      return;
    }
    const tg = S.targets.find(t => t.id === tr.tid);
    if (!tg) {
      drawIdleFire(x2, size, "TRACK LOST · REACQUIRE", S);
      return;
    }

    // 动态量程
    let need = D.VIEW.fireRange;
    const d = Math.hypot(tg.x, tg.y);
    const md = S.missiles.filter(m => !m.dead && m.tgtId === tg.id);
    const mdMax = md.length ? Math.max.apply(null, md.map(m => Math.hypot(m.x, m.y))) : 0;
    need = Math.max(d, mdMax, need * .55) * 1.28 + 3000;
    fireRange += (need - fireRange) * Math.min(1, dt * 2.4);
    const fr = clamp(Math.ceil(fireRange / 5000) * 5000, 12000, 140000);

    if (fcMode === "rhi") renderRHI(x2, S, tr, tg, fr, size, md);
    else if (fcMode === "as") renderAScope(x2, S, tr, tg, fr, size, md);
    else if (fcMode === "arr") renderArray(x2, S, tr, tg, fr, size, md);
    else renderBScope(x2, S, tr, tg, fr, size, md);

    // 导弹航迹缓存
    S.missiles.forEach(m => {
      if (m.dead) return;
      if (!misTrail.has(m.id)) misTrail.set(m.id, []);
      const h = misTrail.get(m.id);
      h.push({ x: m.x, y: m.y, alt: m.alt });
      if (h.length > 26) h.shift();
    });
    misTrail.forEach((h, id) => {
      const alive = S.missiles.some(m => m.id === id && !m.dead);
      if (!alive && h.length) h.shift();
    });
  }

  function frame(g, size, L, R, T, B) {
    const c = col();
    const pw = size - L - R, ph = size - T - B;
    g.strokeStyle = hexA(c.key, .42); g.lineWidth = 1.5;
    g.strokeRect(L, T, pw, ph);
    return { x: L, y: T, w: pw, h: ph };
  }

  function header(g, size, text, right) {
    const c = col();
    g.fillStyle = c.key; g.font = mono(15, true);
    g.fillText(text, 18, 28);
    if (right) {
      g.textAlign = "right";
      g.fillStyle = c.faint; g.font = mono(13);
      g.fillText(right, size - 18, 28);
      g.textAlign = "left";
    }
  }

  function readout(g, x, y, lines, w) {
    const c = col();
    const h = lines.length * 17 + 12;
    g.fillStyle = "rgba(2,8,4,.72)";
    g.fillRect(x, y, w, h);
    g.strokeStyle = hexA(c.key, .32); g.lineWidth = 1;
    g.strokeRect(x, y, w, h);
    lines.forEach((ln, i) => {
      const yy = y + 15 + i * 17;
      g.font = mono(12);
      g.fillStyle = c.faint;
      g.fillText(ln[0], x + 8, yy);
      g.textAlign = "right";
      g.fillStyle = ln[2] || c.txt;
      g.fillText(ln[1], x + w - 8, yy);
      g.textAlign = "left";
    });
  }

  // 顶部横向 HUD 读数条（避免与坐标轴重叠）
  function hudLine(g, x, y, w, items) {
    const c = col();
    const h = 34;
    g.fillStyle = "rgba(2,8,4,.82)";
    g.fillRect(x, y, w, h);
    g.strokeStyle = hexA(c.key, .38); g.lineWidth = 1;
    g.strokeRect(x, y, w, h);
    const colW = w / items.length;
    items.forEach((it, i) => {
      const cx = x + i * colW;
      if (i) {
        g.strokeStyle = hexA(c.grid, .18);
        g.beginPath(); g.moveTo(cx, y + 5); g.lineTo(cx, y + h - 5); g.stroke();
      }
      g.font = mono(10);
      g.fillStyle = c.faint;
      g.fillText(it[0], cx + 8, y + 13);
      g.font = mono(14, true);
      g.fillStyle = it[2] || c.txt;
      g.fillText(it[1], cx + 8, y + 27);
    });
  }

  function snrOf(tr, tg) {
    const d = Math.max(Math.hypot(tg.x, tg.y), 1000);
    const rcs = Math.max(tg.rcs, .05);
    let snr = 42 - 20 * Math.log10(d / 10000) + 10 * Math.log10(rcs / 5);
    if (tr.jammed && !tr.burnActive) snr -= 13;
    if (tr.burnActive) snr += 5;
    return clamp(snr, 3, 48);
  }
  function tqOf(tr) {
    if (!tr.confirmed) return 35;
    if (tr.jammed && !tr.burnActive) return 52;
    if (tr.burnActive) return 88;
    return 94;
  }

  // ---------- B-SCOPE ----------
  function renderBScope(g, S, tr, tg, fr, size, ms) {
    const c = col();
    const d = Math.hypot(tg.x, tg.y);
    const az = bearing(tg.x, tg.y);
    const el = elevation(tg.x, tg.y, tg.alt);
    const span = 60;
    const L = 60, R = 20, T = 96, B = 52;
    const plot = frame(g, size, L, R, T, B);
    const px = plot.x, py = plot.y, pw = plot.w, ph = plot.h;
    const az2x = a => px + ((deltaDeg(a, az) + span / 2) / span) * pw;
    const r2y = r => py + (1 - clamp(r / fr, 0, 1)) * ph;

    header(g, size, "B-SCOPE · RANGE / AZIMUTH", "CH-" + (tr.ch || "—") + "  " + fr / 1000 + "km");
    const snr = snrOf(tr, tg), tq = tqOf(tr);
    hudLine(g, px, 46, pw, [
      ["RNG", fmtDist(d), c.key],
      ["AZ", fmtNum(az, 1) + "°", c.key],
      ["EL", fmtNum(el, 1) + "°", c.key],
      ["VEL", fmtNum(tr.v) + " m/s", c.txt],
      ["SNR", snr.toFixed(1) + " dB", c.ylw],
      ["TQ", tq + " %", c.key],
    ]);

    // 背景栅格
    g.fillStyle = "rgba(0,0,0,.18)";
    g.fillRect(px, py, pw, ph);
    g.font = mono(12);
    for (let i = 0; i <= 4; i++) {
      const r = fr * i / 4;
      const y = r2y(r);
      g.strokeStyle = hexA(c.grid, i === 0 ? .35 : .13); g.lineWidth = 1;
      g.beginPath(); g.moveTo(px, y); g.lineTo(px + pw, y); g.stroke();
      g.fillStyle = c.tactical ? hexA(c.grid, .72) : c.faint;
      g.fillText(fmtDist(r).replace(" ", ""), px + 5, y - 5);
    }
    for (let a = -30; a <= 30; a += 10) {
      const x = px + ((a + span / 2) / span) * pw;
      g.strokeStyle = hexA(c.grid, a === 0 ? .26 : .1); g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, py); g.lineTo(x, py + ph); g.stroke();
      g.fillStyle = c.tactical ? hexA(c.grid, .72) : c.faint; g.textAlign = "center";
      g.fillText(String(Math.round(wrapDeg(az + a))).padStart(3, "0"), x, py + ph + 18);
      g.textAlign = "left";
    }

    // 搜索屏 / 拦截走廊
    g.fillStyle = hexA(c.grid, .035);
    g.fillRect(px, py, pw, ph * .12);
    g.strokeStyle = hexA(c.grid, .22); g.setLineDash([5, 6]);
    g.beginPath(); g.moveTo(px, py + ph * .12); g.lineTo(px + pw, py + ph * .12); g.stroke();
    g.setLineDash([]);

    // 波束照射线
    const tx = az2x(az);
    g.strokeStyle = hexA(c.key, .34); g.setLineDash([8, 8]); g.lineWidth = 1.2;
    g.beginPath(); g.moveTo(tx, py); g.lineTo(tx, py + ph); g.stroke();
    g.setLineDash([]);
    g.fillStyle = hexA(c.key, .62); g.font = mono(11);
    g.fillText("ILLUM", tx + 4, py + 13);

    // 航迹历史
    if (O().showTrail) {
      const h = hist.get(tr.tid);
      if (h && h.length > 1) {
        g.strokeStyle = hexA(c.key, .25); g.lineWidth = 1.5;
        g.beginPath();
        h.forEach((pt, i) => {
          const rr = Math.hypot(pt.x, pt.y);
          const aa = bearing(pt.x, pt.y);
          const xx = az2x(aa), yy = r2y(rr);
          i === 0 ? g.moveTo(xx, yy) : g.lineTo(xx, yy);
        });
        g.stroke();
      }
    }

    // 目标波门
    const ty = r2y(d);
    const color = tr.iff === "FRIENDLY" ? c.blu : (tr.hostile ? c.red : c.ylw);
    g.strokeStyle = color; g.lineWidth = 2;
    const gw = 34, gh = 22;
    [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(([sx, sy]) => {
      g.beginPath();
      g.moveTo(tx + sx * gw, ty + sy * gh - sy * 7);
      g.lineTo(tx + sx * gw, ty + sy * gh);
      g.lineTo(tx + sx * gw - sx * 7, ty + sy * gh);
      g.stroke();
    });
    g.fillStyle = color;
    g.beginPath(); g.arc(tx, ty, 3.5, 0, TAU); g.fill();
    g.font = mono(13, true);
    g.fillText("TRK-" + pad2(tr.trkNo), tx + 12, ty - 12);
    g.fillStyle = c.txt; g.font = mono(12);
    g.fillText(fmtDist(d), tx + 12, ty + 15);

    // 导弹
    ms.forEach(m => {
      const md = Math.hypot(m.x, m.y);
      const maz = bearing(m.x, m.y);
      const mx = az2x(maz), my = r2y(md);
      const h = misTrail.get(m.id) || [];
      if (h.length > 1) {
        g.strokeStyle = hexA(c.key, .5); g.lineWidth = 1.4;
        g.beginPath();
        h.forEach((pt, i) => {
          const xx = az2x(bearing(pt.x, pt.y)), yy = r2y(Math.hypot(pt.x, pt.y));
          i === 0 ? g.moveTo(xx, yy) : g.lineTo(xx, yy);
        });
        g.stroke();
      }
      g.fillStyle = m.activeLock ? c.cyn : c.key;
      g.beginPath();
      g.moveTo(mx, my - 6); g.lineTo(mx + 6, my); g.lineTo(mx, my + 6); g.lineTo(mx - 6, my);
      g.closePath(); g.fill();
      g.font = mono(11);
      g.fillText(m.id, mx + 9, my - 4);
      g.fillStyle = hexA(c.key, .6); g.setLineDash([5, 5]);
      g.beginPath(); g.moveTo(mx, my); g.lineTo(tx, ty); g.stroke();
      g.setLineDash([]);
    });

    // PIP
    if (ms.length) {
      const m0 = ms[0];
      let t = Math.hypot(m0.x - tg.x, m0.y - tg.y) / Math.max(m0.v, 400);
      let px2 = tg.x, py2 = tg.y;
      for (let i = 0; i < 20; i++) {
        px2 = tg.x + Math.sin(tg.course) * tg.v * t;
        py2 = tg.y + Math.cos(tg.course) * tg.v * t;
        t = Math.hypot(m0.x - px2, m0.y - py2) / Math.max(m0.v, 400);
      }
      const ppx = az2x(bearing(px2, py2)), ppy = r2y(Math.hypot(px2, py2));
      g.strokeStyle = c.ylw; g.lineWidth = 1.8;
      g.beginPath(); g.arc(ppx, ppy, 10, 0, TAU); g.stroke();
      g.beginPath(); g.moveTo(ppx - 15, ppy); g.lineTo(ppx + 15, ppy);
      g.moveTo(ppx, ppy - 15); g.lineTo(ppx, ppy + 15); g.stroke();
      g.fillStyle = c.ylw; g.font = mono(11, true);
      g.fillText("PIP", ppx + 13, ppy - 12);
    }

    // 干扰
    if (tr.jammed) {
      g.fillStyle = hexA(c.red, .08);
      g.fillRect(px, py, pw, ph);
      g.fillStyle = c.red; g.font = mono(12, true);
      g.fillText(tr.burnActive ? "BURN-THROUGH ACTIVE" : "JAMMING · TRACK DEGRADED", px + 8, py + ph - 10);
    }

    // 右下角状态
    g.fillStyle = c.faint; g.font = mono(11);
    g.textAlign = "right";
    g.fillText("AZ WINDOW ±" + (span / 2) + "°  ·  DWELL " + D.FCR.dwell.toFixed(1) + "s", px + pw - 6, py + ph - 10);
    g.textAlign = "left";
  }

  // ---------- TWS（边扫边跟）----------
  // 正方形平面视图：一条与方框等高的竖线在框内左右往复扫描，扫到哪就点亮哪里的接触点，
  // 可直接锁定/跟踪任意目标（含杂波 —— 判别靠操作员）。
  const TWS = { range: 60000, cx: 0, cy: 0, side: 0, scale: 1, x0: 0, y0: 0, size: 0 };

  function renderTWS(g, size, dt) {
    const E = window.PB_ENGINE, S = E.S();
    const c = col();
    const R = TWS.range;
    // 竖线往复：0.62/s 走半个框 → 约 3.2s 扫完一整幅，到边界立即反向
    twsSweep += dt * 0.62 * twsDir;
    if (twsSweep >= 1) { twsSweep = 1; twsDir = -1; }
    else if (twsSweep <= -1) { twsSweep = -1; twsDir = 1; }

    // 方框布局（上留读数条，右留跟踪列表）
    const L = 36, RM = 314, T = 96, Bt = 34;
    const availW = size - L - RM, availH = size - T - Bt;
    const side = Math.min(availW, availH) - 14;
    const x0 = L + (availW - side) / 2, y0 = T + (availH - side) / 2;
    const cx = x0 + side / 2, cy = y0 + side / 2;
    const scale = side / (2 * R);
    TWS.cx = cx; TWS.cy = cy; TWS.side = side; TWS.scale = scale;
    TWS.x0 = x0; TWS.y0 = y0; TWS.size = size;
    const P = (x, y) => ({ x: cx + x * scale, y: cy - y * scale });
    const sweepX = cx + twsSweep * side / 2;          // 竖线横坐标
    const sweepWX = twsSweep * R;                     // 竖线对应的世界 X（m）

    header(g, size, "TWS · TRACK WHILE SCAN", "SQUARE SWEEP · RANGE " + (R / 1000) + " km");

    const locks = S.locks || [];
    const engaged = S.tracks.filter(t => t.engaging);
    const inView = S.tracks.filter(tr => dist2(tr.x, tr.y, 0, 0) <= R * 1.02);
    hudLine(g, 60, 46, size - 140, [
      ["CONTACTS", String(inView.length), c.key],
      ["DESIGNATED", String(locks.length) + "/" + ((E.MAX_LOCKS) || 4), locks.length ? c.red : c.txt],
      ["ENGAGED", String(engaged.length), engaged.length ? c.amb : c.txt],
      ["SWEEP", twsDir > 0 ? "→" : "←", c.blu],
      ["MODE", "AUTO TRACK", c.ylw],
      ["MISSILES", String(S.missiles.filter(m => !m.dead).length), c.txt],
    ]);

    // 方框边界 + 四角标记
    g.fillStyle = "rgba(0,0,0,.22)";
    g.fillRect(x0, y0, side, side);
    g.strokeStyle = hexA(c.key, .55); g.lineWidth = 2;
    g.strokeRect(x0, y0, side, side);
    g.strokeStyle = hexA(c.key, .85); g.lineWidth = 2.6;
    const ck = 18;
    [[x0, y0, 1, 1], [x0 + side, y0, -1, 1], [x0, y0 + side, 1, -1], [x0 + side, y0 + side, -1, -1]].forEach(cn => {
      g.beginPath();
      g.moveTo(cn[0] + cn[2] * ck, cn[1]);
      g.lineTo(cn[0], cn[1]);
      g.lineTo(cn[0], cn[1] + cn[3] * ck);
      g.stroke();
    });

    // 量程圆（距离参考）+ 本阵位
    g.font = mono(10);
    for (let i = 1; i <= 4; i++) {
      const r = side / 2 * i / 4;
      g.strokeStyle = hexA(c.grid, i === 4 ? .16 : .09); g.lineWidth = 1;
      g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.stroke();
      g.fillStyle = c.faint;
      g.fillText(String(R * i / 4 / 1000 | 0) + "km", cx + r * .7071 + 4, cy - r * .7071 - 4);
    }
    g.strokeStyle = hexA(c.ylw, .8); g.lineWidth = 1.8;
    g.beginPath(); g.arc(cx, cy, 15, 0, TAU); g.stroke();
    g.fillStyle = c.ylw; g.font = mono(11, true);
    g.fillText("ECS", cx + 19, cy + 4);

    // 竖线本体：长度 = 方框边长（青蓝色，无拖尾）
    const sw = c.cynblu;
    g.strokeStyle = hexA(sw, .15); g.lineWidth = 9;
    g.beginPath(); g.moveTo(sweepX, y0); g.lineTo(sweepX, y0 + side); g.stroke();
    g.strokeStyle = sw; g.lineWidth = 2.6;
    g.beginPath(); g.moveTo(sweepX, y0); g.lineTo(sweepX, y0 + side); g.stroke();
    // 扫描方向指示（线端小三角）
    g.fillStyle = sw;
    const dX = twsDir > 0 ? 1 : -1;
    [y0 + 4, y0 + side - 4].forEach(yy => {
      g.beginPath();
      g.moveTo(sweepX + dX * 13, yy);
      g.lineTo(sweepX + dX * 3, yy - 5);
      g.lineTo(sweepX + dX * 3, yy + 5);
      g.closePath(); g.fill();
    });

    // 锁定辐射线（与搜索雷达一致的红色锁定线）
    locks.forEach((tid, i) => {
      const tr2 = S.tracks.find(t => t.tid === tid);
      if (!tr2) return;
      const q = P(tr2.x, tr2.y);
      g.strokeStyle = hexA(c.red, .2); g.lineWidth = 8;
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(q.x, q.y); g.stroke();
      g.strokeStyle = hexA(c.red, .85); g.lineWidth = 2.6;
      g.beginPath(); g.moveTo(cx, cy); g.lineTo(q.x, q.y); g.stroke();
      g.fillStyle = c.red; g.font = mono(12, true);
      g.fillText("LK" + (i + 1), q.x + 12, q.y - 12);
    });

    // 所有接触点（含杂波——判别靠操作员）
    S.tracks.forEach(tr => {
      const d = dist2(tr.x, tr.y, 0, 0);
      if (d > R * 1.02) return;
      const tg = S.targets.find(t => t.id === tr.tid);
      const q = P(tr.x, tr.y);
      const isCut = tg && tg.def.isClutter;
      let color = c.ylw, sym = "unk";
      if (tg && tg.def.ballistic) { color = c.red; sym = "tbm"; }
      else if (tg && tg.def.isMunition) { color = c.red; sym = "mun"; }
      else if (tr.iff === "FRIENDLY") { color = c.blu; sym = "friend"; }
      else if (tr.hostile) { color = c.red; sym = "hostile"; }
      else if (tg && tg.type === "CRUISE") { color = c.amb; sym = "cm"; }
      g.save();
      // 竖线扫过处点亮接触点（青蓝光晕 + 提亮）
      const near = clamp(1 - Math.abs(tr.x - sweepWX) / 9000, 0, 1);
      g.globalAlpha = (tr.confirmed ? 1 : .45) * (isCut && !tg.mimic ? .5 + Math.random() * .4 : 1) * (1 + near * .3);
      if (near > .05) {
        g.strokeStyle = hexA(c.cynblu, .18 + near * .55);
        g.lineWidth = 1.4;
        g.beginPath(); g.arc(q.x, q.y, 11 + near * 4, 0, TAU); g.stroke();
      }
      g.strokeStyle = color; g.fillStyle = color; g.lineWidth = 1.8;
      const r = 7;
      if (sym === "friend") { g.beginPath(); g.arc(q.x, q.y, r, 0, TAU); g.stroke(); }
      else if (sym === "hostile" || sym === "tbm") {
        g.beginPath();
        g.moveTo(q.x, q.y - r); g.lineTo(q.x + r, q.y); g.lineTo(q.x, q.y + r); g.lineTo(q.x - r, q.y);
        g.closePath(); g.stroke();
      } else if (sym === "cm") {
        g.beginPath();
        g.moveTo(q.x, q.y + r); g.lineTo(q.x + r, q.y - r); g.lineTo(q.x - r, q.y - r);
        g.closePath(); g.stroke();
      } else {
        g.beginPath();
        g.moveTo(q.x, q.y - r); g.lineTo(q.x + r * .9, q.y + r * .7); g.lineTo(q.x - r * .9, q.y + r * .7);
        g.closePath(); g.stroke();
      }
      // 速度矢量
      const course = tr.course == null ? Math.atan2(tr.vx, tr.vy) : tr.course;
      g.strokeStyle = hexA(color, .8); g.lineWidth = 1.4;
      g.beginPath(); g.moveTo(q.x, q.y);
      g.lineTo(q.x + Math.sin(course) * (14 + (tr.v || 0) * .03), q.y - Math.cos(course) * (14 + (tr.v || 0) * .03));
      g.stroke();
      // 航迹历史点（TWS 跟踪质量）
      const h = hist.get(tr.tid) || [];
      h.slice(-4).forEach((pt, i) => {
        const hp = P(pt.x, pt.y);
        g.fillStyle = hexA(color, .55 * (i + 1) / 4);
        g.fillRect(hp.x - 1.5, hp.y - 1.5, 3, 3);
      });
      // 锁定框
      if ((S.locks || []).indexOf(tr.tid) >= 0) {
        g.strokeStyle = c.red; g.lineWidth = 1.8;
        const lr = 13, lw = 7;
        [[-1, -1], [1, -1], [1, 1], [-1, 1]].forEach(cnr => {
          g.beginPath();
          g.moveTo(q.x + cnr[0] * lr, q.y + cnr[1] * lr - cnr[1] * lw);
          g.lineTo(q.x + cnr[0] * lr, q.y + cnr[1] * lr);
          g.lineTo(q.x + cnr[0] * lr - cnr[0] * lw, q.y + cnr[1] * lr);
          g.stroke();
        });
      }
      g.font = mono(12); g.fillStyle = color;
      g.fillText("T" + pad2(tr.trkNo), q.x + 12, q.y + 14);
      if (tr.engaging) { g.fillStyle = c.amb; g.font = mono(11, true); g.fillText("ENG", q.x + 12, q.y + 27); }
      g.restore();
    });

    // 导弹
    S.missiles.forEach(m => {
      if (m.dead) return;
      const q = P(m.x, m.y);
      g.fillStyle = m.source === "f16" ? c.cyn : c.key;
      g.beginPath();
      g.moveTo(q.x, q.y - 5); g.lineTo(q.x + 5, q.y); g.lineTo(q.x, q.y + 5); g.lineTo(q.x - 5, q.y);
      g.closePath(); g.fill();
      g.font = mono(10, true);
      g.fillText(m.id, q.x + 7, q.y - 5);
    });

    // 右侧跟踪列表
    const lx = size - 300, lw2 = 268;
    g.fillStyle = "rgba(2,8,4,.72)"; g.fillRect(lx, 96, lw2, size - 200);
    g.strokeStyle = hexA(c.key, .32); g.lineWidth = 1;
    g.strokeRect(lx, 96, lw2, size - 200);
    g.fillStyle = c.key; g.font = mono(13, true);
    g.fillText("TRACK LIST · 边扫边跟", lx + 8, 116);
    g.font = mono(11);
    const rows = inView.slice().sort((a, b) => dist2(a.x, a.y, 0, 0) - dist2(b.x, b.y, 0, 0)).slice(0, 16);
    rows.forEach((tr, i) => {
      const y = 138 + i * 20;
      if (y > size - 130) return;
      const tg = S.targets.find(t => t.id === tr.tid);
      const locked = (S.locks || []).indexOf(tr.tid) >= 0;
      g.fillStyle = locked ? c.red : c.txtDim;
      const tag = locked ? "LK" : (tr.engaging ? "ENG" : (tr.hostile ? "HOS" : (tr.iff === "FRIENDLY" ? "FRD" : "TRK")));
      g.fillText(pad2(tr.trkNo) + "  " + tag + "  " + pad2(Math.round(bearing(tr.x, tr.y) / RAD)) + "°  " +
        fmtDist(dist2(tr.x, tr.y, 0, 0), 0), lx + 8, y);
    });
    if (!rows.length) { g.fillStyle = c.faint; g.fillText("NO CONTACT · 扫描中……", lx + 8, 138); }
    g.fillStyle = c.faint; g.font = mono(11);
    g.textAlign = "right";
    g.fillText("点击表盘内目标即可锁定/跟踪", lx + lw2 - 8, 96 + size - 200 - 10);
    g.textAlign = "left";
  }

  // 点击 TWS 方框内目标：返回航迹（供锁定/跟踪）
  function pickTws(px, py) {
    const E = window.PB_ENGINE, S = E ? E.S() : null;
    if (!S || !TWS.side) return null;
    const R = TWS.range;
    let best = null, bd = 1e9;
    S.tracks.forEach(tr => {
      const d = dist2(tr.x, tr.y, 0, 0);
      if (d > R * 1.02) return;
      const q = { x: TWS.cx + tr.x * TWS.scale, y: TWS.cy - tr.y * TWS.scale };
      const dd = Math.hypot(q.x - px, q.y - py);
      if (dd < 26 && dd < bd) { bd = dd; best = tr; }
    });
    return best;
  }

  // ---------- RHI ----------
  function renderRHI(g, S, tr, tg, fr, size, ms) {
    const c = col();
    const d = Math.hypot(tg.x, tg.y);
    const altMax = clamp(Math.max(12000, tg.alt * 1.55, ...ms.map(m => m.alt * 1.25), tg.def.ballistic ? 60000 : 18000), 12000, 72000);
    const L = 60, R = 20, T = 96, B = 52;
    const plot = frame(g, size, L, R, T, B);
    const px = plot.x, py = plot.y, pw = plot.w, ph = plot.h;
    const r2x = r => px + clamp(r / fr, 0, 1) * pw;
    const a2y = a => py + (1 - clamp(a / altMax, 0, 1)) * ph;

    header(g, size, "RHI · RANGE / HEIGHT", "CH-" + (tr.ch || "—") + "  " + fr / 1000 + "km");
    hudLine(g, px, 46, pw, [
      ["RNG", fmtDist(d), c.key],
      ["ALT", fmtAlt(tg.alt), c.key],
      ["EL", fmtNum(elevation(tg.x, tg.y, tg.alt), 1) + "°", c.key],
      ["VEL", fmtNum(tr.v) + " m/s", c.txt],
      ["MSL", String(ms.length), c.txt],
      ["TQ", tqOf(tr) + " %", c.key],
    ]);

    // 地形
    const terr = a2y(180);
    g.fillStyle = hexA(c.grid, .07);
    g.fillRect(px, terr, pw, py + ph - terr);
    g.strokeStyle = hexA(c.grid, .4); g.lineWidth = 1.5;
    g.beginPath(); g.moveTo(px, terr); g.lineTo(px + pw, terr); g.stroke();

    // 高度栅格
    g.font = mono(12);
    for (let i = 0; i <= 4; i++) {
      const a = altMax * i / 4;
      const y = a2y(a);
      g.strokeStyle = hexA(c.grid, i === 0 ? .3 : .11); g.lineWidth = 1;
      g.beginPath(); g.moveTo(px, y); g.lineTo(px + pw, y); g.stroke();
      g.fillStyle = c.tactical ? hexA(c.grid, .72) : c.faint;
      g.fillText((a / 1000).toFixed(0) + "km", px + 5, y - 5);
    }
    for (let i = 0; i <= 4; i++) {
      const r = fr * i / 4;
      const x = r2x(r);
      g.strokeStyle = hexA(c.grid, .1); g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, py); g.lineTo(x, py + ph); g.stroke();
      g.fillStyle = c.tactical ? hexA(c.grid, .72) : c.faint; g.textAlign = "center";
      g.fillText(fmtDist(r).replace(" ", ""), x, py + ph + 18);
      g.textAlign = "left";
    }

    // 拦截包线
    drawEnvelope(g, r2x, a2y, fr, altMax, c.key, "PAC-2");
    drawEnvelope(g, r2x, a2y, fr, altMax, c.cyn, "PAC-3");

    // 目标
    const tx = r2x(d), ty = a2y(tg.alt);
    g.strokeStyle = tg.def.ballistic ? c.red : c.ylw; g.lineWidth = 2;
    g.beginPath(); g.arc(tx, ty, 8, 0, TAU); g.stroke();
    g.beginPath(); g.moveTo(tx - 13, ty); g.lineTo(tx + 13, ty);
    g.moveTo(tx, ty - 13); g.lineTo(tx, ty + 13); g.stroke();
    g.fillStyle = c.txt; g.font = mono(12);
    g.fillText("TGT " + fmtAlt(tg.alt), tx + 12, ty - 10);

    // 导弹
    ms.forEach(m => {
      const mx = r2x(Math.hypot(m.x, m.y)), my = a2y(m.alt);
      const h = misTrail.get(m.id) || [];
      if (h.length > 1) {
        g.strokeStyle = hexA(c.key, .5); g.lineWidth = 1.4;
        g.beginPath();
        h.forEach((pt, i) => {
          const xx = r2x(Math.hypot(pt.x, pt.y)), yy = a2y(pt.alt);
          i === 0 ? g.moveTo(xx, yy) : g.lineTo(xx, yy);
        });
        g.stroke();
      }
      g.fillStyle = m.activeLock ? c.cyn : c.key;
      g.beginPath();
      g.moveTo(mx, my - 5); g.lineTo(mx + 5, my + 4); g.lineTo(mx - 5, my + 4);
      g.closePath(); g.fill();
      g.font = mono(11);
      g.fillStyle = c.key;
      g.fillText(m.id + " " + fmtAlt(m.alt), mx + 7, my + 14);
    });

    // PIP
    if (ms.length) {
      const m0 = ms[0];
      let t = Math.hypot(m0.x - tg.x, m0.y - tg.y) / Math.max(m0.v, 400);
      let rx = tg.x, ry = tg.y;
      for (let i = 0; i < 16; i++) {
        rx = tg.x + Math.sin(tg.course) * tg.v * t;
        ry = tg.y + Math.cos(tg.course) * tg.v * t;
        t = Math.hypot(m0.x - rx, m0.y - ry) / Math.max(m0.v, 400);
      }
      const ppx = r2x(Math.hypot(rx, ry));
      const ppa = tg.def.ballistic ? altMax * (Math.hypot(rx, ry) / Math.max(Math.hypot(tg.x, tg.y), 1)) : tg.alt;
      const ppy = a2y(clamp(ppa, 0, altMax));
      g.strokeStyle = c.ylw; g.lineWidth = 1.8;
      g.beginPath(); g.arc(ppx, ppy, 10, 0, TAU); g.stroke();
      g.fillStyle = c.ylw; g.font = mono(11, true);
      g.fillText("PIP", ppx + 12, ppy - 10);
    }

    g.fillStyle = c.faint; g.font = mono(11);
    g.textAlign = "right";
    g.fillText("RANGE-HEIGHT · ENGAGEMENT ENVELOPE", px + pw - 6, py + ph - 10);
    g.textAlign = "left";
  }

  function drawEnvelope(g, r2x, a2y, fr, altMax, color, label) {
    g.strokeStyle = hexA(color, .3); g.lineWidth = 1.3; g.setLineDash([6, 7]);
    g.beginPath();
    for (let i = 0; i <= 40; i++) {
      const r = fr * .96 * i / 40;
      const f = Math.sqrt(Math.max(0, 1 - Math.pow(r / (fr * .96), 2)));
      const a = altMax * .78 * f;
      const x = r2x(r), y = a2y(a);
      i === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
    }
    g.stroke();
    g.setLineDash([]);
    g.fillStyle = hexA(color, .55); g.font = mono(11);
    g.fillText(label, r2x(fr * .34), a2y(altMax * .52));
  }

  // ---------- A-SCOPE ----------
  function renderAScope(g, S, tr, tg, fr, size, ms) {
    const c = col();
    const d = Math.hypot(tg.x, tg.y);
    const L = 60, R = 20, T = 96, B = 52;
    const plot = frame(g, size, L, R, T, B);
    const px = plot.x, py = plot.y, pw = plot.w, ph = plot.h;
    const r2x = r => px + clamp(r / fr, 0, 1) * pw;
    const a2y = a => py + (1 - clamp(a, 0, 1.05) / 1.05) * ph;

    header(g, size, "A-SCOPE · RANGE / AMPLITUDE", "CH-" + (tr.ch || "—") + "  " + fr / 1000 + "km");
    const snr = snrOf(tr, tg);
    hudLine(g, px, 46, pw, [
      ["RNG", fmtDist(d), c.key],
      ["DOP", fmtNum(ms.length ? ms[0].v + tg.v : tg.v) + " m/s", c.txt],
      ["SNR", snr.toFixed(1) + " dB", c.ylw],
      ["RCS", (tr.rcs || 0).toFixed(2) + " m²", c.txt],
      ["TQ", tqOf(tr) + " %", c.key],
      ["MSL", String(ms.length), c.txt],
    ]);

    // 刻度
    g.font = mono(12);
    for (let i = 0; i <= 4; i++) {
      const r = fr * i / 4;
      const x = r2x(r);
      g.strokeStyle = hexA(c.grid, .1); g.lineWidth = 1;
      g.beginPath(); g.moveTo(x, py); g.lineTo(x, py + ph); g.stroke();
      g.fillStyle = c.tactical ? hexA(c.grid, .72) : c.faint; g.textAlign = "center";
      g.fillText(fmtDist(r).replace(" ", ""), x, py + ph + 18);
      g.textAlign = "left";
    }
    for (let i = 0; i <= 4; i++) {
      const a = i / 4;
      const y = a2y(a);
      g.strokeStyle = hexA(c.grid, .08); g.lineWidth = 1;
      g.beginPath(); g.moveTo(px, y); g.lineTo(px + pw, y); g.stroke();
      g.fillStyle = c.tactical ? hexA(c.grid, .6) : c.faint;
      g.fillText("-" + (40 - i * 10) + "dB", px + 5, y - 4);
    }

    // 噪声底
    g.strokeStyle = hexA(c.grid, .35); g.lineWidth = 1.2;
    g.beginPath();
    for (let x = 0; x <= pw; x += 4) {
      const base = 0.06 + Math.random() * 0.07;
      const y = a2y(base);
      x === 0 ? g.moveTo(px + x, y) : g.lineTo(px + x, y);
    }
    g.stroke();

    // 门限
    const th = a2y(.3);
    g.strokeStyle = hexA(c.amb, .4); g.setLineDash([6, 6]);
    g.beginPath(); g.moveTo(px, th); g.lineTo(px + pw, th); g.stroke();
    g.setLineDash([]);
    g.fillStyle = hexA(c.amb, .55); g.font = mono(11);
    g.fillText("CFAR THRESHOLD", px + 6, th - 6);

    // 目标回波
    const amp = clamp(.42 + (snr - 10) * .014, .2, .98);
    drawPeak(g, r2x(d), py, ph, amp, 0.016, c.ylw, 2.5, a2y);
    g.fillStyle = c.ylw; g.font = mono(12, true);
    g.fillText("SKIN " + fmtDist(d), r2x(d) + 10, a2y(amp) - 8);

    // 导弹信标
    ms.forEach(m => {
      drawPeak(g, r2x(Math.hypot(m.x, m.y)), py, ph, .72, .010, c.key, 2, a2y);
      g.fillStyle = c.key; g.font = mono(11);
      g.fillText("BCN " + m.id, r2x(Math.hypot(m.x, m.y)) + 8, a2y(.72) - 6);
    });

    // 干扰
    if (tr.jammed && !tr.burnActive) {
      const jx = r2x(d);
      g.fillStyle = hexA(c.red, .08);
      g.fillRect(jx - 30, py, 60, ph);
      g.fillStyle = c.red; g.font = mono(11, true);
      g.fillText("JAM", jx - 12, py + 16);
    }

    g.fillStyle = c.faint; g.font = mono(11);
    g.textAlign = "right";
    g.fillText("DOPPLER / RANGE PROFILE · " + (ms.length ? "MISSILE BEACON" : "SKIN PAINT"), px + pw - 6, py + ph - 10);
    g.textAlign = "left";
  }

  function drawPeak(g, x, top, ph, amp, widthFrac, color, lineW, a2y) {
    g.strokeStyle = color; g.lineWidth = lineW;
    g.beginPath();
    const half = ph * widthFrac * 2.5;
    for (let i = -half; i <= half; i += 1) {
      const v = amp * Math.exp(-Math.pow(i / (half * .36), 2));
      const y = a2y(v);
      i === -half ? g.moveTo(x + i, y) : g.lineTo(x + i, y);
    }
    g.stroke();
  }

  // ---------- ARRAY / BEAM MAP ----------
  function renderArray(g, S, tr, tg, fr, size, ms) {
    const c = col();
    const d = Math.hypot(tg.x, tg.y);
    const az = bearing(tg.x, tg.y);
    const el = clamp(elevation(tg.x, tg.y, tg.alt), 0, D.FCR.maxEl);
    const L = 44, R = 44, T = 96, B = 52;
    const plot = frame(g, size, L, R, T, B);
    const mapW = plot.w - 300;
    const px = plot.x, py = plot.y, ph = plot.h;
    const az2x = a => px + (a / 360) * mapW;
    const el2y = e => py + (1 - e / D.FCR.maxEl) * ph;

    header(g, size, "ARRAY · BEAM MAP / AESA FACE", "CH-" + (tr.ch || "—") + "  " + D.FCR.prf + " PRF");
    hudLine(g, px, 46, plot.w, [
      ["AZ", fmtNum(az, 1) + "°", c.key],
      ["EL", fmtNum(el, 1) + "°", c.key],
      ["BW", D.FCR.beamWidthAz.toFixed(1) + "° / " + D.FCR.beamWidthEl.toFixed(1) + "°", c.txt],
      ["DWELL", D.FCR.dwell.toFixed(1) + " s", c.txt],
      ["ECCM", (O().ecmMode || "NORMAL"), c.key],
      ["MSL", String(ms.length) + " UPLINK", c.txt],
    ]);

    // 搜索空域
    g.fillStyle = hexA(c.grid, .04);
    g.fillRect(px, el2y(60), mapW, el2y(0) - el2y(60));
    g.strokeStyle = hexA(c.grid, .24); g.lineWidth = 1;
    g.strokeRect(px, el2y(60), mapW, el2y(0) - el2y(60));

    g.font = mono(11);
    for (let a = 0; a <= 360; a += 60) {
      const x = az2x(a);
      g.strokeStyle = hexA(c.grid, .1);
      g.beginPath(); g.moveTo(x, py); g.lineTo(x, py + ph); g.stroke();
      g.fillStyle = c.tactical ? hexA(c.grid, .72) : c.faint; g.textAlign = "center";
      g.fillText(String(a).padStart(3, "0"), x, py + ph + 17);
      g.textAlign = "left";
    }
    for (let e = 0; e <= 70; e += 10) {
      const y = el2y(e);
      g.strokeStyle = hexA(c.grid, .1);
      g.beginPath(); g.moveTo(px, y); g.lineTo(px + mapW, y); g.stroke();
      g.fillStyle = c.tactical ? hexA(c.grid, .6) : c.faint;
      g.fillText(e + "°", px - 24, y + 4);
    }

    // 干扰机扇区
    S.tracks.forEach(t => {
      const g2 = S.targets.find(x => x.id === t.tid);
      if (!g2 || !g2.def.jammer || g2.destroyed) return;
      const ja = bearing(g2.x, g2.y);
      g.fillStyle = hexA(c.red, .09);
      g.fillRect(az2x(wrapDeg(ja - 18)), py, az2x(36) - az2x(0), ph);
      g.fillStyle = hexA(c.red, .6); g.font = mono(10, true);
      g.fillText("JAM", az2x(ja) - 12, py + 14);
    });

    // 目标与波束
    const tx = az2x(az), ty = el2y(el);
    g.strokeStyle = hexA(c.key, .5); g.setLineDash([5, 6]);
    g.beginPath(); g.moveTo(tx, py); g.lineTo(tx, py + ph); g.stroke();
    g.setLineDash([]);
    const bw = D.FCR.beamWidthAz / 360 * mapW * 5;
    const bh = D.FCR.beamWidthEl / D.FCR.maxEl * ph * 1.2;
    g.strokeStyle = c.key; g.lineWidth = 1.8;
    g.beginPath(); g.ellipse(tx, ty, bw, bh, 0, 0, TAU); g.stroke();
    g.fillStyle = c.key;
    g.beginPath(); g.arc(tx, ty, 3.2, 0, TAU); g.fill();
    g.font = mono(12, true);
    g.fillText("TRK-" + pad2(tr.trkNo), tx + 10, ty - 8);

    // AESA 阵面
    const fx = px + mapW + 34, fy = py + 34, fw = 220, fh = 220;
    g.strokeStyle = hexA(c.key, .38); g.lineWidth = 1.2;
    g.strokeRect(fx, fy, fw, fh);
    const grid = 14;
    for (let ix = 0; ix < grid; ix++) {
      for (let iy = 0; iy < grid; iy++) {
        const on = ((ix * 7 + iy * 13 + Math.floor(S.t * 2)) % 11) < 3;
        g.fillStyle = on ? hexA(c.key, .55) : hexA(c.grid, .16);
        g.fillRect(fx + 6 + ix * (fw - 12) / grid, fy + 6 + iy * (fh - 12) / grid, 3.5, 3.5);
      }
    }
    // 阵面波束矢量
    const cx = fx + fw / 2, cy = fy + fh / 2;
    const bx = cx + Math.sin(az * RAD) * (fw * .38) * Math.cos(el * RAD);
    const by = cy - Math.cos(az * RAD) * (fh * .38) * Math.cos(el * RAD);
    g.strokeStyle = c.ylw; g.lineWidth = 2;
    g.beginPath(); g.moveTo(cx, cy); g.lineTo(bx, by); g.stroke();
    g.fillStyle = c.ylw;
    g.beginPath(); g.arc(bx, by, 4, 0, TAU); g.fill();
    g.font = mono(10); g.fillStyle = c.faint;
    g.fillText("AESA FACE · " + (grid * grid) + " T/R", fx, fy - 7);
    g.fillText("BEAM STEERED · PASSIVE ARRAY", fx, fy + fh + 16);

    g.fillStyle = c.faint; g.font = mono(11);
    g.textAlign = "right";
    g.fillText("BEAM STEERING · SEARCH VOLUME 0-60°", px + mapW - 4, py + ph - 8);
    g.textAlign = "left";
  }

  // ---------- 空闲画面 ----------
  function drawIdleFire(g, size, label, S) {
    const c = col();
    const cx = size / 2, cy = size / 2;
    header(g, size, "FCR · AN/MPQ-65", "STANDBY");

    // 搜索扇区
    g.strokeStyle = hexA(c.grid, .18); g.lineWidth = 1.2;
    for (let i = 1; i <= 5; i++) {
      g.beginPath(); g.arc(cx, cy + 90, 60 + i * 55, -PI * .82, -PI * .18); g.stroke();
    }
    for (let a = -70; a <= 70; a += 10) {
      const rad = (a - 90) * RAD;
      g.beginPath();
      g.moveTo(cx + Math.cos(rad) * 70, cy + 90 + Math.sin(rad) * 70);
      g.lineTo(cx + Math.cos(rad) * 335, cy + 90 + Math.sin(rad) * 335);
      g.stroke();
    }

    // 阵面
    const fw = 180, fx = cx - fw / 2, fy = cy - 230;
    g.strokeStyle = hexA(c.key, .4); g.strokeRect(fx, fy, fw, fw);
    for (let ix = 0; ix < 12; ix++) {
      for (let iy = 0; iy < 12; iy++) {
        g.fillStyle = ((ix + iy) % 3 === 0) ? hexA(c.key, .28) : hexA(c.grid, .12);
        g.fillRect(fx + 8 + ix * 14, fy + 8 + iy * 14, 4, 4);
      }
    }
    g.fillStyle = c.key; g.font = mono(15, true); g.textAlign = "center";
    g.fillText(label, cx, cy + 12);
    g.fillStyle = c.faint; g.font = mono(12);
    g.fillText("AN/MPQ-65 PASSIVE PHASED ARRAY · SEARCH / TRACK READY", cx, cy + 38);
    g.textAlign = "left";
  }

  // 点击搜索 PPI 选航迹
  function pickTrack(px, py) {
    const E = window.PB_ENGINE, S = E.S();
    if (!S) return null;
    const size = 1120;
    let best = null, bd = 1e9;
    S.tracks.forEach(tr => {
      const p = w2s(tr.x, tr.y, size);
      const dd = Math.hypot(p.x - px, p.y - py);
      if (dd < 34 && dd < bd) { bd = dd; best = tr; }
    });
    return best;
  }

  return {
    init, renderSearch, renderFire, renderIron, pickTrack, pickTws, spawnExplosion, reset,
    shakeStage, refreshTheme, setFcMode, getFcMode, cycleFcMode,
    twsGeom: () => ({ cx: TWS.cx, cy: TWS.cy, side: TWS.side, scale: TWS.scale, range: TWS.range,
      x0: TWS.x0, y0: TWS.y0, size: TWS.size, sweep: twsSweep, dir: twsDir }),
  };
})();
