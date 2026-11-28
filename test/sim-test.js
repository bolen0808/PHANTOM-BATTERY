/* 离线仿真测试 v3：虚拟时钟驱动 setTimeout（IFF 授权/延时依赖） */
function boot() {
  global.window = {};
  global.localStorage = { getItem: () => null, setItem: () => {} };
  const am = new Proxy({}, { get: () => () => {} });
  global.PB_AUDIO = am; window.PB_AUDIO = am;
  const timers = [];
  let vNow = 0;
  global.setTimeout = (fn, ms) => { timers.push({ fn, due: vNow + ms }); return timers.length; };
  global.clearTimeout = () => {};
  global.__flushTimers = (dtMs) => {
    vNow += dtMs;
    for (let i = timers.length - 1; i >= 0; i--) {
      if (timers[i].due <= vNow) { const fn = timers[i].fn; timers.splice(i, 1); fn(); }
    }
  };
  const fs = require("fs");
  const p = require("path").join(__dirname, "../js");
  eval(fs.readFileSync(p + "/defs.js", "utf8"));
  eval(fs.readFileSync(p + "/levels.js", "utf8"));
  eval(fs.readFileSync(p + "/engine.js", "utf8"));
  return window.PB_ENGINE;
}
const E = boot();
const flush = (ms) => global.__flushTimers(ms);

E.newGame("T1");
E.doBit();
for (let i = 0; i < 120; i++) { E.update(0.05); flush(50); }
const S = E.S();
S.launchers.forEach(l => { if (l.state === "STANDBY") E.toggleLS(l.id); });
E.startMission();

let engaged = false, logged = 0;
for (let i = 0; i < 9000; i++) {
  E.update(0.05);
  flush(50);
  if (S.phase === "OVER") break;
  // 挑选真实目标航迹（跳过杂波回波）
  const tr = S.tracks.find(t => {
    const tg = S.targets.find(x => x.id === t.tid);
    return tg && !tg.def.isClutter && !tg.destroyed;
  });
  if (tr && !engaged) {
    if (S.hookId !== tr.tid) E.hookTrack(tr.tid);
    else if (!tr.class && tr.confirmed) E.classifyTrack();
    else if (tr.class && tr.iff === null) E.iffQuery();
    else if (tr.iff === "NONE" && !tr.hostile) E.markHostile();
    else if (tr.hostile && !tr.authorized && !tr.authReq) E.requestAuth();
    else if (tr.authorized && !S.selLS) E.selectLS("LS1");
    else if (tr.authorized && S.selLS && !tr.engaging) { E.engage(); if (S.stats.shots > 0) engaged = true; }
  }
  // 导弹诊断每 5s
  const m = S.missiles.find(x => !x.dead);
  if (m && S.t - logged > 5) {
    logged = S.t;
    const tg = S.targets.find(t => t.id === m.tgtId);
    if (tg) console.log("  T+" + S.t.toFixed(0) + " mT=" + m.t.toFixed(1) + " v=" + m.v.toFixed(0) + " m=(" + (m.x/1000).toFixed(1) + "," + (m.y/1000).toFixed(1) + "," + m.alt.toFixed(0) + ") tg=(" + (tg.x/1000).toFixed(1) + "," + (tg.y/1000).toFixed(1) + "," + tg.alt.toFixed(0) + ") d=" + (Math.hypot(m.x-tg.x,m.y-tg.y)/1000).toFixed(2) + "km miss=" + m.missMin.toFixed(0));
  }
}
const S2 = E.S();
console.log("RESULT: " + S2.outcome + " t=" + S2.t.toFixed(0) + " killed=" + S2.stats.killed + "/" + S2.stats.threatTotal + " shots=" + S2.stats.shots + " engaged=" + engaged);
S2.logs.filter(l => /拦截|脱靶|近炸|BDA|遭袭|误击|自毁|捕获/.test(l.text)).slice(-8).forEach(l => console.log("  [T+" + l.t.toFixed(0) + "] " + l.text));
