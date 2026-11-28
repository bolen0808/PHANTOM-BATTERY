/* options.js — 显示 / 雷达 / 火控 / 音频 / 玩法设置（localStorage 持久化） */
window.PB_OPTIONS = (function () {
  "use strict";

  const KEY = "patriot_sim_options_v2";

  const DEFAULTS = {
    theme: "green",          // green | amber | ice
    units: "km",             // km | nm
    scopeRange: 100,         // 100 | 75 | 50 (km，仅显示量程)
    showGrid: true,
    showScan: true,
    showTrail: true,
    showNoise: true,
    fcMode: "bs",            // bs | tws | rhi | as | arr
    clutter: "STD",          // LOW | STD | HIGH —— 杂波强度
    ironRadar: false,        // 开局自动开启铁穹雷达界面
    defaultAmmo: "AUTO",     // AUTO | PAC2 | PAC3
    rippleGap: 4.2,          // PAC-3 ripple 间隔 s
    minRange: 3000,          // 最小发射距离 m
    ecmMode: "NORMAL",       // NORMAL | AGILE | BURN
    volume: 60,
    hum: true,
    alarms: true,
    defaultSpeed: 1,
    pauseOnBlur: true,
    confirmAbort: true,
    confirmEngage: false,
  };

  const ALLOWED = {
    theme: ["green", "amber", "ice", "tactical"],
    units: ["km", "nm"],
    scopeRange: [100, 75, 50],
    fcMode: ["bs", "tws", "rhi", "as", "arr"],
    clutter: ["LOW", "STD", "HIGH"],
    defaultAmmo: ["AUTO", "PAC2", "PAC3"],
    rippleGap: [3.0, 4.2, 5.0],
    minRange: [3000, 6000, 10000],
    ecmMode: ["NORMAL", "AGILE", "BURN"],
    defaultSpeed: [1, 2, 4],
  };

  let opt = load();

  function clampNum(v, a, b, d) {
    v = Number(v);
    return isFinite(v) ? Math.max(a, Math.min(b, v)) : d;
  }

  function normalize(raw) {
    const o = Object.assign({}, DEFAULTS, raw || {});
    Object.keys(ALLOWED).forEach(k => {
      if (ALLOWED[k].indexOf(o[k]) < 0) o[k] = DEFAULTS[k];
    });
    ["showGrid", "showScan", "showTrail", "showNoise", "hum", "alarms",
      "pauseOnBlur", "confirmAbort", "confirmEngage", "ironRadar"].forEach(k => {
      o[k] = !!o[k];
    });
    o.volume = clampNum(o.volume, 0, 100, DEFAULTS.volume);
    o.scopeRange = Number(o.scopeRange);
    o.rippleGap = Number(o.rippleGap);
    o.minRange = Number(o.minRange);
    o.defaultSpeed = Number(o.defaultSpeed);
    return o;
  }

  function load() {
    try {
      return normalize(JSON.parse(localStorage.getItem(KEY) || "{}"));
    } catch (e) {
      return Object.assign({}, DEFAULTS);
    }
  }

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(opt)); } catch (e) {}
  }

  function apply() {
    if (typeof document !== "undefined" && document.documentElement) {
      document.documentElement.dataset.theme = opt.theme;
    }
    if (window.PB_VIEWS && window.PB_VIEWS.refreshTheme) window.PB_VIEWS.refreshTheme();
  }

  function get() { return opt; }

  function set(patch) {
    opt = normalize(Object.assign({}, opt, patch || {}));
    save();
    apply();
    return opt;
  }

  function reset() {
    opt = Object.assign({}, DEFAULTS);
    save();
    apply();
    return opt;
  }

  function fmtDist(m, digits) {
    const v = opt.units === "nm" ? m / 1852 : m / 1000;
    const d = digits == null ? 1 : digits;
    return v.toFixed(d).replace(/\.0+$/, "") + (opt.units === "nm" ? " NM" : " km");
  }

  function distUnit() { return opt.units === "nm" ? "NM" : "km"; }

  function scopeMeters() { return (opt.scopeRange || 100) * 1000; }

  // 启动即应用主题，避免闪一下默认色
  apply();

  return { DEFAULTS, get, set, reset, apply, load, fmtDist, distUnit, scopeMeters };
})();
