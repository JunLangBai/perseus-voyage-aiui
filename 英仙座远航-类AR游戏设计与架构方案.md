# 《英仙座远航》类 AR 空间交互与多模态架构方案

版本：v2.1 现行实现版  
更新日期：2026-11-30  
目标平台：Rokid AIUI 单绿色智能眼镜（`480 × 352` 透明光波导，兼容 `360 × 480` 调试视口）  
文档状态：**已全部落地实现并通过本地验证**（`npm run check` 1 Page / 25 JS 模块，`npm test` 73/73 全绿）

---

## 1. 设计演进与核心定位

### 1.1 从 2D 列表到类 AR 立体全息舰桥的三次迭代

1. **v1.x（2026-11-20 ~ 11-28）**：完成了单绿策略核心闭环、4 页文字列表星图与镜腿防连点体系；并在真机摸底中排除了“高频 3D 全景背景重绘 + 持续 `@keyframes` 循环动画 + 点头确认 + 原始 `GlobalHook` 单击”等卡顿与误触源。
2. **v2.0 初始方案（2026-11-29 上午定调）**：提出“三区环视舰桥 + 10 星扇形天球扫星 + 锁头阅读态 + 分层 TTS 与语音指令”。
3. **v2.1 现行实现（2026-11-29 晚 ~ 11-30 落地）**：在实测“持续歪头操作”和“小窗窄 FOV 找星”痛点后进一步收敛升级为：
   - **立体星轨全息舰桥（`bridge-hub`）+ 固定前向展开面板**：用 2D Canvas 透视投影把左舷、中枢、右舷与顶舱入口整体展现在眼前立体空间内；注视停留 `800ms` 后对应全息台平滑展开并锁定在正前方操作，彻底消除“歪着脖子操作按钮”的疲劳。
   - **双星区 2.5D 透视全息星台（`5 + 5`）**：取代 4 页文字列表和易迷向的广角扫星，将 10 颗星按近域/深空两大 30° 俯倾透视星区排布，视觉纵深清晰、单帧 5 星零重叠且瞄准效率更高。
   - **严格双模独立操控（视线控制 vs 镜腿操控）**：杜绝“视线瞄准与镜腿滑选互相抢焦”，两种模式边界清晰、随时可在主菜单一键切换，传感器失效时自动安全降级为镜腿模式。

### 1.2 遵循 Rokid AI 眼镜能力边界的工程红线

| 维度 | 硬件与 AIUI 运行时约束 | 现行架构落地方案 |
| --- | --- | --- |
| **显示光学** | 单绿透明光波导，`480 × 352 px`，`#000000` 即透明底，无色相区分，强光易泛白 | 低视觉质量线框 HUD + 等距线框 PNG 图标 + 静态 PNG 星盘底图；状态全部使用“文字 + 符号 + 线型”三重编码 |
| **姿态追踪** | 仅支持 3DoF，不同宿主/真机暴露传感器 API 存在差异 | 30Hz 三级自动降级链：`AbsoluteOrientationSensor` → `page.enableWorldAwareness().orientationSensor` → `Gyroscope`（每级 `900ms` 无读数自动切下一级，全失效安全降级为镜腿模式） |
| **渲染性能** | 无硬件 CSS 3D/`perspective`；高频整页 `setData`、`infinite` CSS 动画与 `box-shadow` 易掉帧 | WXSS 零 `infinite` 动画、零 CSS 3D、零 `box-shadow`；3 个按需 Canvas 严格互斥使用并采用脏标/脏矩形局部绘制与预计算颜色表，避免每帧 `setData` |
| **音频与语音** | AIUI 无 `speechSynthesis.cancel()`；`task.finished` 仅表示合成完成而非播放结束 | P0/P2 短播报走 `speak(utterance, 'enqueue')` 顺序完整播完；P1 邮件走 `synthesize()` + `SpeechAudioPlayer`，通过 `ended` + `250ms` 轮询延迟销毁并支持切页秒停 |
| **物理输入** | `GlobalHook` 为未区分原始触控，与 `Enter` 连发会造成双击/穿透 | 彻底屏蔽 `GlobalHook`、点头确认与 PC 键盘代码；镜腿模式独立走 `SwipeUp/Down`、`Enter/Tap`（360ms 双击判别窗）与 `DoubleTap/Backspace` |

---

## 2. 四层交互视图架构

现行页面状态统一由 `ui/view-model.js` 的 `screenLayer(screen)` 划分为 4 层：

