/* 全关卡离线回归测试 */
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

// 固定随机种子：回归结果可重复（拦截判定含 90% 概率）
let __seed = 0x5EED1234;
Math.random = function () {
  __seed = (__seed * 1664525 + 1013904223) >>> 0;
  return __seed / 4294967296;
};

// 威胁优先级：可立即交战的最优先，其次 TBM > 巡航弹 > 干扰机 > 其他
const prio = (tr, S) => {
  const tg = S.targets.find(t => t.id === tr.tid);
  if (!tg) return 90;
  let base;
  if (tg.def.ballistic) base = 0;
  else if (tg.type === "CRUISE") base = 10;
  else if (tg.type === 'UAV') base = 15;
  else base = 30;
  // 状态加速：已授权 0，敌对待授权 -1 层，未识别 +1 层
  let stage = 0;
  if (!tr.confirmed) stage = 2;
  else if (!tr.class) stage = 1.5;
  else if (tr.iff === null) stage = 1;
  else if (tr.iff === "FRIENDLY") stage = 8;
  else if (!tr.hostile) stage = 0.8;
  else if (!tr.authorized && !tr.authReq) stage = 0.5;
  else if (tr.authorized) stage = -1;
  return base + stage;
};
// 弹种：TBM→PAC3，否则玩家选择
function pickLS(S, tg) {
  if (tg.def.ballistic) {
    return S.launchers.find(l => l.state === "OPERATE" && l.pac3 > 0) || null;
  }
  return S.launchers.find(l => l.state === "OPERATE" && (l.pac2 > 0 || l.pac3 > 0)) || null;
}

const results = [];
for (const lv of window.PB_LEVELS.list) {
  E.newGame(lv.id);
  E.doBit();
  for (let i = 0; i < 120; i++) { E.update(0.05); flush(50); }
  const S = E.S();
  S.launchers.forEach(l => { if (l.state === "STANDBY") E.toggleLS(l.id); });
  E.startMission();
  let engaged = false;
  let steps = Math.round((lv.duration + 140) / 0.05);
  for (let i = 0; i < steps; i++) {
    E.update(0.05);
    flush(50);
    if (S.phase === "OVER") break;
    // bot：找"最需要处理"的航迹（威胁优先），单 hook 通道轮询
    const cands = S.tracks.filter(tr => {
      const tg = S.targets.find(t => t.id === tr.tid);
      if (!tg || tg.destroyed) return false;
      if (tg.def.isClutter) return false;      // 回归 bot 具备杂波判别能力：不向杂波开火
      if (tr.engaging) return false;
      // 距离过近的目标不可交战，不再占用通道
      if (tr.hostile && tr.authorized && Math.hypot(tg.x, tg.y) < 3200) return false;
      // 弹种不可用的不再占用
      if (tr.authorized && tg.def.ballistic && !S.launchers.some(l => l.state === "OPERATE" && l.pac3 > 0)) return false;
      return true;
    }).sort((a, b) => prio(a, S) - prio(b, S));
    const tr = cands[0];
    if (!tr) continue;
    const tg = S.targets.find(t => t.id === tr.tid);
    if (S.hookId !== tr.tid) { E.hookTrack(tr.tid); continue; }
    if (!tr.class && tr.confirmed) { E.classifyTrack(); continue; }
    if (tr.class && tr.iff === null) { E.iffQuery(); continue; }
    if (tr.iff === "FRIENDLY") continue;   // 友方，跳过
    if (tr.iff === "NONE" && !tr.hostile) { E.markHostile(); continue; }
    if (!tr.hostile) continue;             // 未确认敌对（IFF 未回）
    if (tr.hostile && !tr.authorized && !tr.authReq) { E.requestAuth(); continue; }
    if (tr.authorized) {
      // 发射架弹种须匹配目标：TBM 必须 PAC-3，否则重选
      const cur = S.launchers.find(l => l.id === S.selLS);
      const need3 = !!tg.def.ballistic;
      const curOk = cur && cur.state === "OPERATE" && (need3 ? cur.pac3 > 0 : (cur.pac2 > 0 || cur.pac3 > 0));
      if (!curOk) {
        const ls = pickLS(S, tg);
        if (ls) { E.selectLS(ls.id); continue; }
        continue;
      }
      if (!tr.engaging) { E.engage(); engaged = true; continue; }
    }
  }
  const res = E.computeScore();
  results.push({ id: lv.id, outcome: S.outcome, pass: res.pass, grade: res.grade,
    killed: S.stats.killed + "/" + S.stats.threatTotal, ff: S.stats.friendlyFire, shots: S.stats.shots,
    tutorial: S.tutorial ? (S.tutorial.finished ? "done" : "STUCK@" + S.tutorial.step) : "-" });
  console.log(lv.id + " -> " + S.outcome + " pass=" + res.pass + " grade=" + res.grade +
    " killed=" + S.stats.killed + "/" + S.stats.threatTotal + " shots=" + S.stats.shots +
    " ff=" + S.stats.friendlyFire + " tut=" + results[results.length - 1].tutorial);
  if (!res.pass && process.env.VERBOSE) {
    S.logs.filter(l => /发射|拦截|脱靶|近炸|BDA|遭袭|自毁|捕获|预警|航迹/.test(l.text)).slice(-25)
      .forEach(l => console.log("   [T+" + l.t.toFixed(0) + "] " + l.text.slice(0, 44)));
  }
}
const npass = results.filter(r => r.pass).length;
console.log("\n==== 总计: " + npass + "/" + results.length + " 关通过 ====");
if (npass !== results.length) {
  console.error("FAILED: " + results.filter(r => !r.pass).map(r => r.id).join(", "));
  process.exit(1);
}
process.exit(0);
