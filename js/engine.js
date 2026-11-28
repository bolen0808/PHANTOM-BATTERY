/* engine.js — 仿真内核：目标运动 / 雷达探测 / 航迹管理 / 导引与杀伤 / 交战流程 / 评分 */
window.PB_ENGINE = (function () {
  "use strict";
  const D = window.PB_DEFS;
  const TAU = Math.PI * 2;

  // ---------- 工具 ----------
  const clamp = (v, a, b) => v < a ? a : (v > b ? b : v);
  function wrapPi(a) { while (a > Math.PI) a -= TAU; while (a < -Math.PI) a += TAU; return a; }
  const brg2xy = (brgDeg, distM) => {
    const r = brgDeg * Math.PI / 180;
    return { x: Math.sin(r) * distM, y: Math.cos(r) * distM };
  };
  const dist2d = (ax, ay, bx, by) => Math.hypot(ax - bx, ay - by);
  const fmt2 = (n) => (n < 10 ? "0" + n : "" + n);

  let st = null;
  let gameSeq = 0;
  let trkCounter = 0, tgtCounter = 0, misCounter = 0;

  // 仿真时间延时队列：暂停时冻结、加速时同比加速（旧版 setTimeout 会在暂停中触发）
  function gDelay(fn, ms) {
    if (!st) return;
    st.delays.push({ due: st.t + ms / 1000, fn, g: st.gameId });
  }
  function processDelays() {
    if (!st || !st.delays || !st.delays.length) return;
    let guard = 0;
    while (st.delays.length && guard++ < 64) {
      st.delays.sort((a, b) => a.due - b.due);
      const d = st.delays[0];
      if (d.due > st.t) break;
      st.delays.shift();
      if (d.g !== st.gameId || st.phase === "OVER") continue;
      d.fn();
    }
  }

  // ---------- 新开局 ----------
  function newGame(levelId) {
    const lv = window.PB_LEVELS.byId[levelId];
    const opts = window.PB_OPTIONS ? Object.assign({}, window.PB_OPTIONS.get()) : {};
    const has2 = lv.launchers.some(l => (l.pac2 || 0) > 0);
    const has3 = lv.launchers.some(l => (l.pac3 || 0) > 0);
    let ammoType = null;
    if (opts.defaultAmmo === "PAC3" && has3) ammoType = "PAC3";
    else if (opts.defaultAmmo === "PAC2" && has2) ammoType = "PAC2";
    gameSeq++;
    st = {
      gameId: gameSeq,
      lv, levelId,
      opts,
      t: 0, speed: 1, paused: false,
      phase: "PREP",
      outcome: null, overReason: "",
      assetLives: lv.assetLives || 1,
      sys: { bit: "OFFLINE", bitProg: 0, radar: "STANDBY", ecs: "ONLINE", iff: "ONLINE", link: "ONLINE" },
      launchers: lv.launchers.map(l => ({
        id: l.id, dx: l.dx, dy: l.dy,
        pac2: l.pac2 || 0, pac3: l.pac3 || 0,
        state: l.offline ? "OFFLINE" : "STANDBY",
      })),
      selLS: null,
      ammoType,
      targets: [], tracks: [], missiles: [],
      pendingTargets: [],
      channels: new Array(D.ENGAGE.channels).fill(null),
      delays: [],
      waves: lv.waves.map(w => ({ t: w.t, spawns: w.spawns, fired: false, tids: [], cleared: false, clearedAt: 0 })),
      waveGap: lv.waveGap || 10,
      events: [], logs: [],
      hookId: null,
      locks: [],                 // 多目标锁定：可同时锁定的航迹（上限 = 火控通道数）
      tbmAlerted: false, tbmAlertRecent: 0,
      support: {
        streak: 0,
        earned: { f16: false, iron: false, awacs: false },
        f16: { until: 0, next: 0, shots: 0, planes: [] },
        awacs: { until: 0 },
      },
      // 铁穹：开局即在线，随连杀得分补充备弹
      iron: {
        rounds: D.IRON.startRounds, max: D.IRON.maxRounds,
        next: 0, kills: 0, dryNoted: false, radarOn: false,
        shots: [],                 // 近期拦截事件（供雷达界面绘制）
      },
      clutterOn: true,
      clutterNext: 0,              // 下一次杂波生成时刻
      stats: { killed: 0, threatTotal: 0, friendlyFire: 0, shots: 0, detT: {}, authT: {}, engT: {}, ammoUsed: 0, detected: 0, assetHits: 0,
        munitions: 0, munitionsKilled: 0, radarHits: 0, streak: 0, bestStreak: 0, supportUsed: 0,
        clutterSuppressed: 0, ironKills: 0 },
      tutorial: (lv.tutorial && lv.tutorial.length) ? { step: 0, finished: false, endTimer: -1 } : null,
      endTimer: -1, minLiveT: 40,
      authDelay: lv.authDelay || D.ENGAGE.authDelay,
      radarMul: lv.radarMul || 1,
      scanInterval: lv.scanInterval || D.RADAR.scanInterval,
      scanT: 0,
    };
    lv.waves.forEach(w => w.spawns.forEach(s => {
      const def = D.AIR[s.type];
      if (def.attack || def.jammer) st.stats.threatTotal++;
    }));
    trkCounter = 0; tgtCounter = 0; misCounter = 0;
    log("系统加电。等待自检指令。", "sys");
    log("AN/MPQ-65 雷达 STANDBY · 交战控制站 ECS 在线", "sys");
    return st;
  }
  const S = () => st;

  // ---------- 事件与日志 ----------
  function emit(type, data) {
    st.events.push(Object.assign({ type, t: st.t }, data || {}));
    if (st.tutorial) tutorialCheck(type);
  }
  function log(text, cls) {
    // 同类拒绝类日志 2.5s 内只记一条（防连续操作刷屏）
    if (cls === "bad" || cls === "warn") {
      const last = st.logs[st.logs.length - 1];
      if (last && last.text === text && st.t - last.t < 2.5) return;
    }
    st.logs.push({ t: st.t, text, cls: cls || "" });
    if (st.logs.length > 400) st.logs.shift();
    emit("log", { text, cls });
  }

  // ---------- 战备操作 ----------
  function doBit() {
    if (st.sys.bit !== "OFFLINE") return;
    st.sys.bit = "RUNNING"; st.sys.bitProg = 0;
    log("BIT 自检序列启动……", "sys");
    emit("bit_start");
  }
  function toggleLS(lsId) {
    const ls = st.launchers.find(l => l.id === lsId);
    if (!ls) return;
    if (ls.state === "OFFLINE") { log(lsId + " 链路故障，无法切换。", "bad"); PB_AUDIO.deny(); return; }
    if (st.sys.bit !== "PASSED") { log("BIT 未完成，火力单元无法转入 OPERATE。", "warn"); PB_AUDIO.deny(); return; }
    emit("ls_click", { lsId });
    if (ls.state === "STANDBY") {
      ls.state = "OPERATE";
      log(lsId + " 发射架转 OPERATE，弹药接口激活。", "good");
      emit("ls_operate", { lsId });
      if (st.launchers.every(x => x.offline || x.state === "OPERATE")) emit("all_operate");
    } else if (ls.state === "OPERATE") {
      ls.state = "STANDBY";
      log(lsId + " 发射架转回 STANDBY。", "warn");
    }
  }
  function startMission() {
    if (st.phase !== "PREP") return;
    if (st.sys.bit !== "PASSED") { log("无法开始：BIT 未通过。", "bad"); PB_AUDIO.deny(); return; }
    if (!st.launchers.some(l => l.state === "OPERATE")) { log("无法开始：至少一台发射架需处于 OPERATE。", "bad"); PB_AUDIO.deny(); return; }
    st.phase = "LIVE";
    st.minLiveT = st.lv.id === "T0" ? 55 : 40;
    log("任务开始。搜索雷达转入 TBM/AA 混合搜索模式。", "sys");
    emit("mission_start");
  }

  // ---------- 航迹操作 ----------
  function trackById(id) { return st.tracks.find(t => t.tid === id); }
  function releaseChannel(tr) {
    if (!tr || !tr.ch) return;
    if (st.channels && st.channels[tr.ch - 1] === tr.tid) st.channels[tr.ch - 1] = null;
    tr.ch = null;
  }
  function removeTarget(tg) {
    const tr = trackById(tg.id);
    releaseChannel(tr);
    dropLock(tg.id);
    st.tracks = st.tracks.filter(x => x.tid !== tg.id);
    if (st.hookId === tg.id) st.hookId = null;
  }
  function awacsActive() { return !!(st.support && st.support.awacs.until > st.t); }
  function classTextOf(tg) {
    if (tg.def.isClutter) return "回波断续、无稳定多普勒 —— 疑似地物 / 海面 / 气象杂波";
    switch (tg.type) {
      case "FIGHTER": case "FRIENDLY": return "固定翼战机特征（RCS 中等，高亚音速）";
      case "BOMBER": case "CIVIL": return "大型固定翼（轰炸机 / 运输机 / 客机类）";
      case "CRUISE": return "小型低速掠地目标 —— 巡航导弹特征";
      case "TBM": return "高速再入目标 —— 战术弹道导弹";
      case "UAV": return "小型慢速目标 —— 无人机特征";
      case "JAMMER": return "中型固定翼 —— 关联强电磁干扰源";
      case "STRIKE": return "低空高速目标 —— 强击机 / 对地攻击机";
      case "ARM": return "高速小型弹药 —— 反辐射导弹特征";
      case "A2G": return "低空巡航弹药 —— 对地攻击导弹";
      case "LGB": return "低速小型弹药 —— 制导炸弹";
      default: return "未知";
    }
  }
  function resetStreak(reason) {
    if (!st.support || st.support.streak <= 0) return;
    st.support.streak = 0;
    emit("streak_reset", { reason: reason || "" });
  }
  function hooked() { return st.hookId ? trackById(st.hookId) : null; }
  function hookTrack(tid) {
    if (tid === null) {
      st.hookId = null;
      return;
    }
    const tr = trackById(tid);
    if (!tr) return;
    st.hookId = tid;
    log("Hook 航迹 TRK-" + fmt2(tr.trkNo) + "。", "sys");
    PB_AUDIO.click();
    emit("hook", { tid });
  }

  // ---------- 多目标锁定 ----------
  // 搜索雷达可同时锁定多个航迹（上限 = 火控通道数），PPI 上以自中心辐射的红线表示。
  const MAX_LOCKS = D.ENGAGE.channels;
  function isLocked(tid) { return st.locks.indexOf(tid) >= 0; }
  function lockedCount() { return st.locks.length; }
  function lockedTracks() { return st.locks.map(trackById).filter(Boolean); }
  function dropLock(tid) {
    if (st.locks.indexOf(tid) < 0) return;
    st.locks = st.locks.filter(x => x !== tid);
    if (st.hookId === tid) st.hookId = st.locks.length ? st.locks[st.locks.length - 1] : null;
    emit("lock", { tid, on: false, count: st.locks.length });
  }
  function lockTrack(tid, on) {
    const tr = trackById(tid);
    if (!tr) return false;
    const has = isLocked(tid);
    const want = (on === undefined) ? !has : !!on;
    if (want === has) return has;
    if (want) {
      if (st.locks.length >= MAX_LOCKS) {
        log("同时锁定已达上限 " + MAX_LOCKS + " 个（火控通道）。", "warn");
        PB_AUDIO.deny();
        return false;
      }
      st.locks.push(tid);
      st.hookId = tid;                     // 新锁定的目标同时接管 HOOKED 数据面板
      log("TRK-" + fmt2(tr.trkNo) + " 锁定 LOCK " + st.locks.length + "/" + MAX_LOCKS + "。", "sys");
    } else {
      st.locks = st.locks.filter(x => x !== tid);
      if (st.hookId === tid) st.hookId = st.locks.length ? st.locks[st.locks.length - 1] : null;
      log("TRK-" + fmt2(tr.trkNo) + " 解除锁定 LOCK " + st.locks.length + "/" + MAX_LOCKS + "。", "sys");
    }
    PB_AUDIO.click();
    emit("lock", { tid, on: want, count: st.locks.length });
    return want;
  }
  function toggleLock(tid) { return lockTrack(tid); }
  function clearLocks() {
    const n = st.locks.length;
    if (!n) return 0;
    st.locks = [];
    if (st.hookId) st.hookId = null;
    log("解除全部锁定（" + n + " 个航迹）。", "sys");
    emit("lock", { tid: null, on: false, count: 0 });
    return n;
  }
  function classifyTrack() {
    const tr = hooked(); if (!tr) return;
    const tg = st.targets.find(t => t.id === tr.tid);
    if (!tg) return;
    const text = classTextOf(tg);
    tr.class = tg.def.code; tr.classText = text;
    log("TRK-" + fmt2(tr.trkNo) + " 分类：" + text, "sys");
    PB_AUDIO.click();
    emit("classify", { tid: tr.tid });
  }
  function iffQuery() {
    const tr = hooked(); if (!tr) return;
    if (tr.iff === "QUERY") return;
    if (tr.iff === "FRIENDLY" || tr.iff === "NONE") { log("TRK-" + fmt2(tr.trkNo) + " 已有 IFF 结果。", "warn"); return; }
    tr.iff = "QUERY";
    log("向 TRK-" + fmt2(tr.trkNo) + " 发送 Mode 4 询问……", "sys");
    PB_AUDIO.iffQuery();
    emit("iff_query", { tid: tr.tid });
    gDelay(() => {
      const t2 = trackById(tr.tid); if (!t2) return;
      const tg = st.targets.find(x => x.id === tr.tid); if (!tg) return;
      const has = tg.def.iff;
      t2.iff = has ? "FRIENDLY" : "NONE";
      if (has) { log("TRK-" + fmt2(t2.trkNo) + " IFF 应答有效 —— 判定友方，禁止交战。", "good"); PB_AUDIO.iffFriend(); emit("iff_friend", { tid: t2.tid }); }
      else { log("TRK-" + fmt2(t2.trkNo) + " IFF 无应答。", "warn"); PB_AUDIO.iffNone(); emit("iff_none", { tid: t2.tid }); }
      emit("iff_done", { tid: t2.tid, result: has ? "FRIENDLY" : "NONE" });
    }, 1800);
  }
  function markHostile() {
    const tr = hooked(); if (!tr) return;
    if (tr.iff === "FRIENDLY") {
      log("拒绝标注：TRK-" + fmt2(tr.trkNo) + " IFF 应答有效，属友方目标！", "bad");
      PB_AUDIO.deny(); return;
    }
    if (tr.hostile) return;
    tr.hostile = true;
    log("TRK-" + fmt2(tr.trkNo) + " 已标注 HOSTILE。", "warn");
    PB_AUDIO.click();
    emit("hostile_mark", { tid: tr.tid });
  }
  function requestAuth() {
    const tr = hooked(); if (!tr) return;
    if (!tr.hostile) { log("请先标注敌对再请求授权。", "warn"); PB_AUDIO.deny(); return; }
    if (tr.authorized || tr.authReq) return;
    tr.authReq = true;
    log("向 ICC/TD 请示 TRK-" + fmt2(tr.trkNo) + " 交战授权……", "sys");
    PB_AUDIO.radio();
    gDelay(() => {
      const t2 = trackById(tr.tid); if (!t2 || !t2.hostile) return;
      t2.authorized = true; t2.authT = st.t;
      log("ICC/TD：TRK-" + fmt2(t2.trkNo) + " 同意交战 —— CLEARED TO ENGAGE。", "good");
      PB_AUDIO.authOK();
      emit("auth_granted", { tid: t2.tid });
    }, st.authDelay * 1000);
  }
  function burnThrough() {
    const tr = hooked(); if (!tr) return;
    if (!tr.jammed) { log("该航迹未受干扰影响。", "warn"); return; }
    tr.burned = !tr.burned;
    log("TRK-" + fmt2(tr.trkNo) + " 烧穿模式 " + (tr.burned ? "开启 —— 精确跟踪，刷新率减半" : "关闭") + "。", "sys");
    PB_AUDIO.click();
  }
  function selectLS(lsId) {
    const ls = st.launchers.find(l => l.id === lsId);
    if (!ls || ls.state !== "OPERATE") return;
    st.selLS = lsId;
    PB_AUDIO.click();
    emit("ls_selected", { lsId });
  }
  // ---------- 杂波抑制（人工判别）----------
  // 回波断续 / 无稳定多普勒 / 不响应 IFF 的接触点可判定为杂波并清除；
  // 若判定对象其实是真目标（回波稳定连续），则拒绝并保留航迹。
  function markClutter() {
    const tr = hooked(); if (!tr) return;
    const tg = st.targets.find(t => t.id === tr.tid);
    if (!tg) return;
    if (!tg.def.isClutter) {
      log("杂波抑制：TRK-" + fmt2(tr.trkNo) + " 回波稳定连续，判定为真目标，航迹保留。", "warn");
      PB_AUDIO.deny();
      return;
    }
    removeTarget(tg);
    tg.destroyed = true;
    st.stats.clutterSuppressed++;
    log("杂波抑制：TRK-" + fmt2(tr.trkNo) + " 判定为杂波，已从航迹表清除（" + st.stats.clutterSuppressed + "）。", "good");
    PB_AUDIO.click();
    emit("clutter_suppressed", { tid: tg.id, x: tg.x, y: tg.y });
  }
  // 手动选择弹种
  function selectAmmo(type) {
    if (!st) return;
    const l = st.launchers.find(x => x.id === st.selLS);
    if (!l) { log("未选定火力单元。", "warn"); PB_AUDIO.deny(); return; }
    if (type === "PAC2" && l.pac2 <= 0) { log(l.id + " 无 PAC-2 可用。", "warn"); PB_AUDIO.deny(); return; }
    if (type === "PAC3" && l.pac3 <= 0) { log(l.id + " 无 PAC-3 可用。", "warn"); PB_AUDIO.deny(); return; }
    st.ammoType = type;
    log("弹种选定：" + (type === "PAC3" ? "PAC-3（命中杀伤）" : "PAC-2 GEM-T（TVM 半主动）"), "sys");
    PB_AUDIO.click();
  }

  // ---------- 交战 ----------
  function engage() {
    const tr = hooked();
    if (!tr) { log("未 Hook 目标。", "bad"); PB_AUDIO.deny(); return; }
    if (!st.selLS) { log("未选定火力单元。", "bad"); PB_AUDIO.deny(); return; }
    const ls = st.launchers.find(l => l.id === st.selLS);
    if (!ls || ls.state !== "OPERATE") { log("火力单元不可用。", "bad"); PB_AUDIO.deny(); return; }
    const tg = st.targets.find(t => t.id === tr.tid);
    if (!tg || tg.destroyed) return;
    // 交战规则：WEAPONS FREE —— 锁定即可开火，不再要求完成敌我识别或营部授权
    if (tr.engaging) { log("该目标已有交战在执行中。", "warn"); PB_AUDIO.deny(); return; }
    if (tr.iff === "FRIENDLY") {
      log("★ 警告：TRK-" + fmt2(tr.trkNo) + " IFF 应答有效 —— 交战将判定为误击（任务失败）！", "bad");
    } else if (tg.def.isClutter) {
      log("提示：TRK-" + fmt2(tr.trkNo) + " 回波断续 —— 可能为杂波，发射将浪费弹药。", "warn");
    }
    const d = dist2d(tg.x, tg.y, 0, 0);
    const minR = (st.opts && st.opts.minRange) || D.ENGAGE.minLaunchRange;
    if (d < minR) { log("目标距离过近（" + Math.round(d / 1000) + "km < " + Math.round(minR / 1000) + "km 最小交战距离）。", "bad"); PB_AUDIO.deny(); return; }

    let mtype;
    if (tg.def.ballistic) {
      if (ls.pac3 <= 0) { log(ls.id + " 无 PAC-3 —— 弹道目标必须使用 PAC-3。", "bad"); PB_AUDIO.deny(); return; }
      mtype = "PAC3";
    } else if (st.ammoType === "PAC2" && ls.pac2 > 0) {
      mtype = "PAC2";
    } else if (st.ammoType === "PAC3" && ls.pac3 > 0) {
      mtype = "PAC3";
    } else {
      if (ls.pac3 > 0 && ls.pac2 <= 0) mtype = "PAC3";
      else if (ls.pac2 > 0) mtype = "PAC2";
      else { log(ls.id + " 弹药耗尽。", "bad"); PB_AUDIO.deny(); return; }
    }
    fireMissile(ls, mtype, tr, tg, false);
    if (tg.def.ballistic && mtype === "PAC3") {
      const gap = (st.opts && st.opts.rippleGap) || D.ENGAGE.rippleGap;
      log("PAC-3 双发 ripple 编程：第二发 " + gap.toFixed(1) + "s 后出架。", "sys");
      gDelay(() => {
        const l2 = st.launchers.find(x => x.id === ls.id);
        const t2 = trackById(tr.tid);
        const g2 = st.targets.find(x => x.id === tr.tid);
        if (!l2 || !g2 || g2.destroyed) return;
        if (l2.state === "OPERATE" && l2.pac3 > 0 && t2) fireMissile(l2, "PAC3", t2, g2, true);
      }, gap * 1000);
    }
    emit("engage", { tid: tr.tid, lsId: ls.id, type: mtype });
  }

  function fireMissile(ls, mtype, tr, tg, isRipple) {
    const md = D.MISSILES[mtype];
    if (mtype === "PAC2") { if (ls.pac2 <= 0) return; ls.pac2--; }
    else { if (ls.pac3 <= 0) return; ls.pac3--; }
    if (st.stats.engT[tr.tid] === undefined) st.stats.engT[tr.tid] = st.t;   // 首次交战时刻（反应时间评分）
    // 分配火控通道（TBM ripple 第二发沿用同一通道）
    if (!tr.ch) {
      const free = st.channels.indexOf(null);
      const ch = free >= 0 ? free + 1 : 1;
      st.channels[ch - 1] = tr.tid;
      tr.ch = ch;
      log("火控通道 CH-" + ch + " 分配至 TRK-" + fmt2(tr.trkNo) + "。", "sys");
    }
    st.stats.shots++; st.stats.ammoUsed++;
    misCounter++;
    // PIP（预测拦截点）初始航向解算 —— 按真实速度剖面（BOOST 7s 线性加速→巡航）迭代会合点
    const boostD = (md.vs + md.vmax) / 2 * 7;              // 加速段飞行距离
    const cruiseV = md.vmax * 0.97;
    let pipT = Math.hypot(tg.x - ls.dx, tg.y - ls.dy) / cruiseV;
    let pipX = tg.x, pipY = tg.y;
    for (let k = 0; k < 30; k++) {
      pipX = tg.x + Math.sin(tg.course) * tg.v * pipT;
      pipY = tg.y + Math.cos(tg.course) * tg.v * pipT;
      const L = Math.hypot(pipX - ls.dx, pipY - ls.dy);
      pipT = L <= boostD ? L / ((md.vs + md.vmax) / 2) : 7 + (L - boostD) / cruiseV;
    }
    st.missiles.push({
      id: "M" + fmt2(misCounter),
      type: mtype, def: md, lsId: ls.id,
      x: ls.dx, y: ls.dy, alt: 2,
      hdg: Math.atan2(pipX - ls.dx, pipY - ls.dy),
      v: md.vs, tgtId: tg.id,
      ch: tr.ch || 1,
      state: "BOOST", t: 0, missMin: 1e9, judged: false,
      activeLock: false, dead: false, deadT: 0,
      boostT: mtype === "PAC3" ? 3.0 : 3.6,
    });
    tr.engaging = true;
    // 交战中的目标自动纳入锁定集（PPI 上持续显示辐射锁定线）
    if (!isLocked(tr.tid) && st.locks.length < MAX_LOCKS) {
      st.locks.push(tr.tid);
      emit("lock", { tid: tr.tid, on: true, count: st.locks.length });
    }
    if (!isRipple && !tg.evade) startEvasion(tg);
    log(ls.id + " 发射 " + md.name + (isRipple ? "（ripple 第 2 发）" : "") + " —— 导弹出架！", "good");
    PB_AUDIO.launch();
    if (md.tvma) log("雷达已捕获导弹，TVM 上行数据链建立，目标照射开启。", "sys");
    else log("雷达已捕获导弹，Ka 波段主动导引头上行链路建立。", "sys");
  }

  // ---------- 波次生成 ----------
  function spawnWave() {
    st.waves.forEach(w => {
      if (!w.fired && st.t >= w.t) {
        w.fired = true;
        w.spawnedAt = st.t;
        w.spawns.forEach(s => {
          const tg = spawnTarget(s);
          if (tg) w.tids.push(tg.id);
        });
      }
    });
  }
  function spawnTarget(s) {
    const def = D.AIR[s.type];
    if (!def) return null;
    const p = brg2xy(s.bearing, s.dist * 1000);
    tgtCounter++;
    const course = (s.course !== undefined)
      ? s.course * Math.PI / 180
      : Math.atan2(-p.x, -p.y);
    const tg = {
      id: "T" + tgtCounter, type: s.type, def,
      x: p.x, y: p.y, alt: def.alt, course, v: def.v, rcs: def.rcs,
      bornT: st.t, destroyed: false,
      attack: !!def.attack, transit: !!s.transit,
      state: "INBOUND", holdLeft: def.holdTime || 0,
      wobble: Math.random() * TAU, circleAng: 0,
      _d0: dist2d(p.x, p.y, 0, 0),
      _alerted: false,
      evade: null, launched: 0, egress: false,
      isMunition: !!def.isMunition, arm: !!def.arm,
      terrainMask: !!def.terrainMask, parentId: null,
    };
    st.targets.push(tg);
    return tg;
  }
  function spawnMunition(parent, type) {
    const def = D.AIR[type];
    if (!def || parent.destroyed) return null;
    tgtCounter++;
    const course = Math.atan2(-parent.x, -parent.y);
    const mun = {
      id: "T" + tgtCounter, type, def,
      x: parent.x, y: parent.y, alt: def.alt, course,
      v: def.v, rcs: def.rcs, bornT: st.t, destroyed: false,
      attack: true, transit: false, state: "INBOUND", holdLeft: 0,
      wobble: 0, circleAng: 0,
      _d0: Math.max(1, dist2d(parent.x, parent.y, 0, 0)),
      _alerted: false,
      evade: null, launched: 0, egress: false,
      isMunition: true, arm: !!def.arm,
      terrainMask: !!def.terrainMask, parentId: parent.id,
    };
    st.pendingTargets.push(mun);
    st.stats.munitions++;
    log("★★ " + parent.def.name + " 发射 " + def.name + "！", "bad");
    PB_AUDIO.alert();
    emit("munition_launch", { tid: mun.id, mtype: type, x: parent.x, y: parent.y });
    return mun;
  }

  // ---------- 杂波生成 / 演化 ----------
  function rand2(a) { return a[0] + Math.random() * (a[1] - a[0]); }
  function clutterLevel() {
    const o = (st.opts && st.opts.clutter) || "STD";
    const v = D.CLUTTER.levels[o];
    return v === undefined ? 1 : v;
  }
  function clutterLive() { return st.targets.filter(tg => tg.def.isClutter && !tg.expired).length; }
  // 杂波：只要开机就必然存在。mimic = 伪装成飞机反射形状
  function spawnClutter() {
    const CFG = D.CLUTTER;
    const scope = ((st.opts && st.opts.scopeRange) || 100) * 1000;
    const dist = scope * rand2(CFG.rangeFrac);
    const p = brg2xy(Math.random() * 360, dist);
    const mimic = Math.random() < CFG.mimicChance;
    tgtCounter++;
    const tg = {
      id: "T" + tgtCounter, type: "CLUTTER", def: CFG.profile,
      x: p.x, y: p.y,
      alt: rand2(Math.random() < 0.72 ? CFG.altLow : CFG.altHigh),
      course: Math.random() * TAU,
      v: mimic ? 190 + Math.random() * 150 : Math.random() * 45,
      rcs: mimic ? 2 + Math.random() * 4 : 0.15 + Math.random() * 1.2,
      bornT: st.t, destroyed: false, expired: false,
      attack: false, transit: false, state: "INBOUND", holdLeft: 0,
      wobble: Math.random() * TAU, circleAng: 0,
      _d0: Math.max(1, dist), _alerted: false,
      evade: null, launched: 0, egress: false,
      isMunition: false, arm: false, terrainMask: false, parentId: null,
      isClutter: true, mimic,
      lifeUntil: st.t + (mimic ? rand2(CFG.mimicLife) : rand2(CFG.life)),
    };
    st.targets.push(tg);
    emit("clutter_new", { mimic });
    return tg;
  }
  function updateClutter(dt) {
    const CFG = D.CLUTTER;
    const lvl = clutterLevel();
    if (st.phase === "LIVE" && st.clutterOn && lvl > 0) {
      const maxLive = Math.max(1, Math.round(CFG.maxLive * lvl));
      if (st.clutterNext <= 0 || st.clutterNext < st.t - 30) st.clutterNext = st.t + 1.5;
      if (st.t >= st.clutterNext) {
        st.clutterNext = st.t + rand2(CFG.interval) / Math.max(0.5, lvl);
        if (clutterLive() < maxLive) spawnClutter();
      }
    }
    st.targets.forEach(tg => {
      if (!tg.def.isClutter || tg.destroyed) return;
      if (!tg.expired && st.t >= tg.lifeUntil) {
        tg.expired = true;                       // 回波消失 → 走 coast 流程后航迹自动掉落
        emit("clutter_fade", { tid: tg.id });
      }
      tg.wobble += dt;
      if (tg.mimic) {
        tg.course += Math.sin(tg.wobble * 0.35) * 0.055 * dt;   // 像飞机一样平飞，偶尔小幅转弯
        tg.x += Math.sin(tg.course) * tg.v * dt;
        tg.y += Math.cos(tg.course) * tg.v * dt;
      } else {
        tg.course += (Math.random() - 0.5) * 0.6 * dt;          // 散乱漂移 + 无规则抖动
        tg.x += Math.sin(tg.course) * tg.v * dt + (Math.random() - 0.5) * 260 * dt;
        tg.y += Math.cos(tg.course) * tg.v * dt + (Math.random() - 0.5) * 260 * dt;
      }
    });
    // 清理：已消失且航迹已被剔除的杂波对象
    st.targets = st.targets.filter(tg =>
      !(tg.def.isClutter && tg.expired && st.t > tg.lifeUntil + D.RADAR.coastTime + 2 && !trackById(tg.id)));
  }

  // ---------- 雷达探测 ----------
  function canDetect(tg, awacs) {
    const d = dist2d(tg.x, tg.y, 0, 0);
    if (tg.def.ballistic) {
      return tg.alt <= D.RADAR.tbmDetectAlt && d <= D.RADAR.tbmR * st.radarMul * (awacs ? 1.1 : 1);
    }
    let rmax = Math.min(D.RADAR.capR, D.RADAR.baseR * Math.pow(Math.max(tg.rcs, 0.01) / D.RADAR.refRcs, 0.25));
    rmax *= st.radarMul * (awacs ? 2.0 : 1);
    const horizon = 4.12 * (Math.sqrt(D.RADAR.hRadar) + Math.sqrt(Math.max(tg.alt, 1))) * 1000;
    // AWACS 空中平台可越过地平线，补盲低空目标
    if (awacs) return d <= Math.min(D.RADAR.capR * 1.15, rmax);
    return d <= Math.min(rmax, horizon);
  }
  function isJammed(tg) {
    return st.targets.some(j => {
      if (j.destroyed || !j.def.jammer) return false;
      return dist2d(j.x, j.y, tg.x, tg.y) < (j.def.jamRadius || 30000);
    });
  }
  function doScan() {
    const awacs = awacsActive();
    st.targets.forEach(tg => {
      if (tg.destroyed) return;
      // 杂波：回波一旦消失即不再被探测（随后航迹按 coast 流程自行掉落）
      let det = tg.def.isClutter ? !tg.expired : canDetect(tg, awacs);
      // 地形遮蔽 / 掠地突防：中远距离探测断续，近距才稳定
      if (det && tg.terrainMask && !awacs) {
        const dd = dist2d(tg.x, tg.y, 0, 0);
        const chance = dd > 15000 ? 0.50 : dd > 8000 ? 0.78 : 1;
        if (Math.random() > chance) det = false;
      }
      let tr = trackById(tg.id);
      if (det) {
        st.stats.detected++;
        if (!tr) {
          trkCounter++;
          tr = {
            tid: tg.id, trkNo: trkCounter,
            x: tg.x, y: tg.y, alt: tg.alt, vx: 0, vy: 0, v: tg.v, rcs: tg.rcs,
            course: tg.course, ch: null,
            hits: 1, confirmed: false, coastT: 0,
            iff: null, class: null, classText: "",
            hostile: false, authorized: false, authReq: false,
            engaging: false, burned: false, jammed: false, burnActive: false,
            detT: st.t, authT: null, killed: false,
            evading: false, evadeMode: null,
          };
          st.tracks.push(tr);
          const brg = Math.round((Math.atan2(tg.x, tg.y) * 180 / Math.PI + 360) % 360);
          log("新航迹 TRK-" + fmt2(tr.trkNo) + "（方位 " + brg + "°）", "warn");
          PB_AUDIO.trackNew();
          emit("track_new", { tid: tg.id });
          if (tg.def.ballistic) {
            tr.confirmed = true; tr.hits = 99;
            tr.class = "TBM"; tr.classText = "高速再入目标 —— 战术弹道导弹";
            if (!tg._alerted) {
              tg._alerted = true;
              st.tbmAlerted = true;
              st.tbmAlertRecent = 6;
              log("★ 弹道导弹预警：TRK-" + fmt2(tr.trkNo) + " 判定为 TBM，落点解算指向本阵地！", "bad");
              PB_AUDIO.tbmAlert();
              emit("tbm_alert", { tid: tg.id });
            }
          } else if (tg.def.isMunition) {
            tr.class = tg.def.code; tr.classText = classTextOf(tg);
          }
        } else {
          tr.hits++;
          if (!tr.confirmed && tr.hits >= D.RADAR.confirmHits) {
            tr.confirmed = true;
            log("TRK-" + fmt2(tr.trkNo) + " 航迹确认。", "sys");
          }
        }
        if (awacs) {
          tr.confirmed = true; tr.hits = 99;
          if (!tr.class) { tr.class = tg.def.code; tr.classText = classTextOf(tg); }
        }
        const jam = awacs ? false : isJammed(tg);
        const burnActive = jam && tr.burned;
        // 烧穿：刷新率减半（一半扫描周期不更新位置）
        const skip = burnActive && (Math.random() < 0.5);
        if (!skip) {
          const ecm = st.opts && st.opts.ecmMode;
          const jamMul = ecm === "AGILE" ? 0.55 : ecm === "BURN" ? 0.35 : 1;
          const nz = burnActive ? D.RADAR.baseNoise : (jam ? D.RADAR.jamNoise * jamMul : D.RADAR.baseNoise);
          tr.x = tg.x + (Math.random() - 0.5) * nz;
          tr.y = tg.y + (Math.random() - 0.5) * nz;
          tr.alt = Math.max(0, tg.alt + (Math.random() - 0.5) * nz * 0.2);
          tr.v = tg.v + (Math.random() - 0.5) * nz * 0.05;
          tr.vx = Math.sin(tg.course) * tr.v;
          tr.vy = Math.cos(tg.course) * tr.v;
          tr.course = tg.course;
        }
        tr.jammed = jam; tr.burnActive = burnActive;
        tr.evading = !!tg.evade; tr.evadeMode = tg.evade ? tg.evade.mode : null;
        tr.coastT = 0;
        tr.rcs = Math.max(0.05, tg.rcs * (0.8 + Math.random() * 0.4));
      } else if (tr) {
        tr.coastT += st.scanInterval;
        if (tr.coastT > D.RADAR.coastTime) {
          log("TRK-" + fmt2(tr.trkNo) + " 航迹丢失（出探测范围）。", "warn");
          removeTarget(tg);
          if (st.hookId === tg.id) st.hookId = null;
          st.tracks = st.tracks.filter(x => x.tid !== tg.id);
        }
      }
    });
    st.tbmAlerted = st.tracks.some(tr => {
      const tg = st.targets.find(t => t.id === tr.tid);
      return tg && !tg.destroyed && tg.def.ballistic;
    });
  }

  // ---------- 目标运动 ----------
  function startEvasion(tg) {
    if (!tg || tg.destroyed || tg.isMunition || tg.def.ballistic || tg.def.jammer || tg.transit) return;
    if (tg.type === "CRUISE" || tg.type === "UAV") return;
    const modes = tg.def.evade || ["beam", "run"];
    const mode = modes[Math.floor(Math.random() * modes.length)];
    tg.evade = {
      mode,
      t: 0,
      dur: 8 + Math.random() * 7,
      dir: Math.random() < 0.5 ? -1 : 1,
      climb: (Math.random() < 0.5 ? -1 : 1) * (500 + Math.random() * 1000),
    };
    tg.state = "EVADE";
    const label = mode === "beam" ? "侧向/下高 BEAM" : mode === "break" ? "急转/高低 Yo-Yo" : "掉头脱离";
    const tr = trackById(tg.id);
    log("⚠ TRK-" + (tr ? fmt2(tr.trkNo) : "?") + " 探测到导弹照射，执行" + label + "机动。", "warn");
    emit("evade", { tid: tg.id, mode });
  }
  function updateEvasion(tg, dt) {
    const ev = tg.evade;
    ev.t += dt;
    const m = st.missiles.find(x => !x.dead && x.tgtId === tg.id);
    if (!m || ev.t > ev.dur) {
      tg.evade = null;
      tg.state = tg.egress ? "EGRESS" : "INBOUND";
      tg.v = tg.def.v * (tg.egress ? 1.15 : 1);
      if (tg.egress) tg.course = Math.atan2(tg.x, tg.y);
      tg.holdLeft = tg.def.holdTime || 0;
      return;
    }
    const los = Math.atan2(m.x - tg.x, m.y - tg.y);
    let desired;
    if (ev.mode === "beam") desired = los + ev.dir * Math.PI / 2;
    else if (ev.mode === "run") desired = los + Math.PI;
    else desired = los + ev.dir * Math.PI * 0.72;
    const rate = (tg.def.maneuver || 1) * 0.95;
    tg.course += clamp(wrapPi(desired - tg.course), -rate * dt, rate * dt);
    tg.v = tg.def.v * (ev.mode === "run" ? 1.30 : 1.15);
    if (ev.mode === "beam") tg.alt = Math.max(150, tg.alt - 600 * dt);
    else if (ev.mode === "break") tg.alt = Math.max(150, tg.alt + ev.climb * dt);
    moveLinear(tg, dt);
  }
  function updateTargets(dt) {
    st.targets.forEach(tg => {
      if (tg.destroyed) return;
      if (tg.def.isClutter) return;          // 杂波由 updateClutter 演化
      const def = tg.def;
      // 敌方弹药：直接飞向阵地 / 雷达
      if (def.isMunition) {
        const dm = dist2d(tg.x, tg.y, 0, 0);
        if (dm < 60) { assetHit(tg); return; }
        moveLinear(tg, dt);
        return;
      }
      if (tg.evade) { updateEvasion(tg, dt); return; }
      if (tg.state === "EGRESS") {
        moveLinear(tg, dt);
        if (dist2d(tg.x, tg.y, 0, 0) > 118000) {
          tg.destroyed = true;
          removeTarget(tg);
          log("目标脱离防区。", "warn");
        }
        return;
      }
      if (def.ballistic) {
        const d = dist2d(tg.x, tg.y, 0, 0);
        if (d < 60) { assetHit(tg); return; }
        tg.x += Math.sin(tg.course) * tg.v * dt;
        tg.y += Math.cos(tg.course) * tg.v * dt;
        const d2 = dist2d(tg.x, tg.y, 0, 0);
        tg.alt = def.alt * clamp(d2 / tg._d0, 0, 1);
        return;
      }
      if (def.jammer) {
        const d = dist2d(tg.x, tg.y, 0, 0);
        if (d <= 56000 && tg.state === "INBOUND") {
          tg.state = "HOLD";
          tg._holdPos = { x: tg.x, y: tg.y };
          log("干扰源进入阵位（55km），强电磁干扰开始 —— 建议优先摧毁。", "bad");
          PB_AUDIO.alert();
        }
        if (tg.state === "HOLD") {
          tg.circleAng += dt * 0.06;
          tg.x = tg._holdPos.x + Math.cos(tg.circleAng) * 3500;
          tg.y = tg._holdPos.y + Math.sin(tg.circleAng) * 3500;
          return;
        }
        moveLinear(tg, dt);
        return;
      }
      if (tg.transit) {
        moveLinear(tg, dt);
        return;
      }
      // 攻击型
      const d = dist2d(tg.x, tg.y, 0, 0);
      if (tg.state === "INBOUND") {
        if (def.seaSkim) {
          tg.wobble += dt * 0.55;
          const base = Math.atan2(-tg.x, -tg.y);
          tg.course = base + Math.sin(tg.wobble) * 0.10;
        } else {
          const bc = Math.atan2(-tg.x, -tg.y);
          const mt = 0.4 * dt;
          tg.course += clamp(wrapPi(bc - tg.course), -mt, mt);
        }
        moveLinear(tg, dt);
        if (d <= (def.attackRange || 30000)) {
          tg.state = "HOLD";
          tg.holdLeft = def.holdTime || 12;
          log("★ 警告：威胁目标进入攻击阵位，即将对阵地实施打击！", "bad");
          PB_AUDIO.alert();
        }
        return;
      }
      if (tg.state === "HOLD") {
        tg.holdLeft -= dt;
        tg.x += Math.sin(tg.course) * tg.v * 0.15 * dt;
        tg.y += Math.cos(tg.course) * tg.v * 0.15 * dt;
        if (tg.holdLeft <= 0) {
          if (def.launchType && (tg.launched || 0) < (def.launchCount || 1)) {
            spawnMunition(tg, def.launchType);
            tg.launched = (tg.launched || 0) + 1;
            tg.state = "EGRESS";
            tg.egress = true;
            tg.course = Math.atan2(tg.x, tg.y);   // 脱离方向：背离阵地
            tg.v = def.v * 1.15;
          } else if (def.launchType) {
            tg.state = "EGRESS";
            tg.egress = true;
            tg.course = Math.atan2(tg.x, tg.y);
            tg.v = def.v * 1.15;
          } else {
            assetHit(tg);
          }
        }
        return;
      }
    });
    st.targets = st.targets.filter(tg => !(tg.transit && dist2d(tg.x, tg.y, 0, 0) > 118000));
    // 动态生成的弹药在遍历后加入，避免 forEach 过程中修改数组
    while (st.pendingTargets.length) st.targets.push(st.pendingTargets.shift());
  }
  function moveLinear(tg, dt) {
    tg.x += Math.sin(tg.course) * tg.v * dt;
    tg.y += Math.cos(tg.course) * tg.v * dt;
  }
  function assetHit(tg) {
    if (tg.destroyed) return;
    tg.state = "ATTACK"; tg.destroyed = true;
    removeTarget(tg);
    resetStreak("asset");
    // 反辐射导弹：打雷达而不是资产
    if (tg.def.arm) {
      st.stats.radarHits++;
      st.radarMul = Math.max(0.55, st.radarMul * 0.82);
      st.sys.radar = "DEGRADED";
      log("★★ 反辐射导弹命中雷达！AN/MPQ-65 阵面受损，探测距离下降。", "bad");
      PB_AUDIO.baseHit();
      emit("radar_hit", { tid: tg.id, x: tg.x, y: tg.y, radarMul: st.radarMul });
      return;
    }
    st.stats.assetHits++;
    // 多重资产：要地冗余，打满才失败
    if (st.assetLives > 1) {
      st.assetLives--;
      log("★★ 阵地遭 " + tg.def.name + " 打击！备用指挥所接管 —— 资产完整度 " + st.assetLives + "/" + (st.assetLives + 1) + "。", "bad");
      PB_AUDIO.baseHit();
      emit("asset_hit", { tid: tg.id });
      return;
    }
    log("★★ 阵地遭袭！资产损毁。任务失败。", "bad");
    PB_AUDIO.baseHit();
    endGame("LOSE", "阵地遭 " + tg.def.name + " 打击，防护资产损毁。");
  }

  // ---------- 导弹运动 ----------
  function updateMissiles(dt) {
    st.missiles.forEach(m => {
      if (m.dead) { m.deadT += dt; return; }
      const tg = st.targets.find(t => t.id === m.tgtId);
      m.t += dt;
      if (!tg || tg.destroyed) { killMissile(m, "目标已消灭，导弹自毁"); return; }

      // 三段能量模型：助推 → 续航 → 无动力滑翔
      const boostT = m.boostT || 3;
      if (m.t < boostT) {
        m.phase = "BOOST";
        m.v = Math.min(m.def.vmax, m.v + (m.def.vmax - m.def.vs) * dt / boostT);
      } else if (m.t < m.def.burn) {
        m.phase = "SUSTAIN";
        m.v = Math.min(m.def.vmax, m.v + 4 * dt);
      } else {
        m.phase = "COAST";
        m.v = Math.max(m.def.vs * 0.5, m.v * (1 - 0.045 * dt));
        if (m.t > m.def.burn + 50) { killMissile(m, "动力耗尽自毁"); return; }
      }

      // ---- 真比例导引（N=4，滑翔段导引权限下降）----
      if (!m.lost) {
        const relx = tg.x - m.x, rely = tg.y - m.y;
        const r2 = relx * relx + rely * rely;
        const relvx = Math.sin(tg.course) * tg.v - Math.sin(m.hdg) * m.v;
        const relvy = Math.cos(tg.course) * tg.v - Math.cos(m.hdg) * m.v;
        const Vc = -(relx * relvx + rely * relvy) / Math.max(Math.sqrt(r2), 1);
        const losRate = (rely * relvx - relx * relvy) / Math.max(r2, 1);
        const N = m.phase === "COAST" ? 3.2 : 4;
        const VcEff = Math.max(Vc, 300);
        const hdgRate = N * losRate * VcEff / Math.max(m.v, 200);
        const energy = clamp(m.v / m.def.vmax, 0.25, 1);
        const turnAuth = m.phase === "COAST" ? (0.35 + 0.45 * energy) : 1;
        const maxTurn = (m.def.amax * turnAuth / Math.max(m.v, 100)) * dt;
        m.hdg += clamp(hdgRate * dt, -maxTurn, maxTurn);
      }
      m.x += Math.sin(m.hdg) * m.v * dt;
      m.y += Math.cos(m.hdg) * m.v * dt;
      const dAlt = tg.alt - m.alt;
      const climb = clamp(dAlt * 20, -Math.max(m.v * 0.9, 300), Math.max(m.v * 0.9, 300));
      m.alt = Math.max(2, m.alt + climb * dt);

      const d = dist2d(m.x, m.y, tg.x, tg.y);
      if (m.type === "PAC3" && !m.lost && !m.activeLock && d < m.def.activeR) {
        m.activeLock = true;
        log(m.id + " 主动导引头捕获目标（Ka 波段）。", "good");
      }
      // 目标机动 + 导弹滑翔段能量不足 → 导引头可能丢失
      if (!m.lost && tg.evade && m.phase === "COAST" && m.v < 800) {
        const chance = (m.type === "PAC3" ? 0.22 : 0.12) * (tg.evade.mode === "beam" ? 1.6 : 1) * dt;
        if (Math.random() < chance) {
          m.lost = true;
          m.activeLock = false;
          log(m.id + " 导引头丢失目标 —— 目标机动 / 导弹能量不足。", "warn");
        }
      }
      const d3 = Math.sqrt(d * d + (tg.alt - m.alt) * (tg.alt - m.alt));
      if (d3 < m.missMin) m.missMin = d3;
      // 杂波：导引头无法形成稳定跟踪 —— 出架后必然判定为无效目标（弹药浪费）
      if (!m.judged && tg.def.isClutter && m.t > 1.6) { judge(m, tg, false); return; }
      if (!m.judged) {
        const evadePenalty = m.lost ? 0.05 : (tg.evade ? (m.phase === "COAST" ? 0.45 : 0.80) : 0.90);
        if (!m.lost && d3 < m.def.killR) { judge(m, tg, true); return; }
        // 线段穿越判定：本步从上一位置飞来，检查是否跨过目标点（高接近率防跳步）
        if (m._px !== undefined && m._talt !== undefined) {
          const abx = m.x - m._px, aby = m.y - m._py;
          const ab2 = abx * abx + aby * aby;
          if (ab2 > 1) {
            const tproj = clamp(((tg.x - m._px) * abx + (tg.y - m._py) * aby) / ab2, 0, 1);
            const cx = m._px + abx * tproj, cy = m._py + aby * tproj;
            const tAlt = m._talt + (tg.alt - m._talt) * tproj;
            const mAlt = m._palt + (m.alt - m._palt) * tproj;
            const lateral = Math.sqrt((tg.x - cx) * (tg.x - cx) + (tg.y - cy) * (tg.y - cy) +
              (tAlt - mAlt) * (tAlt - mAlt));
            if (!m.lost && lateral < m.def.killR) { judge(m, tg, true); return; }
            if (tproj >= 1 && lateral < m.def.pkill2) { judge(m, tg, Math.random() < evadePenalty); return; }
          }
        }
        // 已飞过最近点 15m 以上 → 出判定结果
        if (m._prevD !== undefined && d3 > m.missMin + 15 && m.t > 2) {
          if (m.missMin < m.def.pkill2) { judge(m, tg, Math.random() < evadePenalty); return; }
          killMissile(m, "脱靶，导弹自毁"); return;
        }
        m._prevD = d3;
      }
      m._px = m.x; m._py = m.y; m._palt = m.alt; m._talt = tg.alt;
    });
    st.missiles = st.missiles.filter(m => !m.dead || m.deadT < 0.5);
  }
  function addStreakForKill() {
    const sup = st.support;
    if (!sup) return;
    sup.streak++;
    st.stats.streak = sup.streak;
    st.stats.bestStreak = Math.max(st.stats.bestStreak, sup.streak);
    const rewards = [
      ["f16", D.SUPPORT.f16At, "F-16 CAP 双机支援"],
      ["iron", D.SUPPORT.ironAt, "铁穹备弹补充 " + "+" + D.IRON.perReward],
      ["awacs", D.SUPPORT.awacsAt, "E-3 AWACS C2 支援"],
    ];
    rewards.forEach(([type, at, label]) => {
      if (sup.streak === at && !sup.earned[type]) {
        sup.earned[type] = true;
        log("★ 连杀奖励解锁：" + label + "（武器面板呼叫）", "good");
        emit("streak_ready", { reward: type, streak: sup.streak });
      }
    });
    emit("streak", { streak: sup.streak });
  }
  function killTarget(tg, source, m) {
    if (!tg || tg.destroyed) return;
    const tr = trackById(tg.id);
    if (tg.def.iff) {
      removeTarget(tg);
      tg.destroyed = true;
      st.stats.friendlyFire++;
      resetStreak("friendly");
      log("★★★ 误击事件！目标为友方/民航 —— 任务失败！", "bad");
      PB_AUDIO.fail();
      endGame("LOSE", "误击友方目标，交战纪律崩坏。");
      return;
    }
    removeTarget(tg);
    tg.destroyed = true; tg.state = "DESTROYED";
    const isMun = !!tg.def.isMunition;
    if (isMun) st.stats.munitionsKilled++;
    else st.stats.killed++;
    const label = source === "f16" ? "F-16 远程拦截" : source === "iron" ? "铁穹近程拦截" : "拦截成功";
    const distTxt = m && isFinite(m.missMin) ? Math.round(m.missMin) + "m" : "近距";
    log("★★ " + (isMun ? "弹药拦截" : label) + "！" + tg.def.name + " 在 " + distTxt + " 处被摧毁。", "good");
    PB_AUDIO.intercept();
    emit("kill", { tid: tg.id, x: tg.x, y: tg.y, big: !!tg.def.ballistic, source: source || "player" });
    st.missiles.forEach(o => {
      if (o !== m && !o.dead && o.tgtId === tg.id) killMissile(o, "目标已消灭，导弹自毁");
    });
    if (source !== "f16" && source !== "iron" && !isMun) addStreakForKill();
    if (source !== "f16" && source !== "iron" && !isMun) emit("bda", { tid: tg.id, result: "KILL" });
    if (source === "iron") emit("iron_kill", { tid: tg.id, x: tg.x, y: tg.y });
  }
  function judge(m, tg, hit) {
    m.judged = true;
    // 杂波：导引头无法形成稳定跟踪 —— 回波消失，导弹必然脱靶（浪费弹药）
    if (tg.def.isClutter) {
      tg.expired = true;
      log(m.id + " 目标回波消失 —— 判定为杂波，导弹脱靶自毁。", "bad");
      emit("clutter_shot", { tid: tg.id, x: tg.x, y: tg.y });
      killMissile(m, "目标为杂波回波，无法杀伤");
      return;
    }
    if (hit) {
      killTarget(tg, m.source || "player", m);
    } else {
      killMissile(m, "近炸未达成杀伤");
    }
  }
  function killMissile(m, why) {
    if (m.dead) return;
    m.dead = true; m.deadT = 0;
    if (m.source === "f16") {
      log(m.id + " AIM-120 未命中。", "warn");
      return;
    }
    log(m.id + " " + why + "。", "warn");
    PB_AUDIO.missileGone();
    const tg = st.targets.find(t => t.id === m.tgtId);
    if (tg && !tg.destroyed) {
      gDelay(() => {
        const t2 = trackById(m.tgtId);
        const g2 = st.targets.find(x => x.id === m.tgtId);
        if (g2 && !g2.destroyed) {
          if (t2) t2.engaging = false;
          log("BDA：TRK-" + (t2 ? fmt2(t2.trkNo) : "?") + " 目标仍存在 —— 建议再交战。", "warn");
          PB_AUDIO.alert();
          emit("bda", { tid: m.tgtId, result: "MISS" });
        }
      }, D.ENGAGE.bdaDelay * 1000);
    } else {
      const tr = trackById(m.tgtId);
      if (tr) tr.engaging = false;
    }
  }

  // ---------- 连杀支援 ----------
  function pickF16Target() {
    const targeted = new Set(st.missiles.filter(m => !m.dead && m.source === "f16").map(m => m.tgtId));
    const cands = st.targets.filter(tg => !tg.destroyed && !tg.def.iff && !tg.def.isMunition &&
      !tg.def.ballistic && (tg.def.attack || tg.def.jammer) &&
      dist2d(tg.x, tg.y, 0, 0) < 110000 && !targeted.has(tg.id));
    cands.sort((a, b) => {
      const rank = tg => tg.type === "STRIKE" ? 0 : tg.type === "FIGHTER" ? 1 : tg.type === "BOMBER" ? 2 : tg.def.jammer ? 3 : 5;
      return rank(a) - rank(b) || dist2d(a.x, a.y, 0, 0) - dist2d(b.x, b.y, 0, 0);
    });
    return cands[0] || null;
  }
  function launchSupportMissile(plane, tg) {
    const md = D.MISSILES.AIM120;
    misCounter++;
    st.missiles.push({
      id: "M" + fmt2(misCounter), type: "AIM120", def: md,
      lsId: null, source: "f16",
      x: plane.x, y: plane.y, alt: plane.alt,
      hdg: Math.atan2(tg.x - plane.x, tg.y - plane.y),
      v: md.vs, tgtId: tg.id, ch: null,
      state: "BOOST", t: 0, missMin: 1e9, judged: false,
      activeLock: false, dead: false, deadT: 0, boostT: 2.2,
      phase: "BOOST",
    });
    log("F-16 CAP：AIM-120 发射，目标 " + tg.def.name + "。", "good");
    PB_AUDIO.launch();
    emit("support_shot", { tid: tg.id, x: plane.x, y: plane.y });
    if (!tg.evade) startEvasion(tg);
  }
  function activateSupport(type) {
    const sup = st.support;
    if (!st || st.phase !== "LIVE") return false;
    if (!sup || !sup.earned[type]) {
      log("支援未就绪 —— 需要连续击杀解锁。", "warn");
      PB_AUDIO.deny();
      return false;
    }
    if (type === "f16") {
      if (sup.f16.until > st.t) return false;
      sup.earned.f16 = false;
      sup.f16.until = st.t + D.SUPPORT.f16Duration;
      sup.f16.next = st.t + 1.5;
      sup.f16.shots = D.SUPPORT.f16Shots;
      sup.f16.planes = [
        { ang: 0, x: 0, y: 50000, alt: 8000 },
        { ang: Math.PI, x: 0, y: -50000, alt: 8000 },
      ];
      log("★ F-16 CAP 双机进场，AIM-120 远程空战支援 " + D.SUPPORT.f16Duration + "s。", "good");
    } else if (type === "iron") {
      // 铁穹常驻在线：连杀奖励用于补充备弹
      const ir = st.iron;
      if (ir.rounds >= ir.max) {
        log("铁穹备弹已满（" + ir.max + " 发），奖励保留。", "warn");
        PB_AUDIO.deny();
        return false;
      }
      sup.earned.iron = false;
      const add = Math.min(D.IRON.perReward, ir.max - ir.rounds);
      ir.rounds += add;
      ir.dryNoted = false;
      log("★ 铁穹备弹补充 +" + add + "（当前 " + ir.rounds + "/" + ir.max + " 发）。", "good");
      emit("iron_reload", { rounds: ir.rounds });
    } else if (type === "awacs") {
      if (sup.awacs.until > st.t) return false;
      sup.earned.awacs = false;
      sup.awacs.until = st.t + D.SUPPORT.awacsDuration;
      log("★ E-3 AWACS C2 LINK 建立：全空域航迹确认/分类，低空补盲 " + D.SUPPORT.awacsDuration + "s。", "good");
    } else return false;
    st.stats.supportUsed++;
    PB_AUDIO.authOK();
    emit("support_active", { supportType: type });
    return true;
  }
  function updateSupport(dt) {
    const sup = st.support;
    if (!sup) return;

    // F-16 CAP
    const f = sup.f16;
    if (f.until > st.t) {
      f.planes.forEach(p => {
        p.ang += 0.055 * dt;
        p.x = Math.sin(p.ang) * 50000;
        p.y = Math.cos(p.ang) * 50000;
      });
      if (st.t >= f.next && f.shots > 0) {
        const tg = pickF16Target();
        if (tg) {
          const p = f.planes[Math.floor(Math.random() * f.planes.length)];
          launchSupportMissile(p, tg);
          f.shots--;
          f.next = st.t + D.SUPPORT.f16Interval;
        } else f.next = st.t + 1;
      }
    } else if (f.until > 0) {
      f.until = 0; f.planes = [];
      log("F-16 CAP 脱离阵位。", "sys");
    }

    // AWACS
    if (sup.awacs.until > 0 && sup.awacs.until <= st.t) {
      sup.awacs.until = 0;
      log("E-3 AWACS C2 LINK 结束。", "sys");
    }
  }

  // ---------- 铁穹近程防空（常驻，自动拦截逼近阵地的目标）----------
  function ironRadarToggle(on) {
    const ir = st.iron;
    if (!ir) return false;
    ir.radarOn = (on === undefined) ? !ir.radarOn : !!on;
    log("铁穹雷达 " + (ir.radarOn ? "开机（EL/M-2084 近程搜索）" : "关机") + "。", "sys");
    PB_AUDIO.click();
    return ir.radarOn;
  }
  function updateIron(dt) {
    const ir = st.iron;
    if (!ir) return;
    // 拦截事件淡出
    ir.shots = ir.shots.filter(s => st.t - s.t < 1.6);
    if (st.phase !== "LIVE") return;
    if (st.t < ir.next) return;
    if (ir.rounds <= 0) {
      if (!ir.dryNoted) { ir.dryNoted = true; log("铁穹备弹耗尽 —— 等待连杀补充。", "warn"); }
      ir.next = st.t + 3;
      return;
    }
    const cands = st.targets.filter(tg => !tg.destroyed && !tg.def.isClutter && !tg.def.iff &&
      (tg.def.attack || tg.def.jammer) && dist2d(tg.x, tg.y, 0, 0) <= D.IRON.range);
    cands.sort((a, b) => (b.def.isMunition ? 1 : 0) - (a.def.isMunition ? 1 : 0) ||
      dist2d(a.x, a.y, 0, 0) - dist2d(b.x, b.y, 0, 0));
    const tg = cands[0];
    if (!tg) { ir.next = st.t + 0.5; return; }
    ir.rounds--;
    ir.next = st.t + D.IRON.interval;
    const pk = clamp(0.95 - tg.v / 1800 * 0.75, 0.12, 0.95);
    const hit = Math.random() < pk;
    ir.shots.push({ t: st.t, x: tg.x, y: tg.y, v: tg.v, hit, pk });
    if (hit) {
      ir.kills++;
      st.stats.ironKills++;
      killTarget(tg, "iron", null);
      log("★ 铁穹：拦截 " + tg.def.name + "（PK " + Math.round(pk * 100) + "% · 剩 " + ir.rounds + " 发）。", "good");
    } else {
      log("铁穹拦截失败：目标速度 " + Math.round(tg.v) + " m/s，超出拦截包线（剩 " + ir.rounds + " 发）。", "warn");
      emit("iron_miss", { tid: tg.id, x: tg.x, y: tg.y });
    }
  }

  // 波次导演：当前波威胁清空后，下一波最多等 waveGap 秒
  function updateWaveDirector() {
    st.waves.forEach(w => {
      if (!w.fired || w.cleared) return;
      const alive = w.tids.some(id => {
        const tg = st.targets.find(t => t.id === id);
        return tg && !tg.destroyed && !tg.egress && (tg.def.attack || tg.def.jammer);
      });
      if (!alive) { w.cleared = true; w.clearedAt = st.t; }
    });
    for (let i = 0; i < st.waves.length - 1; i++) {
      const w = st.waves[i], n = st.waves[i + 1];
      if (w.fired && w.cleared && !n.fired && n.t > st.t + st.waveGap) {
        n.t = st.t + st.waveGap;
        log("威胁窗口清空，下一波提前至 T+" + fmtTime(n.t) + "。", "sys");
      }
    }
  }
  function fmtTime(t) { return fmt2(Math.floor(t / 60)) + ":" + fmt2(Math.floor(t % 60)); }

  // ---------- 胜负 ----------
  function checkEnd(dt) {
    if (st.phase !== "LIVE") return;
    const tutDone = !st.tutorial || st.tutorial.finished;
    const threatLeft = st.targets.some(tg => !tg.destroyed && !tg.egress && (tg.def.attack || tg.def.jammer));
    const missilesFlying = st.missiles.some(m => !m.dead);
    const engaging = st.tracks.some(tr => tr.engaging);
    const wavesDone = st.waves.every(w => w.fired);
    if (wavesDone && tutDone && !threatLeft && !missilesFlying && !engaging && st.t > st.minLiveT) {
      if (st.endTimer < 0) st.endTimer = 3.5;
    } else if (st.endTimer >= 0 && (threatLeft || missilesFlying || !tutDone)) {
      st.endTimer = -1;
    }
    if (st.endTimer > 0) {
      st.endTimer -= dt;
      if (st.endTimer <= 0) endGame("WIN", "防区威胁解除。");
    }
    if (st.t > st.lv.duration + 120) {
      endGame(threatLeft ? "LOSE" : "WIN", threatLeft ? "时限到达，威胁仍存在。" : "时限到达，防区安全。");
    }
  }
  function endGame(outcome, reason) {
    if (st.phase === "OVER") return;
    st.phase = "OVER"; st.outcome = outcome; st.overReason = reason;
    // 反应时间：优先取授权时刻，未走授权流程（WEAPONS FREE）则取首次交战时刻
    let sum = 0, n = 0;
    Object.keys(st.stats.detT).forEach(k => {
      const d0 = st.stats.detT[k];
      const a0 = st.stats.authT[k] !== undefined ? st.stats.authT[k]
        : (st.stats.engT[k] !== undefined ? st.stats.engT[k] : undefined);
      if (d0 !== undefined && a0 !== undefined) { sum += (a0 - d0); n++; }
    });
    st.stats.avgReact = n ? sum / n : -1;
    log(outcome === "WIN" ? "任务完成。" : "任务失败。", outcome === "WIN" ? "good" : "bad");
    emit("game_over", { outcome, reason });
  }

  // ---------- 评分 ----------
  function computeScore() {
    const s = st.stats;
    const rate = s.threatTotal ? s.killed / s.threatTotal : 1;
    let score = s.killed * 120, pass = false, notes = [];
    if (st.lv.id === "T0") {
      pass = st.outcome === "WIN" && !!(st.tutorial && st.tutorial.finished);
      score = (pass ? 700 : 200) + 100;
      notes.push(pass ? "训练科目全部完成 +800" : "训练未完成");
    } else {
      const assetAlive = st.stats.assetHits === 0;
      if (assetAlive) { score += 500; notes.push("资产完好 +500"); }
      else { score += 150; notes.push("资产受损（被打 " + st.stats.assetHits + " 次）+150"); }
      if (s.friendlyFire > 0) notes.push("误击 " + s.friendlyFire + " 架");
      if (s.munitionsKilled > 0) {
        score += s.munitionsKilled * 30;
        notes.push("拦截敌方弹药 " + s.munitionsKilled + " 枚 +" + (s.munitionsKilled * 30));
      }
      if (s.radarHits > 0) notes.push("雷达阵面遭反辐射打击 " + s.radarHits + " 次");
      if (s.bestStreak >= 2) notes.push("最高连杀 " + s.bestStreak + " · 支援使用 " + s.supportUsed + " 次");
      if (s.ironKills > 0) notes.push("铁穹近程拦截 " + s.ironKills + " 个目标");
      if (s.clutterSuppressed > 0) notes.push("杂波抑制 " + s.clutterSuppressed + " 次");
      if (s.killed > 0) {
        const per = s.shots / s.killed;
        if (per <= 1.15) { score += 150; notes.push("弹药效率优秀（" + per.toFixed(2) + " 发/目标）+150"); }
        else if (per <= 1.6) { score += 80; notes.push("弹药效率良好（" + per.toFixed(2) + " 发/目标）+80"); }
        else notes.push("弹药消耗过大（" + per.toFixed(2) + " 发/目标）");
      }
      if (s.avgReact >= 0) {
        if (s.avgReact <= 25) { score += 150; notes.push("反应迅速（" + s.avgReact.toFixed(0) + "s）+150"); }
        else if (s.avgReact <= 45) { score += 80; notes.push("反应合格（" + s.avgReact.toFixed(0) + "s）+80"); }
        else notes.push("反应迟缓（" + s.avgReact.toFixed(0) + "s）");
      }
      if (rate >= 0.999) { score += 300; notes.push("拦截率 100% +300"); }
      else if (rate >= 0.6) { score += 100; notes.push("拦截率 " + Math.round(rate * 100) + "% +100"); }
      else notes.push("拦截率 " + Math.round(rate * 100) + "%");
      const need = st.lv.id === "M5" ? 0.6 : 0.5;
      pass = st.outcome === "WIN" && s.friendlyFire === 0 && rate >= need;
      if (st.lv.id === "T2") pass = st.outcome === "WIN" && assetAlive && s.friendlyFire === 0 && s.killed >= 1;
    }
    let grade = score >= 900 ? "S" : score >= 700 ? "A" : score >= 450 ? "B" : score >= 250 ? "C" : "F";
    if (!pass) grade = "F";
    return {
      win: st.outcome === "WIN",
      levelId: st.lv.id,
      score, grade, pass, rate, notes,
      killed: s.killed, threatTotal: s.threatTotal,
      friendlyFire: s.friendlyFire,
      assetAlive: st.outcome === "WIN",
      ammoUsed: s.shots,
      avgReact: s.avgReact,
      timeUsed: st.t,
      munitionsKilled: s.munitionsKilled,
      radarHits: s.radarHits,
      bestStreak: s.bestStreak,
      supportUsed: s.supportUsed,
    };
  }

  // ---------- 教程 ----------
  function tutorialCheck(ev) {
    const T = st.tutorial;
    if (!T || T.finished) return;
    const steps = st.lv.tutorial;
    if (T.step >= steps.length) { T.finished = true; return; }
    if (ev === steps[T.step].ev) {
      T.step++;
      if (T.step >= steps.length) {
        T.finished = true;
        log("训练科目完成。", "good");
        emit("tutorial_done");
      } else {
        emit("tutorial_next", { step: T.step });
      }
    }
  }
  function tutorialText() {
    const T = st.tutorial;
    if (!T || T.finished) return null;
    const steps = st.lv.tutorial;
    if (T.step >= steps.length) return null;
    return steps[T.step].text;
  }

  // ---------- 主更新 ----------
  function update(dt) {
    if (!st) return;
    // PREP 阶段：仅推进 BIT 自检进度
    if (st.phase === "PREP") {
      if (st.sys.bit === "RUNNING") {
        st.sys.bitProg += dt;
        if (st.sys.bitProg >= 5) {
          st.sys.bit = "PASSED";
          log("BIT 自检通过 —— 全部分系统正常。", "good");
          PB_AUDIO.bitPass();
          emit("bit_done");
        }
      }
      return;
    }
    if (st.phase !== "LIVE") return;
    st.t += dt;
    processDelays();
    spawnWave();
    updateTargets(dt);
    updateClutter(dt);
    updateMissiles(dt);
    updateSupport(dt);
    updateIron(dt);
    updateWaveDirector();
    st.scanT += dt;
    if (st.scanT >= st.scanInterval) { st.scanT -= st.scanInterval; doScan(); }
    checkEnd(dt);
    st.tracks.forEach(tr => {
      st.stats.detT[tr.tid] = tr.detT;
      if (tr.authT !== null) st.stats.authT[tr.tid] = tr.authT;
    });
  }

  return {
    newGame, update, S, recordTimes: function(){},
    doBit, toggleLS, startMission, selectAmmo,
    hookTrack, classifyTrack, iffQuery, markHostile, requestAuth, burnThrough, markClutter,
    lockTrack, toggleLock, clearLocks, isLocked, lockedTracks, lockedCount, MAX_LOCKS,
    ironRadarToggle, clutterLive,
    selectLS, engage, hooked, endGame, activateSupport,
    computeScore, tutorialCheck, tutorialText,
    emit, log, fmtClock: (t) => fmt2(Math.floor(t / 60)) + ":" + fmt2(Math.floor(t % 60)),
    _test: { clamp, wrapPi, brg2xy, dist2d, canDetect: () => canDetect, isJammed: () => isJammed, spawnTarget, spawnMunition, spawnClutter },
  };
})();
