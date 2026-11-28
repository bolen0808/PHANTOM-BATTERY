/* panels.js — 菜单 / 关卡 / 简报 / 战术控制台 / 设置 / 结算 */
window.PB_PANELS = (function () {
  "use strict";
  const E = () => window.PB_ENGINE;
  const V = () => window.PB_VIEWS;
  const A = () => window.PB_AUDIO;
  const O = () => (window.PB_OPTIONS ? window.PB_OPTIONS.get() : {});

  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>]/g, ch => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" }[ch]));
  const pad2 = (n) => (n < 10 ? "0" + n : "" + n);
  const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
  const rad = Math.PI / 180;
  const wrapDeg = (a) => ((a % 360) + 360) % 360;
  const fmtDist = (m) => window.PB_OPTIONS ? window.PB_OPTIONS.fmtDist(m) : (m / 1000).toFixed(1) + " km";
  const distNum = (m) => {
    const v = O().units === "nm" ? m / 1852 : m / 1000;
    return v.toFixed(1).replace(/\.0$/, "");
  };

  // ---------- 场景切换 ----------
  function show(name) {
    document.querySelectorAll(".screen").forEach(el => el.classList.add("hidden"));
    const el = $("scr-" + name);
    if (el) el.classList.remove("hidden");
    if (name !== "battle") closeOverlays();
  }

  // ---------- 存档 ----------
  const SAVE_KEY = "patriot_sim_progress_v1";
  function loadProgress() {
    try { return JSON.parse(localStorage.getItem(SAVE_KEY)) || { unlocked: 0, best: {} }; }
    catch (e) { return { unlocked: 0, best: {} }; }
  }
  function saveProgress(p) {
    try { localStorage.setItem(SAVE_KEY, JSON.stringify(p)); } catch (e) {}
  }

  // ---------- 主菜单 ----------
  function renderMenu() {
    const p = loadProgress();
    const arr = window.PB_LEVELS.list;
    const lv = arr[Math.min(p.unlocked, arr.length - 1)];
    $("btn-continue").textContent = p.unlocked > 0 && lv
      ? "继续任务 · " + lv.tag + " " + lv.name
      : "开始训练";
    const sub = document.querySelector(".menu-status");
    if (sub) {
      const best = Object.keys(p.best || {}).length;
      sub.innerHTML = '<span class="dot g"></span>SYSTEM READY · ' + best + ' 个想定已记录 · LINK 16';
    }
  }

  // ---------- 关卡选择 ----------
  function renderLevels() {
    const p = loadProgress();
    const grid = $("lv-grid");
    grid.innerHTML = "";
    $("lv-sub").textContent = window.PB_LEVELS.list.length + " 个想定 · " + Object.keys(p.best || {}).length + " 已记录";
    window.PB_LEVELS.list.forEach((lv, i) => {
      const locked = i > p.unlocked;
      const best = p.best[lv.id];
      const card = document.createElement("div");
      card.className = "lv-card" + (locked ? " locked" : "");
      if (locked) {
        card.innerHTML =
          '<div class="lv-lock">LOCKED</div>' +
          '<div class="lv-type">' + esc(lv.type) + "</div>" +
          '<div class="lv-tag">' + lv.tag + "</div>" +
          '<div class="lv-name">?????</div>';
      } else {
        const grade = best ? best.grade : "—";
        card.innerHTML =
          '<div class="lv-type">' + esc(lv.type) + "</div>" +
          '<div class="lv-tag">' + lv.tag + "</div>" +
          '<div class="lv-name">' + esc(lv.name) + "</div>" +
          '<div class="lv-grade g' + grade + '">' + grade + "</div>" +
          '<div class="lv-meta">' + (best ? "BEST " + best.score : "NO RECORD") + "</div>" +
          '<div class="lv-bar" style="width:' + (best ? clamp(best.score / 14, 8, 100) : 4) + '%"></div>';
        card.addEventListener("click", () => { A().ui(); window.PB_MAIN.openBriefing(lv.id); });
      }
      grid.appendChild(card);
    });
  }

  // ---------- 简报 ----------
  let briefId = null;
  function renderBriefing(levelId) {
    briefId = levelId;
    const lv = window.PB_LEVELS.byId[levelId];
    $("bf-tag").textContent = lv.tag;
    $("bf-name").textContent = lv.name;
    $("bf-type").textContent = lv.type;
    $("bf-story").innerHTML = lv.story.split("\n").map(esc).join("<br>");
    $("bf-threat").innerHTML = lv.threat.split("\n").map(esc).join("<br>");
    $("bf-situ").innerHTML = lv.situ.split("\n").map(esc).join("<br>");
    $("bf-goals").innerHTML = lv.goals.map(g => "<li>" + esc(g) + "</li>").join("");
    const ammo = lv.launchers.map(l =>
      l.id + (l.offline ? " [离线]" : "") + "：PAC-2 ×" + l.pac2 + " / PAC-3 ×" + l.pac3
    ).join("　|　");
    $("bf-ammo").textContent = "弹药配置 — " + ammo;
    show("brief");
  }

  // ---------- 顶部 / 时钟 ----------
  function setLevel(levelId) {
    const lv = window.PB_LEVELS.byId[levelId];
    if (!lv) return;
    $("bt-level").textContent = lv.tag + " · " + lv.name;
    $("bt-mode").textContent = "PREP";
    $("bt-clock").textContent = "PREP";
    $("bt-tot").textContent = "TOT --:--";
    $("bt-roe").textContent = "ROE HOLD FIRE";
    $("bt-roe").classList.remove("cleared");
  }

  function setFcTabs(m) {
    document.querySelectorAll("#fc-tabs button").forEach(b => {
      b.classList.toggle("on", b.dataset.fc === m);
    });
  }

  function refreshTopBar(S) {
    const prep = S.phase === "PREP";
    $("bt-mode").textContent = S.phase === "OVER" ? "OVER" : (prep ? "PREP" : (S.paused ? "PAUSED" : "LIVE"));
    $("bt-mode").style.color = S.phase === "OVER" ? "var(--red)" : (prep ? "var(--amb)" : "var(--grn)");
    $("bt-clock").textContent = "T+" + E().fmtClock(prep ? 0 : S.t);
    $("bt-tot").textContent = prep ? "TOT --:--" : "TOT " + E().fmtClock(Math.max(0, S.lv.duration - S.t));
    const tr = E().hooked();
    // WEAPONS FREE：锁定即可交战；未识别/友方目标给出提示
    const tg = tr ? (E().S().targets.find(x => x.id === tr.tid)) : null;
    const friendly = tr && tr.iff === "FRIENDLY";
    $("bt-roe").textContent = prep ? "ROE HOLD FIRE"
      : friendly ? "⚠ FRIENDLY TRACK · 误击将失败"
        : (tr ? (tg && tg.def.isClutter ? "WEAPONS FREE · 回波可疑" : "WEAPONS FREE") : "WEAPONS FREE · 未锁定目标");
    $("bt-roe").classList.toggle("cleared", !prep && !friendly);
    $("bt-roe").classList.toggle("warn", !!(prep || friendly));
    document.querySelectorAll("#bt-speed-btns .spd[data-s]").forEach(b =>
      b.classList.toggle("on", S.phase !== "OVER" && !S.paused && S.speed === parseInt(b.dataset.s)));
    $("bt-pause").classList.toggle("on", S.paused);
    const scope = window.PB_OPTIONS ? window.PB_OPTIONS.scopeMeters() : 100000;
    const nLk = E().lockedCount();
    $("sp-mode").textContent = "PPI · " + fmtDist(scope) +
      (nLk ? " · LOCK " + nLk + "/" + E().MAX_LOCKS : "");
    $("sp-foot-l").textContent = "MODE 3D SEARCH · " + (S.radarMul < 1 ? "DEGRADED" : "NOMINAL");
    $("sp-foot-r").textContent = "SCAN 360° · " + Number(S.scanInterval).toFixed(1) + " s";
  }

  // ---------- 战斗主刷新 ----------
  function refreshBattle() {
    const S = E().S();
    if (!S) return;
    const prep = S.phase === "PREP";
    $("pnl-prep").classList.toggle("hidden", !prep);
    $("pnl-tracks").classList.toggle("hidden", prep);
    $("pnl-hook").classList.toggle("hidden", prep);

    refreshTopBar(S);
    if (prep) refreshPrep(S);
    else {
      refreshTrackTable(S);
      refreshHook(E().hooked(), S);
    }
    refreshWeapons(S);
    refreshChannels(S);
    refreshSupport(S);
    renderIronScope();
    refreshFireStatus(S);
    refreshLights(S);
    refreshLog(S);
    refreshMission(S);
    refreshTutorial(S);
  }

  // ---------- 战备 ----------
  function refreshPrep(S) {
    const allOperate = S.launchers.filter(l => !l.offline).every(l => l.state === "OPERATE");
    let h = "";
    const bit = S.sys.bit;
    if (bit === "OFFLINE") h += '<div class="prep-step">□ 雷达系统自检（BIT）</div>';
    else if (bit === "RUNNING") {
      const pct = Math.round(S.sys.bitProg / 5 * 100);
      h += '<div class="prep-step">▶ BIT 进行中…… ' + pct + '%</div><div class="bit-bar"><i style="width:' + pct + '%"></i></div>';
    } else h += '<div class="prep-step done">✔ 系统自检通过（BIT PASS）</div>';
    const nOp = S.launchers.filter(l => l.state === "OPERATE").length;
    const nNeed = S.launchers.filter(l => !l.offline).length;
    h += '<div class="prep-step ' + (nOp >= nNeed ? "done" : "") + '">' + (nOp >= nNeed ? "✔" : "□") +
      " 发射架转入 OPERATE（" + nOp + "/" + nNeed + "）</div>";
    h += '<div class="prep-sep"></div>';
    h += '<div class="prep-step done">✔ ECS 交战控制站 · IFF Mode 4 · LINK 16 ONLINE</div>';
    h += '<div class="prep-step done">✔ 火控通道 CH1–CH4 READY</div>';
    h += '<div class="prep-step done">✔ AN/MPQ-65 阵列温度 NOMINAL · 冷却流量 NOMINAL</div>';
    h += '<div class="prep-note">' + esc(S.lv.situ.split("\n")[0]) + "</div>";
    setHTML("prep-body", bit + "|" + S.sys.bitProg.toFixed(1) + "|" + nOp, h);
    $("prep-state").textContent = bit === "PASSED" ? (allOperate ? "READY" : "ARMING") : "STANDBY";
    $("hb-bit").disabled = bit !== "OFFLINE";
    $("bt-start-mission").disabled = !(bit === "PASSED" && allOperate);
  }

  // ---------- 航迹表 ----------
  function trkSymbol(tr, tg) {
    if (tg && tg.def.isMunition) return "▸";
    if (tr.iff === "FRIENDLY") return "○";
    if (tr.hostile) return "◇";
    if (tg && tg.def.ballistic) return "◆";
    if (tg && tg.type === "CRUISE") return "▽";
    return "△";
  }
  function trkStatus(tr, tg) {
    if (tg && tg.def.isMunition) return tg.def.code;
    if (tr.engaging) return "ENG";
    if (tr.evading) return "EVADE";
    if (tr.authorized) return "AUTH";
    if (tr.hostile) return "HOST";
    if (tr.iff === "FRIENDLY") return "FRND";
    if (tr.iff === "QUERY") return "QUERY";
    if (tg && tg.def.ballistic) return "TBM";
    if (tg && tg.type === "CRUISE") return "CM";
    return tr.confirmed ? "TRK" : "TENT";
  }
  function refreshTrackTable(S) {
    const rows = S.tracks.slice().sort((a, b) => a.trkNo - b.trkNo);
    let h = '<div class="trk-head"><span>TRK</span><span>SYM</span><span>TYPE</span><span>BRG</span><span>RNG</span><span>ALT</span><span>SPD</span><span>ST</span></div>';
    if (!rows.length) {
      h += '<div class="trk-empty">NO TRACKS · 搜索中……</div>';
    } else {
      rows.forEach(tr => {
        const tg = S.targets.find(t => t.id === tr.tid);
        const cls = [];
        if (S.hookId === tr.tid) cls.push("sel");
        if (E().isLocked(tr.tid)) cls.push("locked");
        if (tr.iff === "FRIENDLY") cls.push("friend");
        else if (tr.hostile) cls.push("hostile");
        const course = tr.course == null ? Math.atan2(tr.vx, tr.vy) : tr.course;
        h += '<div class="trk-row ' + cls.join(" ") + '" data-tid="' + tr.tid + '">' +
          '<span class="trk-no">' + pad2(tr.trkNo) + (E().isLocked(tr.tid) ? '<i class="trk-lock">L</i>' : "") + "</span>" +
          "<span>" + trkSymbol(tr, tg) + "</span>" +
          '<span class="trk-type">' + esc(tr.class || "UNK") + "</span>" +
          "<span>" + String(Math.round(wrapDeg(course / rad))).padStart(3, "0") + "</span>" +
          "<span>" + distNum(Math.hypot(tr.x, tr.y)) + "</span>" +
          "<span>" + (tr.alt / 1000).toFixed(1) + "</span>" +
          "<span>" + Math.round(tr.v) + "</span>" +
          '<span class="st">' + trkStatus(tr, tg) + "</span>" +
          "</div>";
      });
    }
    const sig = rows.map(tr => [
      tr.tid, tr.trkNo, Math.round(tr.x / 50), Math.round(tr.y / 50), Math.round(tr.alt / 50),
      Math.round(tr.v), tr.class, tr.iff, tr.hostile, tr.authorized, tr.engaging,
      E().isLocked(tr.tid) ? 1 : 0,
    ].join(":")).join("|") + "|" + S.hookId;
    setHTML("trk-table", sig, h);
    $("trk-count").textContent = rows.length + " TRACKS" +
      (E().lockedCount() ? " · LOCK " + E().lockedCount() + "/" + E().MAX_LOCKS : "");
  }

  // ---------- Hooked 数据 ----------
  const CLASS_SHORT = {
    FGT: "固定翼战机", BMB: "大型机", FRD: "友军战机", CIV: "民航机",
    CM: "巡航导弹", TBM: "弹道导弹", EWO: "电子战飞机", UAV: "无人机",
    STA: "强击机", ARM: "反辐射导弹", AGM: "对地导弹", LGB: "制导炸弹",
    CUT: "疑似杂波回波",
  };
  function snrOf(tr, tg) {
    const d = Math.max(Math.hypot(tg.x, tg.y), 1000);
    const rcs = Math.max(tg.rcs, .05);
    let snr = 42 - 20 * Math.log10(d / 10000) + 10 * Math.log10(rcs / 5);
    if (tr.jammed && !tr.burnActive) snr -= 13;
    if (tr.burnActive) snr += 5;
    return clamp(snr, 3, 48);
  }
  function refreshHook(tr, S) {
    const btns = {
      "hb-classify": tr && tr.confirmed && !tr.class,
      "hb-iff": tr && tr.confirmed && tr.iff === null,
      "hb-lock": !!tr,
      "hb-clutter": !!tr && !tr.engaging,
      "hb-hostile": tr && tr.confirmed && tr.iff !== "FRIENDLY" && !tr.hostile,
      "hb-auth": tr && tr.hostile && !tr.authorized && !tr.authReq,
      "hb-burn": tr && tr.jammed,
      "hb-engage": tr && !tr.engaging,          // WEAPONS FREE：锁定即可开火
    };
    Object.keys(btns).forEach(id => { $(id).disabled = !btns[id]; });
    const locked = tr && E().isLocked(tr.tid);
    $("hb-lock").textContent = locked ? "解除锁定" : "锁定目标";
    $("hb-lock").classList.toggle("on", !!locked);
    if (!tr) {
      setHTML("hook-body", "none", '<div class="hk-empty">（未选择航迹）<br>在左侧 PPI 或上方航迹表中点击目标</div>');
      $("hook-ch").textContent = "NO HOOK";
      return;
    }
    const tg = S.targets.find(t => t.id === tr.tid);
    const course = tr.course == null ? Math.atan2(tr.vx, tr.vy) : tr.course;
    const cell = (k, v, c) => '<div class="hk-cell"><span>' + k + '</span><b class="' + (c || "") + '">' + v + "</b></div>";
    let h = '<div class="hk-grid">';
    h += cell("航迹", "TRK-" + pad2(tr.trkNo) + (tr.confirmed ? "" : " 暂定"));
    h += cell("距离", fmtDist(Math.hypot(tr.x, tr.y)));
    h += cell("速度", Math.round(tr.v) + " m/s");
    h += cell("高度", (tr.alt / 1000).toFixed(1) + " km");
    h += cell("航向", String(Math.round(wrapDeg(course / rad))).padStart(3, "0") + "°");
    h += cell("RCS", (tr.rcs || 0).toFixed(1) + " m²");
    // 回波质量：杂波断续闪烁（伪装型时稳时断），真目标稳定，受扰目标降级
    const echo = tg && tg.def.isClutter
      ? (tg.mimic ? (Math.sin(S.t * 1.7 + tr.trkNo) > 0.3 ? "稳定" : "断续")
        : (Math.sin(S.t * 3.1 + tr.trkNo) > 0 ? "断续" : "闪烁"))
      : (tr.jammed && !tr.burnActive ? "受扰" : "稳定");
    h += cell("回波", echo, echo === "稳定" ? "" : "c-amb");
    h += cell("分类", tr.class ? (CLASS_SHORT[tr.class] || tr.classText.split("（")[0]) : "—", tr.class ? "c-amb" : "");
    h += cell("IFF", tr.iff === null ? "未询问" : tr.iff === "QUERY" ? "询问中…" : tr.iff === "FRIENDLY" ? "有应答 · 友方" : "无应答",
      tr.iff === "FRIENDLY" ? "c-blu" : tr.iff === "NONE" ? "c-red" : "");
    h += "</div>";
    let flags = "";
    if (locked) flags += '<span class="flag f-red">LOCKED</span>';
    if (tr.hostile) flags += '<span class="flag f-red">HOSTILE</span>';
    if (tr.authorized) flags += '<span class="flag f-green">AUTH</span>';
    if (tr.engaging) flags += '<span class="flag f-amb">ENGAGING</span>';
    if (tr.evading) flags += '<span class="flag f-amb">EVADING</span>';
    if (tr.jammed) flags += '<span class="flag f-ylw">JAMMED</span>';
    if (tr.burned && tr.jammed) flags += '<span class="flag f-cyn">BURN-THROUGH</span>';
    if (tg && tg.def.ballistic) flags += '<span class="flag f-red">TBM</span>';
    if (tg && tg.type === "CRUISE") flags += '<span class="flag f-amb">SEA-SKIMMER</span>';
    if (tg && tg.def.isMunition) flags += '<span class="flag f-red">MUNITION</span>';
    if (tg && tg.type === "STRIKE") flags += '<span class="flag f-amb">LOW-ALT</span>';
    h += '<div class="hk-flags">' + flags + "</div>";
    const snr = tg ? snrOf(tr, tg) : 0;
    h += '<div class="hk-signal"><span>SNR</span><i style="--w:' + clamp((snr - 3) / 45 * 100, 4, 100) + '%"></i><b>' + snr.toFixed(1) + ' dB</b></div>';
    const sig = [tr.tid, tr.trkNo, tr.confirmed, Math.round(Math.hypot(tr.x, tr.y) / 50),
      Math.round(tr.v), Math.round(tr.alt / 50), Math.round(course / rad), (tr.rcs || 0).toFixed(1),
      tr.class, tr.iff, tr.hostile, tr.authorized, tr.engaging, tr.jammed, tr.burned,
      tr.ch, Math.round(snr), locked, echo].join("|");
    setHTML("hook-body", sig, h);
    $("hook-ch").textContent = "CH-" + (tr.ch || "—") + " · TRK-" + pad2(tr.trkNo) +
      (E().lockedCount() ? " · LOCK " + E().lockedCount() + "/" + E().MAX_LOCKS : "");
  }

  // ---------- 武器 ----------
  function refreshWeapons(S) {
    let h = "";
    S.launchers.forEach(l => {
      const canBring = !l.offline && l.state === "STANDBY";
      h += '<div class="ls-card' + (S.selLS === l.id ? " sel" : "") + (l.offline ? " off" : "") + '" data-ls="' + l.id + '">';
      h += '<div class="ls-head"><b>' + l.id + "</b>";
      if (l.offline) h += '<span class="ls-state red">OFFLINE</span>';
      else if (l.state === "OPERATE") h += '<span class="ls-state grn">OPERATE</span>';
      else h += '<span class="ls-state ylw">STANDBY</span>';
      h += "</div>";
      h += '<div class="ls-ammo"><span class="' + (l.pac2 ? "" : "empty") + '">PAC-2 <b>' + l.pac2 + "</b></span>" +
        '<span class="' + (l.pac3 ? "" : "empty") + '">PAC-3 <b>' + l.pac3 + "</b></span></div>";
      if (!l.offline && l.state !== "OPERATE") {
        h += '<button class="btn btn-xs" data-bring="' + l.id + '" title="转入 OPERATE"' + (canBring && S.sys.bit === "PASSED" ? "" : " disabled") + ">OPERATE</button>";
      }
      h += "</div>";
    });
    const weapSig = S.launchers.map(l => l.id + l.state + l.pac2 + l.pac3).join(",") +
      "|" + S.selLS + "|" + S.ammoType + "|" + (S.sys.bit === "PASSED");
    setHTML("ls-list", weapSig, h);
    let a2 = 0, a3 = 0;
    S.launchers.forEach(l => { a2 += l.pac2; a3 += l.pac3; });
    $("ws-total").textContent = "PAC-2 " + a2 + " · PAC-3 " + a3;
    const ls = S.launchers.find(l => l.id === S.selLS);
    $("pk-pac2").classList.toggle("on", S.ammoType === "PAC2");
    $("pk-pac3").classList.toggle("on", S.ammoType === "PAC3");
    $("pk-pac2").disabled = !ls || ls.pac2 <= 0;
    $("pk-pac3").disabled = !ls || ls.pac3 <= 0;
  }

  function refreshChannels(S) {
    const chans = S.channels || [];
    let h = "";
    for (let i = 0; i < 4; i++) {
      const tid = chans[i];
      const tr = tid ? S.tracks.find(t => t.tid === tid) : null;
      const m = S.missiles.find(x => !x.dead && x.ch === i + 1);
      let cls = "", line = "IDLE";
      if (tr) {
        cls = m ? (m.activeLock ? "active terminal" : "active") : "active";
        line = "TRK-" + pad2(tr.trkNo) + " · " + (m ? (m.activeLock ? "TERM" : "MID") : "TRACK");
      }
      h += '<div class="ch-box ' + cls + '"><b>CH' + (i + 1) + "</b><i>" + line + "</i></div>";
    }
    const sig = chans.join(",") + "|" + S.missiles.filter(m => !m.dead && m.ch).map(m => m.ch + (m.activeLock ? "T" : "M")).join(",");
    setHTML("fc-channels", sig, h);
  }

  function refreshFireStatus(S) {
    let left = "NO DESIGNATED TRACK", right = "FCR STANDBY", tr = null;
    if (V().getFcMode() === "tws") {
      const inView = S.tracks.filter(t => Math.hypot(t.x, t.y) <= 60000);
      left = "TWS · " + inView.length + " CONTACTS · LOCK " + E().lockedCount() + "/" + E().MAX_LOCKS;
      right = "扫描线往复扫描 · 点击目标锁定/跟踪";
    } else {
      tr = S.tracks.find(t => t.engaging) || E().hooked();
    }
    if (tr) {
      const tg = S.targets.find(t => t.id === tr.tid);
      const ms = S.missiles.filter(m => !m.dead && m.tgtId === tr.tid);
      const m = ms[0];
      const mode = m ? (m.activeLock ? "TERMINAL" : m.phase === "COAST" ? "COAST/GLIDE" : m.phase === "SUSTAIN" ? "SUSTAIN" : "BOOST") : "TRACKING";
      left = "CH-" + (tr.ch || "—") + " · TRK-" + pad2(tr.trkNo) + " · " + (m ? m.def.code : "—") + " · " + mode;
      if (m && tg) {
        const d3 = Math.sqrt(Math.pow(tg.x - m.x, 2) + Math.pow(tg.y - m.y, 2) + Math.pow(tg.alt - m.alt, 2));
        const closing = Math.max(m.v + (tg.def.ballistic ? tg.v : 0), 300);
        const tti = d3 / closing;
        let pk = tg.def.ballistic ? (m.type === "PAC3" ? .82 : .05) : (m.type === "PAC3" ? .78 : .86);
        if (tr.jammed) pk -= .08;
        if (m.activeLock) pk += .05;
        pk = clamp(pk, .05, .98);
        right = "TTI " + tti.toFixed(1) + "s · PK " + pk.toFixed(2);
      } else {
        right = "SNR " + (tg ? snrOf(tr, tg).toFixed(1) : "—") + " dB · TQ " + (tr.confirmed ? (tr.jammed ? 52 : 94) : 35) + "%";
      }
    }
    const sig = left + "|" + right;
    if (statusSig !== sig) {
      statusSig = sig;
      $("fc-status").innerHTML = "<span>" + esc(left) + "</span><span>" + esc(right) + "</span>";
    }
  }

  // ---------- 连杀支援 ----------
  function refreshSupport(S) {
    const sup = S.support;
    if (!sup) return;
    const DS = window.PB_DEFS.SUPPORT;
    const ir = S.iron || { rounds: 0, max: 0 };
    const cfg = [
      ["f16", DS.f16At],
      ["iron", DS.ironAt],
      ["awacs", DS.awacsAt],
    ];
    cfg.forEach(([type, at]) => {
      const b = $("sup-" + type);
      if (!b) return;
      const stt = sup[type] || {};
      const until = stt.until || 0;
      const active = until > S.t;
      const earned = !!sup.earned[type];
      b.disabled = !earned || active;
      b.classList.toggle("ready", earned && !active);
      b.classList.toggle("active", active);
      const i = b.querySelector("i");
      if (type === "iron") {
        // 铁穹常驻：按钮 = 补给备弹
        if (i) i.textContent = earned ? "+" + window.PB_DEFS.IRON.perReward + " → " + ir.rounds + "/" + ir.max
          : "×" + ir.rounds + "/" + ir.max;
        b.title = earned
          ? "呼叫铁穹补给：备弹 +" + window.PB_DEFS.IRON.perReward + "（当前 " + ir.rounds + "/" + ir.max + "）"
          : "铁穹常驻在线 · 拦截半径 " + (window.PB_DEFS.IRON.range / 1000) + "km · 连杀 " + at + " 个补充备弹（当前 " + ir.rounds + " 发）";
      } else {
        if (i) i.textContent = active ? Math.ceil(until - S.t) + "s" : (earned ? "READY" : Math.min(sup.streak, at) + "/" + at);
        b.title = active
          ? "支援进行中 · 剩余 " + Math.ceil(until - S.t) + "s"
          : earned ? "点击呼叫支援" : "连续击杀 " + at + " 个敌对目标解锁（当前 " + sup.streak + "）";
      }
    });
  }

  // ---------- 铁穹雷达界面（左下方仪表板）----------
  function renderIronScope() {
    const S = E().S();
    const box = $("iron-box");
    if (!box) return;
    const on = !!(S && S.iron && S.iron.radarOn);
    box.classList.toggle("hidden", !on);
    const btn = $("sup-iron");
    if (btn) btn.classList.toggle("scope-on", on);
    const tog = $("iron-close");
    if (tog) tog.textContent = on ? "关闭" : "开启";
    if (!S || !S.iron) return;
    $("iron-mode").textContent = on ? "ONLINE" : "STANDBY";
    $("iron-rounds").textContent = "TAMIR ×" + S.iron.rounds + "/" + S.iron.max;
  }

  // ---------- 系统灯 ----------
  function refreshLights(S) {
    const lamp = (name, val, cls) =>
      '<div class="lamp-row"><span class="lamp ' + cls + '"></span>' + name + "<b>" + val + "</b></div>";
    let h = '<div class="lamp-grid">';
    h += lamp("ECS", "ONLINE", "g");
    h += lamp("RADAR", S.sys.bit === "PASSED" ? "OPERATE" : "STANDBY", S.sys.bit === "PASSED" ? "g" : "a");
    h += lamp("IFF", "ONLINE", "g");
    h += lamp("LINK 16", "ONLINE", "g");
    h += lamp("PWR", "NOMINAL", "g");
    h += lamp("COOLANT", S.phase === "LIVE" ? "FLOW" : "IDLE", S.phase === "LIVE" ? "g" : "a");
    S.launchers.forEach(l => h += lamp(l.id, l.offline ? "DOWN" : (l.state === "OPERATE" ? "OPER" : "STBY"),
      l.offline ? "r" : (l.state === "OPERATE" ? "g" : "a")));
    const sup = S.support || {};
    const supState = (k) => sup[k] && sup[k].until > S.t ? "ACTIVE " + Math.ceil(sup[k].until - S.t) + "s" : (sup.earned && sup.earned[k] ? "READY" : "STBY");
    const irS = S.iron || { rounds: 0, radarOn: false };
    h += lamp("F-16 CAP", supState("f16"), supState("f16").startsWith("ACTIVE") ? "g" : (supState("f16") === "READY" ? "a" : ""));
    h += lamp("IRON DOME", "TAMIR " + irS.rounds + (irS.radarOn ? " · RDR" : ""), irS.rounds > 0 ? "g" : "r");
    h += lamp("AWACS C2", supState("awacs"), supState("awacs").startsWith("ACTIVE") ? "g" : (supState("awacs") === "READY" ? "a" : ""));
    h += "</div>";
    h += '<div class="lamp-foot">BIT <b>' + (S.sys.bit === "PASSED" ? "PASS" : S.sys.bit) +
      '</b> · ARRAY <b>' + (S.phase === "LIVE" ? "ACTIVE" : "READY") + "</b></div>";
    setHTML("sys-lights", S.launchers.map(l => l.id + l.state).join(",") + S.sys.bit, h);
  }

  // ---------- 事件日志 ----------
  function refreshLog(S) {
    const logs = S.logs.slice(-10);
    const h = logs.length ? logs.map(l =>
      '<div class="log-row ' + (l.cls || "") + '"><span class="lt">T+' + E().fmtClock(l.t) + "</span>" + esc(l.text) + "</div>"
    ).join("") : '<div class="log-row sys">SYSTEM LOG EMPTY</div>';
    setHTML("event-log", logs.length + "|" + (logs.length ? logs[logs.length - 1].t + logs[logs.length - 1].text : ""), h);
    const box = $("event-log");
    box.scrollTop = box.scrollHeight;
  }

  // ---------- 任务信息 ----------
  function refreshMission(S) {
    const alive = S.targets.filter(t => !t.destroyed && (t.def.attack || t.def.jammer));
    const air = alive.filter(t => t.type === "FIGHTER" || t.type === "BOMBER" || t.type === "UAV").length;
    const cm = alive.filter(t => t.type === "CRUISE").length;
    const tbm = alive.filter(t => t.type === "TBM").length;
    const ewo = alive.filter(t => t.type === "JAMMER").length;
    const mun = alive.filter(t => t.def.isMunition).length;
    const a2 = S.launchers.reduce((n, l) => n + l.pac2, 0);
    const a3 = S.launchers.reduce((n, l) => n + l.pac3, 0);
    const busy = (S.channels || []).filter(Boolean).length;
    let h = '<div class="mi-grid">';
    h += '<div class="mi-row mi-wide">拦截 <b>' + S.stats.killed + " / " + S.stats.threatTotal +
      "</b> · 误击 <b class=\"" + (S.stats.friendlyFire ? "c-red" : "") + '">' + S.stats.friendlyFire + "</b></div>";
    h += '<div class="mi-row">资产 <b>' + S.assetLives + "</b></div>";
    h += '<div class="mi-row">通道 <b>' + busy + " / 4</b></div>";
    h += '<div class="mi-row">PAC-2 <b>' + a2 + "</b></div>";
    h += '<div class="mi-row">PAC-3 <b>' + a3 + "</b></div>";
    h += '<div class="mi-row">空中 <b>' + air + "</b></div>";
    h += '<div class="mi-row">连杀 <b>' + (S.support ? S.support.streak : 0) + "</b></div>";
    h += '<div class="mi-row mi-title">THREAT BOARD</div>';
    h += '<div class="mi-row">巡航 <b class="' + (cm ? "c-red" : "") + '">' + cm + "</b></div>";
    h += '<div class="mi-row">弹道 <b class="' + (tbm ? "c-red" : "") + '">' + tbm + "</b></div>";
    h += '<div class="mi-row">干扰 <b class="' + (ewo ? "c-red" : "") + '">' + ewo + "</b></div>";
    h += '<div class="mi-row">弹药 <b class="' + (mun ? "c-red" : "") + '">' + mun + "</b></div>";
    const nextW = S.lv.waves.find(w => w.t > S.t);
    h += '<div class="mi-row mi-wide">下一波 <b>' + (nextW ? "T+" + E().fmtClock(nextW.t) : "—") + "</b></div>";
    if (S.tbmAlerted) h += '<div class="mi-row mi-wide c-red blink">TBM 预警中 · 优先拦截</div>';
    h += "</div>";
    const sig = [S.stats.killed, S.stats.threatTotal, S.stats.friendlyFire, S.assetLives, a2, a3, busy,
      air, cm, tbm, ewo, mun, nextW ? nextW.t : -1, S.tbmAlerted].join("|");
    setHTML("mission-info", sig, h);
  }

  // ---------- 教程 ----------
  function refreshTutorial(S) {
    const bar = $("tut-bar");
    if (!S.tutorial || S.phase === "OVER") { bar.classList.add("hidden"); return; }
    const text = E().tutorialText();
    if (!text) { bar.classList.add("hidden"); return; }
    bar.classList.remove("hidden");
    $("tut-step").textContent = pad2(S.tutorial.step + 1) + "/" + pad2(S.lv.tutorial.length);
    $("tut-text").innerHTML = text.replace(/\[hl\]([\s\S]*?)\[\/hl\]/g, "<b>$1</b>");
  }

  // ---------- Banner ----------
  let bannerTimer = null;
  function showBanner(text, cls, secs) {
    const b = $("banner");
    const span = document.createElement("span");
    span.textContent = text;
    b.innerHTML = "";
    b.appendChild(span);
    b.className = "bn-" + (cls || "warn");
    clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => { b.className = "hidden"; }, (secs || 2.6) * 1000);
  }

  // ---------- 浮层 / 确认 ----------
  let modalOk = null;
  function confirmBox(title, text, onOk) {
    $("modal-title").textContent = title;
    $("modal-text").textContent = text;
    modalOk = onOk;
    $("modal").classList.remove("hidden");
  }
  function closeModal() {
    $("modal").classList.add("hidden");
    modalOk = null;
  }
  function showHelp() { $("help-overlay").classList.remove("hidden"); }
  function hideHelp() { $("help-overlay").classList.add("hidden"); }
  function toggleHelp() {
    const el = $("help-overlay");
    el.classList.toggle("hidden");
  }
  function closeOverlays() {
    closeModal();
    hideHelp();
  }

  // ---------- 绑定战斗 ----------
  function bindBattle() {
    $("bf-start").addEventListener("click", () => { A().ui(); window.PB_MAIN.startLevel(briefId); });
    $("bf-back").addEventListener("click", () => window.PB_MAIN.toLevels());

    $("cv-search").addEventListener("click", (ev) => {
      const S = E().S();
      if (!S || S.phase === "OVER") return;
      const r = ev.target.getBoundingClientRect();
      const px = (ev.clientX - r.left) / r.width * 1120;
      const py = (ev.clientY - r.top) / r.height * 1120;
      const tr = V().pickTrack(px, py);
      if (tr) E().toggleLock(tr.tid);     // 锁定 / 解除锁定（可同时多个目标）
      else E().clearLocks();              // 点空白处解除全部锁定
    });

    $("cv-fire").addEventListener("click", (ev) => {
      // TWS 模式下点击表盘内目标 = 锁定 / 解除锁定（并 Hook 为火控指定航迹）
      const S = E().S();
      if (!S || S.phase === "OVER") return;
      if (V().getFcMode() !== "tws") return;
      const r = ev.target.getBoundingClientRect();
      const px = (ev.clientX - r.left) / r.width * 1120;
      const py = (ev.clientY - r.top) / r.height * 1120;
      const tr = V().pickTws(px, py);
      if (tr) { E().toggleLock(tr.tid); E().hookTrack(tr.tid); }
    });

    $("iron-close").addEventListener("click", () => {
      A().ui();
      const on = E().ironRadarToggle();
      if (window.PB_OPTIONS) window.PB_OPTIONS.set({ ironRadar: on });
      renderIronScope();
    });

    $("trk-table").addEventListener("click", (ev) => {
      const row = ev.target.closest("[data-tid]");
      if (row) { A().ui(); E().hookTrack(row.dataset.tid); }
    });

    const ck = (id, fn) => $(id).addEventListener("click", () => {
      A().ui();
      const S = E().S();
      if (!S || S.phase === "OVER") return;
      fn();
    });
    ck("hb-classify", () => E().classifyTrack());
    ck("hb-iff", () => E().iffQuery());
    ck("hb-lock", () => { const tr = E().hooked(); if (tr) E().toggleLock(tr.tid); else E().clearLocks(); });
    ck("hb-clutter", () => E().markClutter());
    ck("hb-hostile", () => E().markHostile());
    ck("hb-auth", () => E().requestAuth());
    ck("hb-burn", () => E().burnThrough());
    ck("hb-engage", () => {
      if (O().confirmEngage) {
        if (!window.__pbArmed) {
          window.__pbArmed = true;
          const b = $("hb-engage");
          b.textContent = "CONFIRM FIRE ▸";
          b.classList.add("armed");
          setTimeout(() => {
            window.__pbArmed = false;
            b.textContent = "ENGAGE · 发射";
            b.classList.remove("armed");
          }, 3000);
          return;
        }
        window.__pbArmed = false;
        $("hb-engage").textContent = "ENGAGE · 发射";
        $("hb-engage").classList.remove("armed");
      }
      E().engage();
    });
    ck("pk-pac2", () => E().selectAmmo("PAC2"));
    ck("pk-pac3", () => E().selectAmmo("PAC3"));

    $("support-bar").addEventListener("click", (ev) => {
      const b = ev.target.closest("[data-support]");
      if (!b) return;
      A().ui();
      E().activateSupport(b.dataset.support);
    });

    document.querySelectorAll("#bt-speed-btns .spd[data-s]").forEach(b => {
      b.addEventListener("click", () => {
        const S = E().S();
        if (S) S.speed = parseInt(b.dataset.s);
        A().ui();
      });
    });
    $("bt-pause").addEventListener("click", () => {
      const S = E().S();
      if (S && (S.phase === "LIVE" || S.phase === "PREP")) { S.paused = !S.paused; A().ui(); }
    });
    $("bt-abort").addEventListener("click", () => {
      const S = E().S();
      if (!S || (S.phase !== "LIVE" && S.phase !== "PREP")) { window.PB_MAIN.toMenu(); return; }
      const doAbort = () => { A().ui(); E().endGame("ABORT", "任务中止。"); };
      if (O().confirmAbort) confirmBox("撤离任务", "终止当前任务并返回关卡选择？本次交战将不计入战绩。", doAbort);
      else doAbort();
    });

    ck("hb-bit", () => E().doBit());
    $("bt-start-mission").addEventListener("click", () => {
      const S = E().S();
      if (S && S.phase === "PREP") { A().ui(); E().startMission(); }
    });

    $("ls-list").addEventListener("click", (ev) => {
      const br = ev.target.closest("[data-bring]");
      if (br) { A().ui(); E().toggleLS(br.dataset.bring); return; }
      const card = ev.target.closest("[data-ls]");
      if (card) { A().ui(); E().selectLS(card.dataset.ls); }
    });

    document.querySelectorAll("#fc-tabs button").forEach(b => {
      b.addEventListener("click", () => {
        const m = b.dataset.fc;
        V().setFcMode(m);
        setFcTabs(m);
        if (window.PB_OPTIONS) window.PB_OPTIONS.set({ fcMode: m });
        A().ui();
      });
    });

    $("bt-help").addEventListener("click", () => { A().ui(); showHelp(); });
    $("help-close").addEventListener("click", () => { A().ui(); hideHelp(); });
    $("modal-cancel").addEventListener("click", () => { A().ui(); closeModal(); });
    $("modal-ok").addEventListener("click", () => { const fn = modalOk; closeModal(); A().ui(); if (fn) fn(); });
  }

  // ---------- 设置 ----------
  function setVal(id, v) { const el = $(id); if (el) el.value = v; }
  function setChk(id, v) { const el = $(id); if (el) el.checked = !!v; }
  function updateSettingsUI() {
    const o = O();
    setVal("set-theme", o.theme || "green");
    setVal("set-units", o.units || "km");
    setVal("set-scope", o.scopeRange || 100);
    setChk("set-grid", o.showGrid);
    setChk("set-scan", o.showScan);
    setChk("set-trail", o.showTrail);
    setChk("set-noise", o.showNoise);
    setVal("set-clutter", o.clutter || "STD");
    setChk("set-ironradar", o.ironRadar);
    setVal("set-fc", o.fcMode || "bs");
    setVal("set-ammo", o.defaultAmmo || "AUTO");
    setVal("set-ripple", o.rippleGap || 4.2);
    setVal("set-minrange", o.minRange || 3000);
    setVal("set-ecm", o.ecmMode || "NORMAL");
    setVal("set-vol", o.volume == null ? 60 : o.volume);
    setChk("set-hum", o.hum);
    setChk("set-alarms", o.alarms);
    setVal("set-speed", o.defaultSpeed || 1);
    setChk("set-blur", o.pauseOnBlur);
    setChk("set-confirm", o.confirmAbort);
    setChk("set-engage", o.confirmEngage);
  }
  function bindSettings() {
    const onSel = (id, fn) => $(id).addEventListener("change", () => { A().ui(); fn($(id).value); });
    const onChk = (id, fn) => $(id).addEventListener("change", () => { A().ui(); fn($(id).checked); });
    onSel("set-theme", v => { window.PB_OPTIONS.set({ theme: v }); V().refreshTheme(); });
    onSel("set-units", v => window.PB_OPTIONS.set({ units: v }));
    onSel("set-scope", v => window.PB_OPTIONS.set({ scopeRange: parseInt(v) }));
    onChk("set-grid", v => window.PB_OPTIONS.set({ showGrid: v }));
    onChk("set-scan", v => window.PB_OPTIONS.set({ showScan: v }));
    onChk("set-trail", v => window.PB_OPTIONS.set({ showTrail: v }));
    onChk("set-noise", v => window.PB_OPTIONS.set({ showNoise: v }));
    onSel("set-fc", v => { window.PB_OPTIONS.set({ fcMode: v }); V().setFcMode(v); setFcTabs(v); });
    onSel("set-ammo", v => window.PB_OPTIONS.set({ defaultAmmo: v }));
    onSel("set-ripple", v => window.PB_OPTIONS.set({ rippleGap: parseFloat(v) }));
    onSel("set-minrange", v => window.PB_OPTIONS.set({ minRange: parseInt(v) }));
    onSel("set-ecm", v => window.PB_OPTIONS.set({ ecmMode: v }));
    $("set-vol").addEventListener("input", () => {
      const v = parseInt($("set-vol").value, 10);
      window.PB_OPTIONS.set({ volume: v });
      A().setVolume(v);
    });
    onChk("set-hum", v => {
      window.PB_OPTIONS.set({ hum: v });
      if (v) A().radarOn(); else A().radarOff();
    });
    onChk("set-alarms", v => { window.PB_OPTIONS.set({ alarms: v }); A().setAlarms(v); });
    onSel("set-speed", v => window.PB_OPTIONS.set({ defaultSpeed: parseInt(v) }));
    onSel("set-clutter", v => window.PB_OPTIONS.set({ clutter: v }));
    onChk("set-ironradar", v => {
      window.PB_OPTIONS.set({ ironRadar: v });
      const S = E().S();
      if (S && S.iron) S.iron.radarOn = v;
    });
    onChk("set-blur", v => window.PB_OPTIONS.set({ pauseOnBlur: v }));
    onChk("set-confirm", v => window.PB_OPTIONS.set({ confirmAbort: v }));
    onChk("set-engage", v => window.PB_OPTIONS.set({ confirmEngage: v }));
    $("set-reset").addEventListener("click", () => {
      confirmBox("清除存档", "所有关卡解锁与最佳成绩将被清除，确定继续？", () => {
        saveProgress({ unlocked: 0, best: {} });
        renderMenu();
        window.PB_MAIN.toMenu();
      });
    });
    $("set-reset-options").addEventListener("click", () => {
      window.PB_OPTIONS.reset();
      updateSettingsUI();
      V().refreshTheme();
      A().setVolume(O().volume);
      A().setAlarms(O().alarms);
    });
  }

  // ---------- 结算 ----------
  function renderDebrief(res) {
    $("db-title").textContent = res.win ? "任务完成 · MISSION ACCOMPLISHED" : "任务失败 · MISSION FAILED";
    $("db-title").className = res.win ? "" : "fail";
    $("db-grade").textContent = res.grade;
    $("db-grade").className = "g" + res.grade;
    const rows = [
      ["拦截战果", res.killed + " / " + res.threatTotal],
      ["误击友方", res.friendlyFire + " 次"],
      ["阵地状态", res.assetAlive ? "存活" : "被毁"],
      ["弹药消耗", res.ammoUsed + " 枚"],
      ["敌方弹药拦截", (res.munitionsKilled || 0) + " 枚"],
      ["最高连杀", (res.bestStreak || 0) + " · 支援 " + (res.supportUsed || 0) + " 次"],
      ["平均反应", res.avgReact >= 0 ? res.avgReact.toFixed(1) + " s" : "—"],
      ["任务用时", window.PB_ENGINE.fmtClock(res.timeUsed)],
      ["总分", res.score],
    ];
    $("db-stats").innerHTML = rows.map(r => '<div class="db-row"><span>' + r[0] + "</span><b>" + r[1] + "</b></div>").join("");
    $("db-notes").innerHTML = (res.notes || []).map(n => "<div>" + esc(n) + "</div>").join("");
    const next = window.PB_MAIN.nextLevelId(res.levelId, res.pass);
    $("db-next").style.display = (res.pass && next) ? "" : "none";
    $("db-next").textContent = next ? ("下一关 ▸ " + window.PB_LEVELS.byId[next].tag + " " + window.PB_LEVELS.byId[next].name) : "下一关 ▸";
    $("db-retry").onclick = () => window.PB_MAIN.openBriefing(res.levelId);
    $("db-next").onclick = () => { const n2 = window.PB_MAIN.nextLevelId(res.levelId, true); if (n2) window.PB_MAIN.openBriefing(n2); };
    $("db-menu").onclick = () => window.PB_MAIN.toLevels();
    show("debrief");
  }

  // ---------- 签名缓存 ----------
  const sigCache = {};
  let statusSig = "";
  function setHTML(id, sig, html) {
    if (sigCache[id] === sig) return false;
    sigCache[id] = sig;
    $(id).innerHTML = html;
    return true;
  }
  function resetSig() {
    Object.keys(sigCache).forEach(k => delete sigCache[k]);
    statusSig = "";
  }

  return {
    show, renderMenu, renderLevels, renderBriefing, renderDebrief,
    bindBattle, bindSettings, updateSettingsUI, refreshBattle, showBanner,
    loadProgress, saveProgress, resetSig, setLevel, setFcTabs, refreshTheme: () => V().refreshTheme(),
    renderIronScope,
    confirmBox, closeModal, showHelp, hideHelp, toggleHelp, closeOverlays,
    briefId: () => briefId,
  };
})();