```text
               ┌──────────────────────────────────────────────────────────┐
               │   Layer 0 · 立体星轨全息舰桥（bridge-hub / console）     │
               │   2D Canvas 透视投影 · V型双轴星轨舱 · 5 个空间交互槽位   │
               │     上舷左: [M 系统菜单]        上舷右: [V 语音 / 航行]  │
               │                 中枢: [02 八角星盘全息仪]                │
               │     下舷左: [01 左舷总览]       下舷右: [03 右舷舰队]    │
               │   · 转头环视 (±25°×±16°) · 停留 800ms 沿纵深展开(260ms)  │
               └──────────────┬───────────────┬──────────────┬────────────┘
                              │ 展开 01       │ 展开 02       │ 展开 03
                              ▼               ▼               ▼
               ┌──────────────────────────────────────────────────────────┐
               │   Layer 1 · 固定前向舰桥面板（bridge-left/center/right） │
               │   · 展开后锁头正前静止，无需歪头；底部常驻 [返回控制台]  │
               │   · 离开再回舰桥时自动恢复展开前的立体舰桥世界朝向锚点   │
               └──────────────┬───────────────┬──────────────┬────────────┘
                              │ 邮件          │ 展开星域      │ 贸易
                              ▼               ▼               ▼
               ┌────────────────────────┐   ┌────────────────────────────┐
               │ Layer 2 · 双星区 2.5D  │   │ Layer 3 · 锁头阅读与过场态 │
               │ 全息星域 (starfield)   │   │ (panel)                    │
               │ · 近域(5星) / 深空(5星)│◄─►│ 开局/行星详情/殖民/远征/   │
               │ · 30°透视 + 远中近景深 │   │ 邮件/贸易/跃迁/过场/结算/  │
               │ · 280ms 横向平滑切区   │   │ 主菜单                     │
               └────────────────────────┘   └────────────────────────────┘
```

### 2.1 立体星轨全息舰桥（`bridge-console.js`）

开局建立第一座殖民地或从主菜单“继续远征”后，默认进入 `bridge-hub`：
- **5 个 3D 空间交互槽位（`CONSOLE_SLOTS`）**：
  - `bridge-hub-center`（`02 中枢星盘`，`octagon`，`z = -3.62`）：悬浮八角星盘，内置实时投影的 3D 线框恒星仪与十星轨道节点，下方承接倾斜星轨投影盘；
  - `bridge-hub-left`（`01 左舷总览`，`wing-left`，`z = -3.14`，内倾 `+28°`、仰倾 `+16°`）：展示实时自动收获状态、维持简报与待办邮件数；
  - `bridge-hub-right`（`03 右舷舰队`，`wing-right`，`z = -3.14`，内倾 `-28°`、仰倾 `+16°`）：展示可用/总舰船、战损与科研降本；
  - `bridge-hub-menu`（`M 系统菜单`，`canopy-left`，`z = -3.32`，俯倾 `-14°`）；
  - `bridge-hub-secondary`（`V 语音指令` / 远征在途时切换为 `航行详情`，`canopy-right`，`z = -3.32`，俯倾 `-14°`）。
- **性能优化技术**：
  - 预计算 `0..100` 透明度的单绿与遮挡玻璃合并颜色表（`GREEN_RGBA`、`CARD_FILL_*`），零每帧字符串分配；
  - 静态状态零空闲 `ctx.flush()`，仅在相机移动、停留蓄力、展开/收起动画或数据脏标（`markDirty()`）时重绘；
  - 在 `bridge-hub` 期间，`GazeAimController` 的 30Hz 定时器自动降频为 `240ms` 传感器看门狗，姿态角直接推送给 `BridgeConsoleController`，避免双 30Hz 定时器争抢资源。

### 2.2 固定前向面板与空间锚点管理

- 展开任意舰桥面板或进入 2D 子页面前，`GazeAimController.saveHubAnchor()` 会快照当前立体舰桥的世界朝向基准；
- 进入 2D 模块时调用 `enterModuleCenter()`，将视线光标瞬间归中到用户当前物理头姿并启用 `14px` 移动解锁保护（`requireMove`），防止切页连点；
- 通过“返回控制台”回到 `bridge-hub` 时调用 `enterHubSpace()`，立即还原世界朝向锚点，使立体舰桥在空间中的方位保持一致连续。

### 2.3 双星区 2.5D 透视全息星域（`starfield.js`）

- 10 颗星按 **5 + 5** 划分为两个前向 30° 俯倾星台，通过 `.starfield-track` 的单次 CSS `transform` 过渡（`280ms`）实现星区平滑横移：
  - **Sector 0（近域星区，`SEC-01 · ELEV 30°`）**：`潮汐-3`（远轨）、`赤砂-9`（近轨）、`霜环-2`（中轨）、`月镜港`（远轨）、`铁砧`（近轨）——翼展 X 形编队；
  - **Sector 1（深空星区，`SEC-02 · DEEP RIM`）**：`星络`（中轨）、`赤垒`（远轨）、`白夜阵列`（远轨）、`零界核心`（近轨）、`陆巡要塞`（近轨）——不对称楔形突击编队。
