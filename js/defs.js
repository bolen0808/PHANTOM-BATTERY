/* defs.js — 目标类型 / 导弹参数 / 雷达参数（数值取公开资料估计值，游戏平衡化调整） */
window.PB_DEFS = (function () {
  "use strict";

  // ---------- 目标类型 ----------
  // v: 巡航速度 m/s；alt: 巡航高度 m；rcs: 雷达截面积 m^2
  // iff: 有敌我识别应答；attackRange: 进入该距离即构成攻击态势(对资产)
  const AIR = {
    FIGHTER:  { code: "FGT",  name: "战机",       v: 280, alt: 4000,  rcs: 5.0,  iff: false, attack: true,  attackRange: 40000, holdTime: 14,
                launchType: "A2G", launchCount: 1, evade: ["beam", "break", "run"], maneuver: 1.00 },
    BOMBER:   { code: "BMB",  name: "轰炸机",     v: 210, alt: 6000,  rcs: 18,   iff: false, attack: true,  attackRange: 46000, holdTime: 16,
                launchType: "A2G", launchCount: 1, evade: ["run", "beam"], maneuver: 0.55 },
    FRIENDLY: { code: "FRD",  name: "友军战机",   v: 260, alt: 3500,  rcs: 5.0,  iff: true,  attack: false },
    CIVIL:    { code: "CIV",  name: "民航机",     v: 235, alt: 9000,  rcs: 15,   iff: true,  attack: false },
    CRUISE:   { code: "CM",   name: "巡航导弹",   v: 250, alt: 80,    rcs: 0.1,  iff: false, attack: true,  attackRange: 6000, seaSkim: true, terrainMask: true },
    TBM:      { code: "TBM",  name: "弹道导弹",   v: 1400, alt: 45000, rcs: 0.5,  iff: false, attack: true,  ballistic: true },
    JAMMER:   { code: "EWO",  name: "电子战飞机", v: 220, alt: 7000,  rcs: 8.0,  iff: false, attack: false, jammer: true, jamRadius: 30000 },
    UAV:      { code: "UAV",  name: "无人机",     v: 55,  alt: 1800,  rcs: 0.3,  iff: false, attack: true,  attackRange: 25000, holdTime: 32 },
    STRIKE:   { code: "STA",  name: "强击机",     v: 230, alt: 120,   rcs: 2.0,  iff: false, attack: true,  attackRange: 18000, holdTime: 8,
                terrainMask: true, launchType: "LGB", launchCount: 1, evade: ["beam", "break"], maneuver: 0.80 },

    // 动态生成的敌方弹药（不在关卡 waves 中，不计入 threatTotal）
    ARM:      { code: "ARM",  name: "反辐射导弹", v: 850, alt: 120,   rcs: 0.15, iff: false, attack: true, isMunition: true, arm: true, terrainMask: true },
    A2G:      { code: "AGM",  name: "对地导弹",   v: 500, alt: 80,    rcs: 0.20, iff: false, attack: true, isMunition: true, terrainMask: true },
    LGB:      { code: "LGB",  name: "制导炸弹",   v: 300, alt: 60,    rcs: 0.10, iff: false, attack: true, isMunition: true, terrainMask: true },
  };

  // ---------- 拦截弹 ----------
  // vs 出架速度 vmax 最大速度 amax 最大侧向加速度 burn 动力飞行时间(后惯性+自毁计时)
  // killR 确定杀伤距离 pkill2 二次杀伤距离(概率50%)
  // activeR 主动导引头捕获距离(仅PAC-3) tvma: TVM体制(需地面照射)
  const MISSILES = {
    PAC2: { code: "PAC-2",  name: "PAC-2 GEM-T", vs: 90,  vmax: 1650, amax: 28 * 9.8, burn: 22, killR: 40, pkill2: 70, tvma: true,  canTBM: false, ripple: 1, color: "#58a6ff" },
    PAC3: { code: "PAC-3",  name: "PAC-3 CRI",   vs: 120, vmax: 1700, amax: 55 * 9.8, burn: 18, killR: 3,  pkill2: 40,  tvma: false, canTBM: true,  activeR: 12000, ripple: 2, color: "#43e8d8" },
    AIM120:{ code: "AIM-120", name: "AIM-120C",  vs: 300, vmax: 1700, amax: 50 * 9.8, burn: 30, killR: 10, pkill2: 45, tvma: false, canTBM: false, activeR: 22000, ripple: 1, color: "#5ef2e2", support: true },
  };

  // ---------- 雷达 ----------
  // 基准探测距离 55km@RCS5，rmax = 55 * (rcs/5)^0.25，上限 100km
  // 低空目标受雷达视距限制: Rh = 4.12*(sqrt(h_radar)+sqrt(h_tgt)) km, h_radar=15m
  // TBM 使用专用搜索模式固定 70km 捕获
  const RADAR = {
    baseR: 55000, refRcs: 5.0, capR: 100000,
    hRadar: 15, scanInterval: 1.6,   // 扫描周期 s（游戏性抽象）
    tbmR: 85000, tbmDetectAlt: 32000, // TBM 再入此高度即按 TBM 模式搜索
    confirmHits: 2,                  // tentative→confirmed 所需连续探测次数
    coastTime: 6,                    // 丢失后航迹保持 s
    jamNoise: 2200,                  // 干扰下位置噪声 m
    baseNoise: 35,                   // 常规噪声 m
  };

  // ---------- 交战规则 ----------
  const ENGAGE = {
    authDelay: 2.0,     // 请示营部 → 授权回复延迟 s
    bdaDelay: 2.2,      // 拦截判定 → BDA 结果 s
    rippleGap: 4.2,     // PAC-3 双发间隔 s（还原真实）
    minLaunchRange: 3000,
    channels: 4,        // 火控通道数
  };

  // ---------- 火控雷达 ----------
  const FCR = {
    beamWidthAz: 2.2,   // 波束方位宽度 °
    beamWidthEl: 2.0,   // 波束俯仰宽度 °
    channels: 4,
    prf: "MED",
    dwell: 0.8,         // s
    maxEl: 70,
  };

  // ---------- 连杀支援 ----------
  const SUPPORT = {
    f16At: 2, ironAt: 4, awacsAt: 6,
    f16Duration: 30, awacsDuration: 30,
    f16Interval: 5.5, f16Shots: 6,
    awacsRange: 90000,
  };

  // ---------- 杂波（地物 / 海面 / 气象回波）----------
  // 只要雷达开机就必然存在：随机出现、多数短时间内自行消失，其中一部分会伪装成飞机反射
  const CLUTTER = {
    profile: { code: "CUT", name: "杂波回波", attack: false, iff: false, isClutter: true, alt: 3000, v: 240, rcs: 3.0 },
    maxLive: 5,                  // 同时存在的杂波上限（标准强度）
    interval: [3.0, 7.5],        // 生成间隔 s
    life: [3.5, 11],             // 生存时间 s —— 大部分很快就消失
    mimicChance: 0.45,           // 伪装成飞机反射形状的比例
    mimicLife: [12, 26],         // 伪装者存活更久、航迹更"像飞机"
    altLow: [150, 1600],         // 低空 / 地海杂波
    altHigh: [2500, 9000],       // 高空异常传播回波
    rangeFrac: [0.2, 0.98],      // 出现距离（占搜索量程比例）
    levels: { LOW: 0.45, STD: 1, HIGH: 1.8 },
  };

  // ---------- 铁穹近程防空 ----------
  // 开局即在线，随连杀得分补充备弹；可单独开启其雷达界面
  const IRON = {
    startRounds: 2, maxRounds: 8, perReward: 2,
    range: 12000,                // 拦截半径 m
    interval: 1.2,               // 连续拦截间隔 s
    radarRange: 12000,           // 铁穹雷达量程 m
    selfRadius: 900,             // 阵地环半径 m
  };

  // ---------- 显示 ----------
  const VIEW = {
    searchRange: 100000,   // 搜索雷达量程 m
    fireRange: 28000,      // 火控雷达量程 m
  };

  return { AIR, MISSILES, RADAR, ENGAGE, VIEW, FCR, SUPPORT, CLUTTER, IRON };
})();
