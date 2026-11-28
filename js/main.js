/* main.js — 启动、场景管理、主循环、快捷键、输入焦点 */
window.PB_MAIN = (function () {
  "use strict";
  const E = () => window.PB_ENGINE;
  const V = () => window.PB_VIEWS;
  const P = () => window.PB_PANELS;
  const A = () => window.PB_AUDIO;
  const O = () => (window.PB_OPTIONS ? window.PB_OPTIONS.get() : {});

  let lastTs = 0;
  let screen = "menu";
  let endHandled = false;

  const allList = () => window.PB_LEVELS.list;

  function nextLevelId(cur, pass) {
    if (!pass) return null;
    const arr = allList();
    const i = arr.findIndex(l => l.id === cur);
    if (i < 0 || i + 1 >= arr.length) return null;
    return arr[i + 1].id;
  }

  function unlockAfter(levelId, pass, res) {
    const pr = P().loadProgress();
    const arr = allList();
    const i = arr.findIndex(l => l.id === levelId);
    if (pass && i >= pr.unlocked && i + 1 < arr.length) pr.unlocked = i + 1;
    if (pass && (!pr.best[levelId] || res.score > pr.best[levelId].score)) {
      pr.best[levelId] = { score: res.score, grade: res.grade };
    }
    P().saveProgress(pr);
  }

  // ---------- 场景 ----------
  function toMenu() {
    screen = "menu";
    A().radarOff();
    P().renderMenu();
    P().show("menu");
  }

  function toLevels() {
    screen = "levels";
    A().radarOff();
    P().renderLevels();
    P().show("levels");
  }

  function openBriefing(id) {
    screen = "brief";
    A().radarOff();
    P().renderBriefing(id);
    P().show("brief");
  }

  function startLevel(id) {
    const o = O();
    endHandled = false;
    E().newGame(id);
    V().reset();
    V().setFcMode(o.fcMode || "bs");
    P().resetSig();
    P().setLevel(id);
    P().setFcTabs(o.fcMode || "bs");
    screen = "battle";
    P().show("battle");
    A().resume();
    A().setVolume(o.volume == null ? 60 : o.volume);
    A().setAlarms(o.alarms !== false);
    A().setHum(o.hum !== false);
    const S = E().S();
    if (S) S.speed = o.defaultSpeed || 1;
    if (S && S.iron) S.iron.radarOn = !!o.ironRadar;
    P().renderIronScope();
    P().showBanner("战备阶段 · 完成 BIT 与发射架 OPERATE", "warn", 2.4);
  }

  // ---------- 事件消费 ----------
  function consumeEvents() {
    const S = E().S();
    if (!S) return;
    let ev;
    while ((ev = S.events.shift())) {
      if (ev.type === "log") continue;
      switch (ev.type) {
        case "kill":
          if (ev.x !== undefined) V().spawnExplosion(ev.x, ev.y, ev.big);
          break;
        case "asset_hit":
          V().shakeStage(.9);
          break;
        case "tbm_alert":
          P().showBanner("TBM 预警 · 高速再入目标", "bad", 2.6);
          break;
        case "munition_launch": {
          const names = { ARM: "反辐射导弹", A2G: "对地导弹", LGB: "制导炸弹" };
          P().showBanner("敌方发射 " + (names[ev.mtype] || "弹药"), "bad", 2.4);
          break;
        }
        case "radar_hit":
          V().shakeStage(.8);
          P().showBanner("雷达阵面受损 · 探测距离下降", "bad", 2.6);
          break;
        case "streak_ready": {
          const labels = { f16: "F-16 CAP 支援", iron: "铁穹近程防空", awacs: "AWACS C2 支援" };
          P().showBanner("连杀奖励解锁 · " + (labels[ev.reward] || "支援"), "good", 2.4);
          break;
        }
        case "support_active": {
          const labels = { f16: "F-16 CAP 双机进场", iron: "铁穹系统接入", awacs: "AWACS C2 LINK 建立" };
          P().showBanner(labels[ev.supportType] || "支援已激活", "good", 2.2);
          break;
        }
        case "iron_miss":
          if (ev.x !== undefined) V().spawnExplosion(ev.x, ev.y, false);
          break;
        case "game_over":
          if (!endHandled) {
            endHandled = true;
            const res = E().computeScore();
            unlockAfter(res.levelId, res.pass, res);
            A().radarOff();
            if (ev.outcome === "ABORT") {
              setTimeout(() => toLevels(), 500);
            } else if (res.win) {
              P().showBanner("任务完成", "good", 1.6);
              setTimeout(() => { P().renderDebrief(res); screen = "debrief"; }, 1700);
            } else {
              P().showBanner("任务失败", "bad", 1.6);
              setTimeout(() => { P().renderDebrief(res); screen = "debrief"; }, 1700);
            }
          }
          break;
      }
    }
  }

  // ---------- 主循环 ----------
  function frame(ts) {
    const rdt = Math.min((ts - lastTs) / 1000 || 0, .1);
    lastTs = ts;
    const S = E().S();

    if (S && screen === "battle") {
      if ((S.phase === "LIVE" || S.phase === "PREP") && !S.paused) {
        let simDt = rdt * S.speed;
        while (simDt > 0) {
          const step = Math.min(simDt, .05);
          E().update(step);
          simDt -= step;
        }
      }
      consumeEvents();
      V().renderSearch(rdt);
      V().renderFire(rdt);
      const Sel = E().S();
      if (Sel && Sel.iron && Sel.iron.radarOn) V().renderIron(rdt);
      P().refreshBattle();
    }
    requestAnimationFrame(frame);
  }

  // ---------- 自适应缩放 ----------
  function fitStage() {
    // 缩放应用在 #app；#stage 固定 1600×900，且 CSS 已设 flex:none，不能被压缩
    const app = document.getElementById("app");
    const s = Math.min(window.innerWidth / 1600, window.innerHeight / 900);
    app.style.transform = "scale(" + s + ")";
  }

  // ---------- 快捷键 ----------
  function cycleHook() {
    const S = E().S();
    if (!S) return;
    const arr = S.tracks.slice().sort((a, b) => a.trkNo - b.trkNo);
    if (!arr.length) return;
    const i = arr.findIndex(t => t.tid === S.hookId);
    const next = arr[(i + 1) % arr.length];
    E().hookTrack(next.tid);
  }
  function cycleLauncher() {
    const S = E().S();
    if (!S) return;
    const arr = S.launchers.filter(l => l.state === "OPERATE");
    if (!arr.length) return;
    const i = arr.findIndex(l => l.id === S.selLS);
    E().selectLS(arr[(i + 1) % arr.length].id);
  }
  function hotkey(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const t = e.target;
    if (t && (t.tagName === "INPUT" || t.tagName === "SELECT" || t.tagName === "TEXTAREA")) return;
    if (e.key === "?" || (e.key === "/" && e.shiftKey)) {
      e.preventDefault(); A().ui(); P().toggleHelp(); return;
    }
    if (e.key === "Escape") { P().closeOverlays(); return; }
    if (screen !== "battle") return;
    const S = E().S();
    if (!S) return;
    switch (e.key) {
      case " ":
        e.preventDefault();
        if (S.phase === "LIVE" || S.phase === "PREP") { S.paused = !S.paused; A().ui(); }
        break;
      case "1": S.speed = 1; A().ui(); break;
      case "2": S.speed = 2; A().ui(); break;
      case "4": S.speed = 4; A().ui(); break;
      case "Tab":
        e.preventDefault(); A().ui(); cycleHook();
        break;
      case "h": case "H": A().ui(); cycleHook(); break;
      case "k": {                                  // K 锁定 / 解除锁定当前航迹（可同时多个）
        const tr = E().hooked();
        if (tr) E().toggleLock(tr.tid); else E().clearLocks();
        break;
      }
      case "K": A().ui(); E().clearLocks(); break;  // Shift+K 解除全部锁定
      case "j": case "J": {                         // J 铁穹雷达界面开关
        A().ui();
        const on = E().ironRadarToggle();
        if (window.PB_OPTIONS) window.PB_OPTIONS.set({ ironRadar: on });
        P().renderIronScope();
        break;
      }
      case "b": case "B": A().ui(); E().markClutter(); break;   // B 杂波抑制（人工判别）
      case "c": case "C": A().ui(); E().classifyTrack(); break;
      case "i": case "I": A().ui(); E().iffQuery(); break;
      case "m": case "M": A().ui(); E().markHostile(); break;
      case "a": case "A": A().ui(); E().requestAuth(); break;
      case "l": case "L": A().ui(); cycleLauncher(); break;
      case "f": case "F": A().ui(); E().engage(); break;
      case "v": case "V": {
        const m = V().cycleFcMode();
        P().setFcTabs(m);
        if (window.PB_OPTIONS) window.PB_OPTIONS.set({ fcMode: m });
        A().ui();
        break;
      }
    }
  }

  // ---------- 初始化 ----------
  function init() {
    window.__PB_INIT = (window.__PB_INIT || 0) + 1;

    if (window.PB_OPTIONS) {
      window.PB_OPTIONS.apply();
      A().setVolume(O().volume == null ? 60 : O().volume);
      A().setAlarms(O().alarms !== false);
    }

    V().init(document.getElementById("cv-search"), document.getElementById("cv-fire"),
      document.getElementById("cv-iron"));
    P().bindBattle();
    P().bindSettings();
    P().updateSettingsUI();
    P().renderMenu();
    P().show("menu");
    P().setFcTabs(V().getFcMode());

    document.getElementById("btn-continue").addEventListener("click", () => {
      A().resume(); A().ui();
      const pr = P().loadProgress();
      const arr = allList();
      openBriefing(arr[Math.min(pr.unlocked, arr.length - 1)].id);
    });
    document.getElementById("btn-levels").addEventListener("click", () => { A().resume(); A().ui(); toLevels(); });
    document.getElementById("btn-settings").addEventListener("click", () => {
      A().resume(); A().ui();
      P().updateSettingsUI();
      P().show("settings");
    });
    document.querySelectorAll("[data-back]").forEach(b =>
      b.addEventListener("click", () => { A().ui(); toMenu(); }));

    document.addEventListener("keydown", hotkey);
    window.addEventListener("resize", fitStage);
    window.addEventListener("blur", () => {
      const S = E().S();
      if (S && screen === "battle" && S.phase === "LIVE" && O().pauseOnBlur) S.paused = true;
    });
    document.addEventListener("visibilitychange", () => {
      if (document.hidden) {
        const S = E().S();
        if (S && screen === "battle" && S.phase === "LIVE" && O().pauseOnBlur) S.paused = true;
      }
    });

    fitStage();
    window.__PB_INIT_DONE = true;
    requestAnimationFrame(frame);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else init();

  return { toMenu, toLevels, openBriefing, startLevel, nextLevelId };
})();