- 每个星体节点携带 `far / mid / near` 三层景深缩放（`0.90x / 1.00x / 1.05x`）、垂直落点高度线与轨道椭圆投影，配合静态底图 `starfield-disc-inner.png` / `starfield-disc-outer.png` 与 4 种等距行星图标呈现 2.5D 纵深感，零每帧重绘开销。
- 首次打开星域自动定位到 `nextRecommendedPlanet()` 所在星区与对应行星。

### 2.4 按需 Canvas 预算与严格分工

全应用共有 4 个 `<canvas>` ID，但任意时刻**最多只有一个处于活跃渲染**：

| Canvas ID | 挂载条件 | 帧率 / 策略 | 退出清理 |
| --- | --- | --- | --- |
| `bridgeConsoleCanvas` | 仅 `screen === 'bridge-hub'` | 30fps 按需脏标绘制，零空闲 flush；展开/收起 `24ms` | 离页或 `onHide` 立即停止并释放 |
| `gazeCanvas` | 仅视线模式下非 `bridge-hub` / `boot` / `battle` | 30fps，仅当光标/进度变化时按脏矩形局部 `clearRect` 重绘 | 切镜腿模式 / 进舰桥 / `onHide` 立即清空 |
| `travelCanvas` | 仅 `screen === 'travel'`（远征航行） | ~21fps（`48ms`）绘制黑洞跃迁隧道 | 离开航行页或 `onHide` 立即停止清空 |
| `battleCanvas` | 仅 `screen === 'battle'`（3.6s 殖民 / 4.2s 战斗） | ~21fps（`48ms`）绘制殖民着陆或轨道攻防战 | 过场结束自动停止清空 |

---

## 3. 严格双模独立操控规范

主菜单持久化配置 `settings.controlMode`（`'gaze' | 'temple'`，与旧字段 `spatialMode` / `gazeControlEnabled` 双向同步）：

| 维度 | 视线控制模式（`gaze`，默认） | 镜腿操控模式（`temple`） |
| --- | --- | --- |
| **传感器链路** | 30Hz 三级自动降级：`AbsoluteOrientationSensor` → `page.enableWorldAwareness().orientationSensor` → `Gyroscope`（每级 `900ms` 无读数切换，全失败自动临时降级为镜腿并 Toast 提示） | 完全不启用任何传感器与 `WorldAwareness` |
| **目标命中与确认** | 控制台 `bridge-hub`：3D 四边形命中 + `800ms` 停留展开；<br>2D 页面：`ui/gaze-layout.js` 像素级矩形包围盒（+ `3px` 容差）+ `gazeCanvas` 圆环 + 底部进度条 `850ms` 停留确认 | `ui/focus-targets.js` 统一焦点表；镜腿上下滑循环切换焦点，单击（`360ms` 双击判别窗）执行确认 |
| **连发与防误触** | 建造 20、维修 10、远征 `-10 / +10` 支持持续停留连发（`360ms` 冷却，条件不满足自动锁止）；普通按钮触发后锁止直至移开；切页后需移动 `≥14px`（控制台 `≥2.2°`）解锁 | 屏蔽 `GlobalHook`；按键与原生 `bindtap` 双向互斥（`850ms / 500ms` 抑制窗 + `280ms` 动作防抖）；切屏即作废旧屏挂起单击 |
| **返回方式** | 注视各界面内显式 `返回` / `返回控制台` 按钮（同时保留镜腿双击/`Backspace` 与语音“返回”作为便捷返回） | 镜腿双击 / `Backspace` 逐级返回 |
| **互斥隔离** | 激活期间严格屏蔽镜腿上下滑切焦、镜腿单击确认与原生 `bindtap` | 激活期间彻底关闭准星与姿态回调 |

---

## 4. 语音播报与语音指令架构

### 4.1 分层 TTS（`interaction/voice-tts.js`）

- **默认档位**：`ttsMode = 'critical'`（仅关键），主菜单可循环切换 `仅关键 → 完整 → 关闭`。
- **P0（关键事件）**：远征出发、殖民成功/失败、远征战斗结算、十星通关、维持欠费（60 秒冷却）。走 `speechSynthesis.speak(utterance, 'enqueue')` 避免连续事件互相掐断；触发前会中止进行中的 P1 邮件朗读。
- **P1（邮件可打断长朗读）**：`仅关键` 档默认静音（点击按钮或说“朗读”触发），`完整` 档进入邮件详情自动朗读。采用 `speechSynthesis.synthesize()` + `SpeechAudioPlayer`，通过监听 `ended`/`error` 事件与 `250ms` 轮询（兼容未派发 `ended` 的宿主）确保播完再销毁，避免在 `task.finished` 合成完成时过早销毁播放器；切页/选定/静音/`onHide()` 即刻 `stop()` + `destroy()` + `task.abort()`。
- **P2（指令回执）**：语音指令执行反馈或 `完整` 档造修提示，内置 `2.2 秒` 同文案去重冷却防刷屏。
- **P3（常规信息）**：10 秒自动收获、60 秒顶部快讯与普通切焦保持静默。
- **音色与降级**：系统默认 `Chinese (Mandarin)_News_Anchor`，海帕邮件 `female-yujie`，陆巡邮件 `male-qn-jingying`；设备不支持音色时自动回退 `voice = null`，无 TTS API 时零报错静默。

