# PHANTOM BATTERY · MIM-104 PATRIOT SAM SIMULATOR

A browser-based Patriot air-defense simulator — you sit in the ECS as the Tactical Control Officer and work the whole kill chain by hand. Pure Canvas 2D + Web Audio, **zero dependencies, no build step**.

**English** · [中文](#中文)

---

## English

### Overview

PHANTOM BATTERY puts you in front of an AN/MPQ-65 search radar and an AN/MSQ-104 engagement control station. Nothing is automatic: you detect and classify tracks, interrogate IFF, declare hostile, clear the engagement, pick a launcher and a missile type, and watch a proportional-navigation missile fly out to the target.

Everything runs client-side. Open `index.html` and you are in the seat.

### Highlights

- **Search radar PPI** — 360° bezel with 5°/30° ticks, white crosshair, battery ring, range rings, scan afterglow, track history, jam strobes and NATO-style symbols.
- **Multi-target lock** — lock up to four tracks at once (one per fire-control channel). Lock lines radiate from the battery; each track gets an `LK1…LK4` box.
- **Clutter that fights back** — surface/weather returns appear as soon as the radar is on, and roughly 45% of them mimic a real aircraft (identical track and velocity vector, longer lifetime). Suppress them with `B`; the system refuses to suppress a genuine target.
- **Iron Dome layer** — online from the start with 2 Tamir interceptors, engaging anything inside 12 km. Press `J` for a dedicated amber scope in the lower-left corner; a 4-kill streak refills the magazine.
- **TWS (track-while-scan)** — a square plan view with a cyan vertical sweep bar; whatever the bar touches lights up, and clicking a contact locks and designates it.
- **Four fire-control views** — B-SCOPE (range/azimuth), RHI (range/height with PAC-2/PAC-3 envelopes), A-SCOPE (Doppler/amplitude with CFAR threshold), ARRAY (AESA face and beam map).
- **Enemy AI** — missile-warning evasion (BEAM, Yo-Yo, break), anti-radiation shots that degrade your radar, low-level strike aircraft popping LGBs.
- **Three-stage missile energy model** — boost, sustain, unpowered glide; in the glide phase the missile loses energy and can lose the seeker against a manoeuvring target.
- **Kill-streak support** — F-16 CAP (AIM-120), Iron Dome resupply, AWACS C2 (full-area track confirmation and low-altitude fill-in).
- **Four themes** — GREEN PHOSPHOR, AMBER CRT, ICE BLUE, TACTICAL C2 / DIGITAL. All settings persist to `localStorage`.

### Run it

Open `index.html` directly, or serve the folder:

```bash
python -m http.server 8000
# then visit http://127.0.0.1:8000/
```

A playable build is attached to the [v2.3.1 release](https://github.com/bolen0808/PHANTOM-BATTERY/releases/tag/v2.3.1).

### Controls

| Key | Action |
| --- | --- |
| `Space` | Pause / resume |
| `1 / 2 / 4` | Simulation speed |
| `Tab` | Cycle to next track |
| `H` | Hook current track |
| `K` | Lock / unlock current track (up to 4) |
| `Shift+K` | Release all locks |
| `B` | Clutter suppression (judge the current track as clutter) |
| `J` | Toggle the Iron Dome scope |
| `C` | Classify platform |
| `I` | IFF interrogation |
| `M` | Mark hostile |
| `A` | Request engagement authority |
| `L` | Select next launcher |
| `F` | ENGAGE — fire |
| `V` | Cycle fire-control view |
| `?` | Help |

Mouse: click a PPI track to lock/unlock it, click empty space to clear all locks, click a launcher card to select the fire unit.

### Missions

- `T0`–`T2` — training: cold start (BIT, launchers), single intercept, identification discipline.
- `M1`–`M6` — operations: low-level cruise-missile raid, TBM engagement, mixed strike package, jamming environment, saturation attack (final exam), pre-dawn multi-wave attack.
- `S1` — hidden: fight with a degraded radar and an offline launcher.

### Tests

Offline simulation, no browser needed:

```bash
node test/all-levels.js
```

A fixed random seed makes the run reproducible: 10/10 missions pass, tutorials for T0/T1/T2 complete. Failure exits with code 1.

### Project layout

```
index.html
css/style.css
js/defs.js        target / missile / radar / FCR / support constants
js/levels.js      10 mission scripts and tutorials
js/options.js     persisted settings
js/audio.js       Web Audio synthesized sound
js/engine.js      motion / detection / tracks / guidance / evasion / ammo / support / scoring
js/views.js       PPI + B-SCOPE / TWS / RHI / A-SCOPE / ARRAY
js/panels.js      DOM panels, track table, weapons, support bar, settings
js/main.js        scene management, main loop, hotkeys
test/             offline regression
```

### Data note

All weapon performance and procedures are derived from public sources and rebalanced for gameplay. This is an entertainment and educational project; it contains no classified information.

---

## 中文

### 概述

爱国者防空系统模拟 · 第一期 ECS 操作员训练与作战模拟。你坐在 AN/MSQ-104 交战控制站里，从搜索雷达上捕获航迹开始，靠手工完成分类、敌我识别、标注敌对、请示授权、选架、选弹、发射，然后看着比例导引导弹飞出去。纯前端 Canvas 2D + Web Audio，无外部依赖，无需构建。

### 运行

直接用浏览器打开 `index.html`，或在目录内起任意静态服务器：

```bash
python -m http.server 8000
# 打开 http://127.0.0.1:8000/
```

可直接游玩的版本见 [v2.3.1 发布页](https://github.com/bolen0808/PHANTOM-BATTERY/releases/tag/v2.3.1)。

### UI 2.3 · TACTICAL C2

- **四种主题**：GREEN PHOSPHOR、AMBER CRT、ICE BLUE、**TACTICAL C2 / DIGITAL**。
  - TACTICAL C2 使用黑底、白/灰线条、无光晕的扁平 C2 风格；雷达网格/量程线为细绿色，关键框与读数使用绿/黄/红强调，目标标注保留彩色（敌机红、友军蓝、未知黄、巡航橙、TBM 红）。
- **战术控制台**：顶部任务/时间/ROE 条，中部航迹表 + Hooked 目标数据 + 武器控制，底部系统灯、事件日志、威胁板；左下角为铁穹近程雷达界面（可开关）。
- **交战规则 WEAPONS FREE（2.3）**：锁定目标即可直接发射 —— 不再要求完成平台分类、IFF 询问或营部授权。误击友方/民航仍按任务失败处理，顶部 ROE 条会给出 `⚠ FRIENDLY TRACK` 警告。
- **搜索雷达 PPI**（2.2 改版）：青色刻度表盘（每 5° 细刻度、每 30° 长刻度 + 方位数字，正北为 0/N，四方位标 N/E/S/W）、贯穿表盘的白十字线、本阵地黄内圈、量程环、扫描余晖、航迹历史、干扰频闪、TBM 预警、低空断续航迹、NATO 风格符号。
- **多目标锁定**：搜索雷达可**同时锁定多个目标**（上限 = 火控通道数 4）。
  - 锁定后从阵位中心向目标辐射一条红色锁定线，目标端带红色锁定框与 `LK1…LK4` 编号。
  - 点击 PPI 航迹 = 锁定/解除锁定；点击空白处或 `Shift+K` = 解除全部锁定；`K` = 锁定/解锁当前航迹。
  - 交战中的目标自动纳入锁定集；航迹丢失/目标消亡时自动释放。
  - 锁定状态同步显示在航迹表（红色 `L` 标）、Hooked 面板（LOCKED 旗标）与 PPI/面板的 `LOCK n/4` 读数。
- **杂波（2.3）**：只要雷达开机就必然出现地物/海面/气象杂波，多数会在数秒~十余秒内自行消失；其中约 45% **伪装成飞机反射**（航迹、速度矢量与真目标完全一致，存活更久）。
  - 判别手段：回波断续闪烁（散乱型）/ 时稳时断（伪装型）、位置抖动、不响应 IFF、无稳定尾迹；Hooked 面板提供「回波」质量读数；`分类` 会给出「疑似杂波」结论。
  - 「杂波抑制」（按钮 / `B` 键）可清除判定为杂波的接触点；对真目标使用会被拒绝。对杂波发射导弹必然脱靶自毁（浪费弹药），不产生任何战果。
  - 强度可在设置中调整（低 / 标准 / 强），默认标准（同时 5 个杂波接触）。
- **铁穹近程防空（2.3 重制）**：开局即在线，默认 2 发 Tamir 备弹，自动拦截 12km 内逼近阵地的目标（速度越快 PK 越低），备弹耗尽需要补给。
  - 连杀 4 个目标解锁「铁穹补给」，可在武器面板 CALL 补充 `+2` 发（上限 8 发）。
  - **铁穹雷达界面**（`J` 键 / 武器面板 SUPPORT 条 `IRON DOME` 按钮 / 设置项）显示在左下角：与你主雷达同样的刻度盘/十字线设计，配色为琥珀金色以示区分，显示 12km 内全部接触点、Tamir 出架与命中闪光、备弹与战果读数。
- **TWS 边扫边跟火控视图（2.3）**：火控雷达新增 `TWS` 标签页（`V` 键循环切换）。显示为**正方形平面视图**：一条与方框等高的**青蓝色竖线**（`--cyn-blu`）在框内自左边界到右边界往复扫描（约 3.2s 一个来回，线端小三角指示方向，**无拖尾/余晖**），扫到哪就点亮哪里的接触点（青蓝光晕）。框内显示 60km 内全部接触点、速度矢量与航迹历史点，量程圆作为距离参考；右侧跟踪列表按距离排序。**点击方框内任意目标即可锁定/跟踪**（红色锁定线与 `LK` 编号，与搜索雷达一致）。
- **相控阵火控雷达**：四种可切换视图
  - `B-SCOPE`：方位/距离火控屏，含照射线、目标波门、导弹 uplink、PIP。
  - `RHI`：距离/高度剖面，含 PAC-2/PAC-3 拦截包线。
  - `A-SCOPE`：距离/幅度示波器，含蒙皮回波、导弹信标、噪声底与 CFAR 门限。
  - `ARRAY`：AESA 阵面 + 方位/俯仰波束图、波束矢量、T/R 状态。
- **交战通道**：CH1–CH4 通道分配，显示 TRACK/MIDCOURSE/TERMINAL。
- **专业设置**（自动保存到 localStorage）：主题、km/NM、搜索量程、网格/扫描/尾迹/噪声、默认火控视图、默认弹种、PAC-3 齐射间隔、最小发射距离、ECCM 模式、音量/底噪/告警音、默认仿真速度、失焦暂停、撤离/ENGAGE 二次确认。

### 节奏

- 首波目标出现时间大幅压缩：T0/T1/T2 首航迹约 T+27–32s，M 级别约 T+2–26s（4× 下约 1–8 秒）。
- **波次导演**：当前波威胁清空后，下一波最多等待 `waveGap`（默认 10s）即提前进入，不再长时间空等。
- 关卡生成距离整体前移，低空目标保留“近距才稳定发现”的特性。

### 敌机 AI 与导弹

- **导弹告警规避**：被导弹锁定的战机/战斗轰炸机会随机执行：
  - 侧向/下高 BEAM（三九线规避）
  - 急转/高低 Yo-Yo
  - 掉头脱离
  - 规避会降低导弹命中概率；轰炸机机动性较差。
- **导弹能量模型**：助推段 → 续航段 → 无动力滑翔段。滑翔段速度、可用过载下降；目标机动 + 导弹能量不足时可能丢失导引头或脱靶。
- **敌方攻击方式**：
  - 战机 / 轰炸机进入攻击阵位后发射 **A2G 对地导弹** 后脱离。
  - 强击机（STA）超低空突防，投放 **LGB 制导炸弹**；雷达对其探测断续，近距才稳定。
  - 反辐射型弹药可命中雷达，造成 `radarMul` 下降与 `DEGRADED` 状态。
  - 敌方弹药作为独立目标被探测、跟踪、拦截；铁穹可自动拦截。

### 连杀支援（武器面板 SUPPORT 条）

| 连杀 | 支援 | 效果 |
| --- | --- | --- |
| 2 | **F-16 CAP** | 双机进场 30s，自动发射 AIM-120 远程空战支援 |
| 4 | **IRON DOME** | 12km 近程自动拦截 30s；目标越快拦截率越低，并非 100% |
| 6 | **AWACS C2** | 30s 全空域航迹确认/分类、低空补盲、免疫干扰 |

支援由玩家在武器面板手动呼叫；支援击杀不计入连杀，避免自循环。

### 关卡

- `T0`–`T2` 训练营：冷启动（BIT、发射架）、单机拦截、识别纪律。
- `M1`–`M6` 作战：低空巡航弹突防、TBM 交战、混合空袭、电磁迷雾、饱和攻击（期末考核）、黎明前夜。
- `S1` 隐藏关：带伤作战（雷达降级 + 发射架离线）。

### 快捷键

| 键 | 功能 |
| --- | --- |
| `Space` | 暂停/继续 |
| `1 / 2 / 4` | 仿真速度 |
| `Tab` | 切换下一个航迹 |
| `H` | Hook 当前航迹 |
| `K` | 锁定 / 解锁当前航迹（可同时锁定 4 个） |
| `Shift+K` | 解除全部锁定 |
| `B` | 杂波抑制（判定当前航迹为杂波并清除） |
| `J` | 铁穹雷达界面开 / 关 |
| `C` | 平台分类 |
| `I` | IFF 询问 |
| `M` | 标注敌对 |
| `A` | 请示交战授权 |
| `L` | 选择下一台发射架 |
| `F` | ENGAGE 发射 |
| `V` | 切换火控视图 |
| `?` | 快捷键帮助 |

### 测试

需要 Node.js（`test/` 目录为离线仿真，不依赖浏览器）：

```bash
node test/all-levels.js
```

固定随机种子后为 10/10 关通过；T0/T1/T2 教程完成。测试失败会以退出码 1 结束。

### 目录

```
index.html
css/style.css
js/defs.js       目标/导弹/雷达/火控/支援常量
js/levels.js     10 关想定与教程脚本
js/options.js    设置持久化
js/audio.js      Web Audio 合成音效
js/engine.js     运动/探测/航迹/导引/规避/弹药/支援/评分
js/views.js      PPI + B-SCOPE/TWS/RHI/A-SCOPE/ARRAY
js/panels.js     DOM 面板/航迹表/武器/支援条/设置
js/main.js       场景/主循环/快捷键
test/            离线回归
```

### 数据说明

所有武器性能与作战流程均取自公开资料并做游戏化平衡，仅供娱乐与科普，不含任何涉密信息。
