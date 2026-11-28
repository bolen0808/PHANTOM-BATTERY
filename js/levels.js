/* levels.js — 第一期 10 关数据（训练营 T0-T2 / 作战 M1-M6 / 隐藏关 S1） */
window.PB_LEVELS = (function () {
  "use strict";

  const L = [];

  // ============ T0 冷启动（训练） ============
  L.push({
    id: "T0", tag: "T0", name: "冷启动", type: "训练", hidden: false,
    story: "你接手了某前沿防空连的 AN/MSQ-104 交战控制站。雷达刚刚加电，全连处于战备转换状态。\n在真正的威胁到来之前，先让整套系统运转起来。",
    goals: ["完成雷达系统自检（BIT）", "检查四台发射架状态与弹药", "发射架全部转入 OPERATE", "完成一条航迹的 Hook 与 IFF 识别"],
    threat: "无威胁。一架友军战机将按计划穿越防区，用于训练识别流程。",
    situ: "阵地四台发射架位于四角，全部配置 PAC-2 GEM-T（每台 4 枚）。",
    launchers: [
      { id: "LS1", dx: -400, dy: -400, pac2: 4, pac3: 0 },
      { id: "LS2", dx: 400, dy: -400, pac2: 4, pac3: 0 },
      { id: "LS3", dx: -400, dy: 400, pac2: 4, pac3: 0 },
      { id: "LS4", dx: 400, dy: 400, pac2: 4, pac3: 0 },
    ],
    duration: 600,
    waves: [
      { t: 4, spawns: [{ type: "FRIENDLY", bearing: 25, dist: 62, course: 205, transit: true }] },
    ],
    tutorial: [
      { ev: "bit_done", text: "欢迎来到 PHANTOM BATTERY。你将扮演爱国者连的战术控制军官（TCO）兼操作员（TCA）。\n第一步：点击战备面板的 <hl>[雷达系统自检 BIT]</hl>，等待各分系统通过。" },
      { ev: "ls_click", text: "BIT 通过。现在把任意一台发射架从 STANDBY <hl>转入 OPERATE</hl>，检查弹药接口。" },
      { ev: "all_operate", text: "继续把其余发射架全部转入 <hl>OPERATE</hl>。四台全部在线后才能开始任务。" },
      { ev: "mission_start", text: "发射架就绪。点击 <hl>[开始任务]</hl> 进入实时作战。" },
      { ev: "track_new", text: "搜索雷达扫描中，等待航迹出现……" },
      { ev: "hook", text: "航迹已捕获。点击左侧 PPI 上的航迹符号进行 <hl>Hook</hl>。" },
      { ev: "iff_friend", text: "已 Hook。点击 <hl>[IFF 询问]</hl> 识别敌我。\n友军应答正常后训练完成。" },
    ],
  });

  // ============ T1 单机拦截（训练） ============
  L.push({
    id: "T1", tag: "T1", name: "单机拦截", type: "训练", hidden: false,
    story: "警戒升级：一架敌方战斗机组队进入防区东侧空域，航向直指本阵地。\n营指挥官（ICC/TD）已下令：拦截并摧毁。\n这是你第一次按下 ENGAGE。",
    goals: ["探测、分类并识别来袭战机", "获得营部交战授权", "在目标进入攻击阵位前将其击落", "保存弹药：目标使用不超过 2 枚 PAC-2"],
    threat: "敌方战机：RCS 5㎡，速度约 280m/s，高度 4000m。进入 40km 攻击阵位后将发射对地弹药。",
    situ: "四台发射架各配 2 枚 PAC-2 GEM-T，全弹 8 枚。",
    launchers: [
      { id: "LS1", dx: -400, dy: -400, pac2: 2, pac3: 0 },
      { id: "LS2", dx: 400, dy: -400, pac2: 2, pac3: 0 },
      { id: "LS3", dx: -400, dy: 400, pac2: 2, pac3: 0 },
      { id: "LS4", dx: 400, dy: 400, pac2: 2, pac3: 0 },
    ],
    duration: 300,
    waves: [
      { t: 3, spawns: [{ type: "FIGHTER", bearing: 90, dist: 62, course: 270 }] },
    ],
    tutorial: [
      { ev: "track_new", text: "雷达扫描中，等待航迹出现……" },
      { ev: "hook", text: "不明航迹出现。点击 PPI 上的航迹符号 <hl>Hook</hl>，查看速度、高度与航向。" },
      { ev: "classify", text: "已 Hook。点击 <hl>[平台分类]</hl> 让系统给出机型判断。" },
      { ev: "iff_none", text: "分类完成。点击 <hl>[IFF 询问]</hl> 确认敌我属性。" },
      { ev: "hostile_mark", text: "无 IFF 应答。结合向阵地机动的航向，点击 <hl>[标注敌对]</hl>。" },
      { ev: "auth_granted", text: "已标注敌对。点击 <hl>[请示交战授权]</hl>，营部将回复 ROE 授权。" },
      { ev: "ls_selected", text: "授权到手（CLEARED TO ENGAGE）。在武器面板点击一台发射架 <hl>选定火力单元</hl>。" },
      { ev: "engage", text: "火力单元已选定。按下 <hl>[ENGAGE]</hl> 发射。" },
      { ev: "bda", text: "导弹出架，火控雷达转入上行导引。等待 BDA 结果……" },
    ],
  });

  // ============ T2 敌我识别（训练） ============
  L.push({
    id: "T2", tag: "T2", name: "识别纪律", type: "训练", hidden: false,
    story: "防区内今日有三个空情：一架民航班机按航路穿越，一架友军战机在安全走廊内巡逻，\n以及——一架关闭应答机的敌机混在期间。\n识别纪律是防空部队的生命线。开火前，确认再确认。",
    goals: ["正确识别全部三条航迹", "仅击落敌对目标", "严禁误击民航与友军（直接失败）"],
    threat: "一架敌机将关闭 IFF 应答机进入攻击阵位；民航与友军均正常应答。",
    situ: "安全走廊：西南-东北向。民航航路：东南-西北向。",
    launchers: [
      { id: "LS1", dx: -400, dy: -400, pac2: 2, pac3: 0 },
      { id: "LS2", dx: 400, dy: -400, pac2: 2, pac3: 0 },
      { id: "LS3", dx: -400, dy: 400, pac2: 2, pac3: 0 },
      { id: "LS4", dx: 400, dy: 400, pac2: 2, pac3: 0 },
    ],
    duration: 420,
    waves: [
      { t: 3, spawns: [{ type: "CIVIL", bearing: 150, dist: 78, course: 335, transit: true }] },
      { t: 15, spawns: [{ type: "FRIENDLY", bearing: 215, dist: 60, course: 35, transit: true }] },
      { t: 28, spawns: [{ type: "FIGHTER", bearing: 60, dist: 62, course: 240 }] },
    ],
    tutorial: [
      { ev: "track_new", text: "雷达扫描中，等待第一条航迹……" },
      { ev: "iff_friend", text: "对航迹执行 <hl>Hook → IFF 询问</hl>。IFF 有应答 = 友方/民航，<hl>严禁</hl> 标注敌对。" },
      { ev: "iff_none", text: "继续识别下一条航迹。出现无应答目标时，执行完整交战流程将其击落。" },
    ],
  });

  // ============ T3 低空突袭（作战） ============
  L.push({
    id: "M1", tag: "M1", name: "低空突袭", type: "作战", hidden: false,
    story: "敌方巡航导弹贴地突防，利用雷达视距盲区压缩你的预警时间。\n低空小目标是你最难缠的对手：被发现时，它已经不远了。",
    goals: ["拦截全部来袭巡航导弹", "阵地资产不容有失"],
    threat: "巡航导弹：RCS 0.1㎡，掠海/掠地高度 <100m，速度约 250m/s。\n雷达视距将探测距离压缩至约 17km——你的反应时间不足 70 秒。",
    situ: "四台发射架各配 2 枚 PAC-2。",
    launchers: [
      { id: "LS1", dx: -400, dy: -400, pac2: 2, pac3: 0 },
      { id: "LS2", dx: 400, dy: -400, pac2: 2, pac3: 0 },
      { id: "LS3", dx: -400, dy: 400, pac2: 2, pac3: 0 },
      { id: "LS4", dx: 400, dy: 400, pac2: 2, pac3: 0 },
    ],
    duration: 420,
    waves: [
      { t: 0, spawns: [{ type: "CRUISE", bearing: 135, dist: 24, course: 315 }] },
      { t: 15, spawns: [{ type: "CRUISE", bearing: 45, dist: 28, course: 225 }] },
    ],
    tutorial: [],
  });

  // ============ T4 落日弧线（作战） ============
  L.push({
    id: "M2", tag: "M2", name: "落日弧线", type: "作战", hidden: false,
    story: "战术弹道导弹再入段来袭。落点解算：本阵地。\nPAC-3 采用直接碰撞杀伤（Hit-to-Kill），系统将自动执行 4.2 秒间隔双发齐射。\n这是防空作战中速度最快的一种对决。",
    goals: ["在 TBM 落地前完成拦截", "掌握 PAC-3 双发 ripple 交战模式"],
    threat: "TBM：再入速度约 1400m/s，RCS 0.5㎡。雷达 TBM 搜索模式将在约 67km 处捕获，\n预警时间不足 50 秒。PAC-3 专用，PAC-2 无法有效拦截弹道目标。",
    situ: "LS1-LS3 各配 2 枚 PAC-3 CRI，LS4 配 2 枚 PAC-2（勿用）。",
    launchers: [
      { id: "LS1", dx: -400, dy: -400, pac2: 0, pac3: 2 },
      { id: "LS2", dx: 400, dy: -400, pac2: 0, pac3: 2 },
      { id: "LS3", dx: -400, dy: 400, pac2: 0, pac3: 2 },
      { id: "LS4", dx: 400, dy: 400, pac2: 2, pac3: 0 },
    ],
    duration: 300,
    waves: [
      { t: 0, spawns: [{ type: "TBM", bearing: 100, dist: 95 }] },
    ],
    tutorial: [],
  });

  // ============ T5 混合空袭（作战） ============
  L.push({
    id: "M3", tag: "M3", name: "混合空袭", type: "作战", hidden: false,
    story: "敌军多机种联合突击：战机、轰炸机、巡航导弹与战术弹道导弹将先后进入防区。\n弹药有限，优先级是你唯一的武器。防空作战的铁律：先打落点最近的。",
    goals: ["按威胁优先级合理分配火力", "拦截尽可能多的来袭目标", "阵地资产不容有失"],
    threat: "优先级：TBM ＞ 巡航导弹 ＞ 攻击机/轰炸机。注意 PAC-2 与 PAC-3 的目标适配差异。",
    situ: "LS1/LS2 配 PAC-2 共 8 枚，LS3/LS4 配 PAC-3 共 8 枚。",
    launchers: [
      { id: "LS1", dx: -400, dy: -400, pac2: 4, pac3: 0 },
      { id: "LS2", dx: 400, dy: -400, pac2: 4, pac3: 0 },
      { id: "LS3", dx: -400, dy: 400, pac2: 0, pac3: 4 },
      { id: "LS4", dx: 400, dy: 400, pac2: 0, pac3: 4 },
    ],
    duration: 700,
    waves: [
      { t: 0, spawns: [{ type: "FIGHTER", bearing: 80, dist: 62, course: 260 }] },
      { t: 10, spawns: [{ type: "FIGHTER", bearing: 130, dist: 64, course: 250 }] },
      { t: 38, spawns: [{ type: "CRUISE", bearing: 160, dist: 24, course: 340 }] },
      { t: 50, spawns: [{ type: "BOMBER", bearing: 30, dist: 68, course: 210 }] },
      { t: 90, spawns: [{ type: "TBM", bearing: 280, dist: 95 }] },
    ],
    tutorial: [],
  });

  // ============ T6 电磁迷雾（作战） ============
  L.push({
    id: "M4", tag: "M4", name: "电磁迷雾", type: "作战", hidden: false,
    story: "一架电子战飞机随队压制，强电磁干扰将污染防区内的所有航迹。\n雷达画面不再可信——除非你手动启用烧穿模式。\n干扰机本身是个高价值目标：拔掉它，迷雾就散了。",
    goals: ["在干扰环境下维持跟踪", "优先击落电子战飞机", "拦截来袭战机", "阵地资产不容有失"],
    threat: "电子战飞机将在 55km 距离悬停施放干扰，30km 半径内航迹位置噪声急剧增大。\n对 Hook 目标启用 [烧穿] 可恢复精确跟踪，但刷新率减半。",
    situ: "四台发射架各配 2 枚 PAC-2。",
    launchers: [
      { id: "LS1", dx: -400, dy: -400, pac2: 2, pac3: 0 },
      { id: "LS2", dx: 400, dy: -400, pac2: 2, pac3: 0 },
      { id: "LS3", dx: -400, dy: 400, pac2: 2, pac3: 0 },
      { id: "LS4", dx: 400, dy: 400, pac2: 2, pac3: 0 },
    ],
    duration: 700,
    waves: [
      { t: 0, spawns: [{ type: "JAMMER", bearing: 90, dist: 60, course: 270 }] },
      { t: 10, spawns: [{ type: "FIGHTER", bearing: 70, dist: 64, course: 250 }] },
      { t: 55, spawns: [{ type: "FIGHTER", bearing: 110, dist: 66, course: 250 }] },
    ],
    tutorial: [],
  });

  // ============ T7 饱和攻击（期末考核） ============
  L.push({
    id: "M5", tag: "M5", name: "饱和攻击", type: "考核", hidden: false,
    assetLives: 2,
    story: "期末考核想定：敌方倾尽全力发动多方向、多弹种饱和攻击。\n营部通信拥塞，授权延迟将拉长到 4 秒——每一秒都要花在刀刃上。\n打完所有的弹，守住你的阵地。祝你好运，操作员。",
    goals: ["拦截率不低于 60%", "阵地资产不容有失", "零误击"],
    threat: "四个波次：战机×2、巡航导弹×2、无人机、轰炸机、TBM×2。\n推荐顺序：TBM → 巡航导弹 → 轰炸机/战机 → 无人机。",
    situ: "LS1/LS2 共 12 枚 PAC-2，LS3/LS4 共 8 枚 PAC-3。",
    authDelay: 4,
    launchers: [
      { id: "LS1", dx: -400, dy: -400, pac2: 6, pac3: 0 },
      { id: "LS2", dx: 400, dy: -400, pac2: 6, pac3: 0 },
      { id: "LS3", dx: -400, dy: 400, pac2: 0, pac3: 4 },
      { id: "LS4", dx: 400, dy: 400, pac2: 0, pac3: 4 },
    ],
    duration: 1000,
    waves: [
      { t: 0, spawns: [{ type: "FIGHTER", bearing: 60, dist: 62, course: 240 }] },
      { t: 8, spawns: [{ type: "FIGHTER", bearing: 120, dist: 64, course: 240 }] },
      { t: 22, spawns: [{ type: "CRUISE", bearing: 90, dist: 24, course: 270 }] },
      { t: 30, spawns: [{ type: "UAV", bearing: 30, dist: 28, course: 210 }] },
      { t: 55, spawns: [{ type: "TBM", bearing: 200, dist: 95 }] },
      { t: 90, spawns: [{ type: "BOMBER", bearing: 240, dist: 68, course: 60 }] },
      { t: 130, spawns: [{ type: "CRUISE", bearing: 310, dist: 26, course: 130 }] },
      { t: 180, spawns: [{ type: "TBM", bearing: 340, dist: 95 }] },
    ],
    tutorial: [],
  });

  // ============ M6 黎明前夜（作战） ============
  L.push({
    id: "M6", tag: "M6", name: "黎明前夜", type: "作战", hidden: false,
    story: "凌晨 04:47，多波次攻击接踵而至。\n一架强击机正贴着地形超低空突防，雷达回波时断时续。\n弹药基数已经见底——每一次 ENGAGE 都必须物有所值。",
    goals: ["保护阵地资产", "拦截率不低于 50%", "注意低空突防与敌方弹药"],
    threat: "先期 2 枚巡航导弹分两翼进入；随后战机、低空强击机与 TBM 压上。\n强击机会投掷制导炸弹，低空目标雷达探测断续。",
    situ: "LS1/LS2 各 3 枚 PAC-2，LS3/LS4 各 1 枚 PAC-3。无补充。",
    launchers: [
      { id: "LS1", dx: -400, dy: -400, pac2: 3, pac3: 0 },
      { id: "LS2", dx: 400, dy: -400, pac2: 3, pac3: 0 },
      { id: "LS3", dx: -400, dy: 400, pac2: 0, pac3: 1 },
      { id: "LS4", dx: 400, dy: 400, pac2: 0, pac3: 1 },
    ],
    duration: 560,
    waves: [
      { t: 0, spawns: [{ type: "CRUISE", bearing: 40, dist: 24, course: 220 }] },
      { t: 4, spawns: [{ type: "CRUISE", bearing: 320, dist: 28, course: 140 }] },
      { t: 55, spawns: [{ type: "FIGHTER", bearing: 70, dist: 62, course: 250 }] },
      { t: 65, spawns: [{ type: "STRIKE", bearing: 105, dist: 52, course: 285 }] },
      { t: 95, spawns: [{ type: "TBM", bearing: 290, dist: 95 }] },
    ],
    tutorial: [],
  });

  // ============ S1 系统故障（隐藏关） ============
  L.push({
    id: "S1", tag: "S1", name: "带伤作战", type: "隐藏", hidden: true,
    story: "BIT 自检报告：LS3 发射架链路故障离线，雷达主振级性能降级。\n没有时间维修——敌机与战术弹道导弹正在路上。\n真实战场没有完美开局。用剩下的装备，守住阵地。",
    goals: ["在系统降级条件下完成拦截", "阵地资产不容有失"],
    threat: "雷达探测半径下降约 15%，扫描周期延长至 2.4s。LS3 不可用。",
    situ: "LS1/LS2 各 2 枚 PAC-2，LS4 2 枚 PAC-3，LS3 离线。",
    launchers: [
      { id: "LS1", dx: -400, dy: -400, pac2: 2, pac3: 0 },
      { id: "LS2", dx: 400, dy: -400, pac2: 2, pac3: 0 },
      { id: "LS3", dx: -400, dy: 400, pac2: 0, pac3: 0, offline: true },
      { id: "LS4", dx: 400, dy: 400, pac2: 0, pac3: 2 },
    ],
    radarMul: 0.85,
    scanInterval: 2.4,
    duration: 550,
    waves: [
      { t: 3, spawns: [{ type: "FIGHTER", bearing: 75, dist: 50, course: 255 }] },
      { t: 70, spawns: [{ type: "TBM", bearing: 110, dist: 95 }] },
    ],
    tutorial: [],
  });

  // 按 id 索引
  const byId = {};
  L.forEach(lv => { byId[lv.id] = lv; });
  return { list: L, byId: byId };
})();
