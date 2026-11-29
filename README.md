# 英仙座远航 v2.0

Rokid AIUI 单绿色智能眼镜类 AR 空间交互与语音多模态策略应用，正式工程位于：

`F:\Github\AGnet\英仙座远航`

## 核心架构（v2.0 类 AR 三层空间状态机）

1. **Layer 1 · 三区环视舰桥（Bridge Hub）**
   - **左舷（`-36°`，`bridge-left`）**：4 项资源条 + 自动收获状态 + 殖民地维持简报 + 殖民邮件入口（开局选星默认落点，3DoF 参考姿态按 `-36°` 偏置初始化，直视即看总览，右转平滑进入中枢与右舷）。
   - **中枢（`0°`，`bridge-center`）**：10 星控制进度、可用舰船与邮件概览、下一战略目标（或实时航行进度）与 `[ 展开全息星域 ]` 主入口。
   - **右舷（`+36°`，`bridge-right`）**：可用舰船主指标、科研降本系数与 `建造 20` / `维修 10` / `阵营贸易` 三大操作。
   - 水平转头采用 **6° 滞回带（`±22°` 进入、`±16°` 退出）+ 70ms 驻留防抖**，消除边界闪烁；任意桥面双击镜腿 / `Backspace` 进入主菜单。

2. **Layer 2 · 全息星域扫描态（Starfield AR）**
   - 取消旧版 4 页文字列表星图，10 颗行星展开于眼前 `±48° × ±14°` 舒适扇形天球（任意两星角距 `≥ 14.1°`），经 `38° × 26°` 视窗裁剪后单帧仅渲染 2–4 颗星（极端 ≤ 5 颗）。
   - 屏幕中央固定轻量化纯 WXSS 准星（`.star-reticle`，`42px` 捕获 + `10px` 释放滞回），底部极简目标卡实时刷新；视窗外星体由边缘方位箭头聚合引导（优先标出下一推荐目标）。
   - 零 `<canvas>`、零 `@keyframes` 循环动画、零 CSS 3D / `perspective`。

3. **Layer 3 · 锁头阅读与决策态（Head-Locked Modal）**
   - 行星详情、殖民确认、远征投入、殖民邮件列表与详情、阵营贸易、航行、4.2 秒不可跳过战斗过场、结算与主菜单全部锁头静止，专心阅读与决策。

4. **分层 TTS 播报与双通道语音指令**
   - **TTS 分级（默认 `仅关键` 档位）**：
     - P0（远征出发、战斗结算、十星通关、维持欠费 60 秒防刷屏警报）走 `speechSynthesis.speak(utterance, 'immediate')`。
     - P1（邮件详情可打断长朗读）走 `speechSynthesis.synthesize()` + `SpeechAudioPlayer`，切页/选项/`onHide()` 即刻 `stop()` + `destroy()` + `task.abort()`。
     - P2（语音指令回执）简短播报；P3（10 秒自动收获与 60 秒快讯）保持静默。
   - **双通道语音指令**：常驻 `onVoiceWakeup`（不硬编码过滤唤醒词）+ 按需触发的 `SpeechRecognition`（`app.json` 声明 `RECORD_AUDIO`，最长 6 秒自动停止释放麦克风，拒权/离线静默降级）。

5. **纯镜腿无缝降级**
   - 主菜单可随时切换 `空间交互：开启 / 仅镜腿` 与 `语音播报：仅关键 / 完整 / 关闭`。
   - 仅镜腿模式下：舰桥顶部三区标签可由镜腿上下滑直接切换，星域中镜腿上下滑依次将 10 颗星平滑居中套入准星，全流程 100% 可通关。
   - 彻底停用点头确认、桌面快捷键废代码与未区分手势的原始 `GlobalHook` 单击映射。

## 工程结构

- `app.json` / `app.js` / `AGENTS.md`：AIUI Agent 入口、权限（`RECORD_AUDIO`）与行为边界声明。
- `pages/index/index.ink`：三层类 AR 单文件 AIUI 页面，集成空间调度、镜腿防连点、TTS 与语音指令生命周期。
- `game/content.js` / `game/engine.js`：10 星扇形坐标、6 封邮件短屏文案/TTS 稿/语义关键词、经营/战斗数值规则与兼容 v1.x 的本地存档。
- `interaction/gaze.js`：四元数相对角、低通平滑与 Edge-Follow 参考零点数学基元。
- `interaction/bridge-spatial.js`：Layer 1 三区环视滞回状态机与 `-36° / 0° / +36°` 参考对齐。
- `interaction/starfield.js`：Layer 2 10 星视窗投影、视锥裁剪、准星锁定滞回与边缘罗盘箭头计算。
- `interaction/spatial-controller.js`：20Hz `AbsoluteOrientationSensor` 统一调度器（55ms 节流、0.45° 死区、1.2px 位移过滤）。
- `interaction/temple.js`：Rokid 镜腿滑动、单击、双击状态机（屏蔽原始 `GlobalHook`）。
- `interaction/voice-tts.js` / `interaction/voice-commands.js`：分层 TTS 控制器、20+ 类语音口令解析与短时 `SpeechRecognition` 控制器。
- `ui/view-model.js` / `ui/focus-targets.js`：AIUI Page 与浏览器预览共享的三层视图模型与焦点表。
- `styles/app.css`：严格遵循 AIUI WXSS 白名单与 6 级单绿亮度阶梯的零循环动画样式表。
- `preview/`：支持鼠标拖动/滑块模拟 3DoF 环视与扫星、模拟语音口令与 Web Speech 试听的浏览器硬件调试器。
- `dist/英仙座远航.aix`：最新 AIX 交付包。

## 本地验证与预览

```powershell
cd F:\Github\AGnet\英仙座远航
npm test
npm run check
npm run preview
```

浏览器预览地址：`http://127.0.0.1:8765/preview/`

- 全新存档：`http://127.0.0.1:8765/preview/?reset=1`
- 纯镜腿回退模式：`http://127.0.0.1:8765/preview/?flat=1`
- 竖屏 360 × 480 调试：`http://127.0.0.1:8765/preview/?portrait=1`

## 官方 AIUI 校验与打包

```powershell
npx --yes @yodaos-pkg/aix-cli check "F:\Github\AGnet\英仙座远航"
npx --yes @yodaos-pkg/aix-cli pack "F:\Github\AGnet\英仙座远航" -o "F:\Github\AGnet\英仙座远航\dist\英仙座远航.aix"
```

配套设计文档：
- [英仙座远航-类AR游戏设计与架构方案.md](./英仙座远航-类AR游戏设计与架构方案.md)
- [游戏规则一览.md](./游戏规则一览.md)
- [邮件事件一览.md](./邮件事件一览.md)