### 4.2 双通道语音指令（`interaction/voice-commands.js`）

1. **通道 1：`onVoiceWakeup(event)`**（常驻免额外权限，不硬编码过滤唤醒词，匹配口令后 `preventDefault()`）。
2. **通道 2：`SpeechRecognition`**（`app.json` 声明 `RECORD_AUDIO`，用户主动点击“语音指令”后开启，单次最长 `6 秒` 自动停止，无权限/离线/无麦静默提示降级）。
3. **意图覆盖**：返回控制台（`控制台/总控台/主界面`）、三区与子页直达、星域定位与下一目标、进攻/殖民、远征调数（`加十/减十/拉满/确认远征`）、建造/维修/收获、邮件朗读/静音/选一/选二/选项语义词、校准/返回/退出；3.6s 殖民过场与 4.2s 战斗过场期间屏蔽语音跳过与返回。

---

## 5. 现行工程模块树

```text
英仙座远航/
├── AGENTS.md                        # AIUI Agent 角色、双模交互与 RECORD_AUDIO 边界
├── app.json / app.js                # 单页配置、RECORD_AUDIO 权限与全局兜底
├── package.json                     # v2.0.0 脚本：check / preview / test (7 suites)
├── assets/
│   ├── hud/                         # cockpit-frame.png, starfield-disc-inner.png, starfield-disc-outer.png
│   └── icons/                       # 10 枚单绿等距线框图标 (资源/邮件/星标/4类行星)
├── game/
│   ├── content.js                   # 10星、2阵营与音色、4贸易、6邮件(短屏/TTS/语义词)、11快讯、战报/殖民TTS
│   └── engine.js                    # 经济、余数、双向稳定/维持、强行殖民、科研/贸易、远征与兼容存档
├── interaction/
│   ├── bridge-console.js            # 伪3D星轨全息舰桥 Canvas 透视渲染与 800ms 停留展开控制器
│   ├── bridge-spatial.js            # bridge-hub 与三区面板元数据、过渡时序常量
│   ├── gaze.js                      # 30Hz 四元数相对角、软边界跟随与光标映射
│   ├── spatial-controller.js        # GazeAimController：三级传感器降级、锚点管理、850ms 停留与连发
│   ├── starfield.js                 # 双星区 2.5D 透视全息星台(5+5)与三层景深模型
│   ├── cutscene-renderer.js         # 跃迁隧道、3.6s 殖民与 4.2s 战斗向量过场渲染器
│   ├── temple.js                    # Rokid 镜腿输入状态机（屏蔽 GlobalHook 与桌面键盘）
│   ├── voice-tts.js                 # 分层 TTS 控制器与 SpeechAudioPlayer 生命周期管理
│   └── voice-commands.js            # 20+ 类口令意图解析与 6s SpeechRecognition 控制器
├── ui/
│   ├── gaze-layout.js               # 全页面像素几何与视线包围盒单一事实源
│   ├── view-model.js                # AIUI Page 与 Preview 共享四层视图模型
│   └── focus-targets.js             # 双模统一焦点与动作注册表
├── pages/index/index.ink            # AIUI 单文件页面
├── styles/app.css                   # 单绿 WXSS 样式表（零 infinite / 3D CSS / box-shadow）
├── preview/                         # 浏览器双模硬件预览与 3DoF/镜腿/语音模拟器
├── scripts/                         # validate-aiui.mjs & serve-preview.mjs
├── tests/                           # 7 个测试文件，73 项自动化单测
└── dist/英仙座远航.aix               # AIX 交付包
```

---

## 6. 后续真机验证与演进建议

1. **Rokid 真机专项实测**：实测 `bridgeConsoleCanvas` 3D 透视刷新流畅度、30Hz 三级传感器命中与漂移、800ms/850ms 停留时间是否需按真机微调、`SpeechAudioPlayer` 播放完结回调与阵营音色支持度。
2. **规则与文案微调候选**：核定 `游戏规则一览.md` 第十一章列出的 6 项细审观察（如 `深空星区` 副标题 `3-4航段` → `2-4航段`、推荐投入胜率文案对齐、殖民结算持久化及高支出邮件资源门槛）。
3. **长线数值与叙事扩充**：以 8–15 次上线节奏实测十星通关曲线，并按占领进度分阶段扩充殖民邮件与阵营剧情线。
