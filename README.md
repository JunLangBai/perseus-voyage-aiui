# 英仙座远航 v2.0

Rokid AIUI 单绿色智能眼镜**立体星轨全息舰桥 + 严格双模独立操控（视线控制 / 镜腿操控）+ 语音多模态**策略应用，正式工程位于：

`F:\Github\AGnet\英仙座远航`

## 核心架构

1. **立体星轨全息舰桥控制台（`bridge-hub`，`layer = 'console'`）**
   - 由 `interaction/bridge-console.js` 基于轻量 2D Canvas 透视投影（`<canvas id="bridgeConsoleCanvas">`，零 CSS 3D、零 `shadowBlur`、预计算颜色表、按需脏标重绘）构建 **V 型双轴立体星轨全息舰桥**：
     - 中央悬浮八角星盘：`02 中枢星盘`（内置 3D 线框恒星仪与十星轨道状态环，下方承接倾斜星轨投影盘）
     - 下舷左右前倾翼台：`01 左舷总览`（产出与殖民邮件） / `03 右舷舰队`（造修与阵营贸易）
     - 上舷左右顶舱翼片：`M 系统菜单` / `V 语音指令`（远征在途自动切为 `航行详情`）
   - 视线模式下转头环视（`±25°` Yaw × `±16°` Pitch），战术准星停留 **`800ms`**（+ `60ms` 确认帧）后，对应全息台以 `260ms` 3D 纵深插值展开并锁定为固定前向操作面板；底部常驻 `返回控制台` 按钮，注视后以 `240ms` 收起回到舰桥并恢复先前空间朝向锚点。

2. **固定前向舰桥面板（`bridge-left` / `bridge-center` / `bridge-right`）**
   - **左舷总览**：4 项资源条 + 10 秒自动收获状态 + 殖民地维持简报 + 殖民邮件入口。
   - **中枢星盘**：10 星控制进度、可用舰船与邮件概览、下一战略目标（或实时航行状态）、`展开全息星域` 主入口与 `语音指令` 按钮。
   - **右舷舰队**：可用舰船主指标、科研降本系数与 `建造 20` / `维修 10`（视线模式下支持持续注视连发，冷却 `360ms`）/ `阵营贸易`。

3. **双星区 2.5D 透视全息星域（`starfield`）**
   - 将 10 颗行星划分为两个前向 30° 俯倾 2.5D 透视星区（`5 + 5`），支持 `280ms` 平滑横移切换：
     - **近域星区（Sector 0）**：潮汐-3、赤砂-9、霜环-2、月镜港、铁砧（X 形编队）
     - **深空星区（Sector 1）**：星络、赤垒、白夜阵列、零界核心、陆巡要塞（楔形突击编队）
   - 配静态单绿 PNG 星盘底图（`assets/hud/starfield-disc-inner.png` / `starfield-disc-outer.png`）与等距线框行星图标（`assets/icons/iso-planet-*.png`），每颗星具远/中/近三层景深与垂直落点高度线。

4. **严格双模独立操控（`controlMode = 'temple' | 'gaze'`）**
   - **镜腿操控模式（默认）**：彻底关闭全部头部传感器与 `WorldAwareness`，隐藏并清空 `gazeCanvas`；完全由镜腿上下滑切换焦点、单击确认（含 `360ms` 双击判别窗）、双击/`Backspace` 返回，屏蔽未区分手势的原始 `GlobalHook` 与桌面快捷键。首次启动的 7 页新手教程在第 2 页介绍三种操作模式时可直接选择「镜腿操控」或「视线控制」（语音指令全模式常驻可用）。
   - **视线控制模式**：可在教程第 2 页、系统菜单或通过语音指令开启；30Hz 三级传感器自动降级链（`AbsoluteOrientationSensor` → `page.enableWorldAwareness().orientationSensor` → `Gyroscope`，每级 `900ms` 超时自动降级，全失效自动安全切换为镜腿操控）；2D 模块通过全屏透明 `<canvas id="gazeCanvas">` 绘制准星与圆环停留进度（脏矩形局部清理）；激活期间严格禁止镜腿上下滑切焦、单击确认及原生 `bindtap` 穿透。

5. **三类轻量向量 Canvas 过场 + 强行殖民机制**
   - `interaction/cutscene-renderer.js` 以 ~20–22fps（`48ms`）按需绘制三类单绿向量过场并在离页时立即停止清理：
     - 航行黑洞跃迁隧道（`travelCanvas`）
     - 殖民轨道着陆 / 强行着陆失稳过场（`battleCanvas`，**3.6 秒**不可跳过）
     - 敌对行星轨道攻防战斗过场（`battleCanvas`，**4.2 秒**不可跳过）
   - 支持**强行殖民**：可用舰船不足 40 艘（`1–39` 艘）时允许冒险强行殖民，按比例判定着陆概率（成功稳定 35 且损耗投入全部舰船；失败撤回并产生 35%–40% 战损）。

6. **分层 TTS 播报与双通道语音指令**
   - **TTS 档位（默认 `仅关键`，主菜单可切 `仅关键 / 完整 / 关闭`）**：
     - P0（远征出发、战斗/殖民结算、十星通关、维持欠费 60 秒防刷屏警报）默认走 `speechSynthesis.speak(utterance, 'enqueue')` 顺序播完防截断，并先打断正在播放的 P1 邮件朗读。
     - P1（邮件详情可打断长朗读）走 `speechSynthesis.synthesize()` + `SpeechAudioPlayer`，通过 `ended` 事件与 `250ms` 轮询准确延迟销毁，切页/选定/静音/`onHide()` 即刻 `stop()` + `destroy()` + `task.abort()`。
     - P2（语音回执与造修提示）带 `2.2 秒` 同文案去重冷却；P3（10 秒自动收获与 60 秒快讯）保持静默。
   - **双通道语音指令**：常驻 `onVoiceWakeup`（不硬编码过滤唤醒词）+ 按需触发 `SpeechRecognition`（`app.json` 声明 `RECORD_AUDIO`，最长 6 秒自动停止，拒权/离线静默降级）。

## 工程结构

- `app.json` / `app.js` / `AGENTS.md`：AIUI Agent 入口、`RECORD_AUDIO` 权限与能力边界声明。
- `pages/index/index.ink`：单文件 AIUI Page，集成四层视图流转、双模互斥、Canvas 控制台/准星/过场与语音生命周期。
- `game/content.js` / `game/engine.js`：10 星数据与别名、6 封邮件短屏文案/TTS 稿/语义关键词、11 条快讯、强行殖民/经济/战斗规则与向后兼容本地存档。
- `interaction/bridge-console.js` / `interaction/bridge-spatial.js`：伪 3D 星轨全息舰桥渲染控制器、5 槽位 3D 投影/命中/800ms 停留展开状态机与三区元数据。
- `interaction/gaze.js` / `interaction/spatial-controller.js`：30Hz 四元数相对角数学、软边界跟随、三级传感器自动降级与全屏 `gazeCanvas` 准星控制器。
- `interaction/starfield.js`：双星区 2.5D 透视全息星台（5+5）排布、三层景深与目标摘要模型。
- `interaction/cutscene-renderer.js`：跃迁隧道、3.6 秒殖民过场与 4.2 秒轨道战斗过场向量渲染器。
- `interaction/temple.js`：Rokid 镜腿滑动、单击、双击状态机（屏蔽原始 `GlobalHook` 与桌面快捷键）。
- `interaction/voice-tts.js` / `interaction/voice-commands.js`：分层 TTS 控制器、20+ 类口令解析与 6 秒自动停止的 `SpeechRecognition` 控制器。
- `ui/gaze-layout.js` / `ui/view-model.js` / `ui/focus-targets.js`：AIUI Page 与浏览器预览共享的像素级包围盒几何、视图模型与焦点动作注册表。
- `styles/app.css`：严格遵循 AIUI WXSS 白名单的样式表（零 `infinite` 循环动画、零 CSS 3D/`perspective`、零 `box-shadow`）。
- `assets/hud/` & `assets/icons/`：驾驶舱边框、双星区静态星盘底图与 10 枚单绿等距线框图标。
- `preview/`：共享同一核心引擎与控制器的双模硬件预览器（支持指针/滑块 3DoF 环视、传感器失效模拟、镜腿按键与语音口令测试）。
- `scripts/validate-aiui.mjs` / `tests/`：AIUI 静态结构校验脚本（1 Page + 25 JS 模块）与 7 个测试套件（73 项单测）。
- `dist/英仙座远航.aix`：最新 AIX 交付包。

## 本地验证与预览

```powershell
cd F:\Github\AGnet\英仙座远航
npm test
npm run check
npm run preview
```

浏览器预览地址：`http://127.0.0.1:8765/preview/`

- 清空存档从头开始：`http://127.0.0.1:8765/preview/?reset=1`
- 独立临时存档演示（不覆盖主存档）：`http://127.0.0.1:8765/preview/?fresh=1`
- 镜腿操控模式：`http://127.0.0.1:8765/preview/?mode=temple`（兼容 `?flat=1`）
- 强制视线控制模式：`http://127.0.0.1:8765/preview/?mode=gaze`
- 竖屏 `360 × 480` 调试：`http://127.0.0.1:8765/preview/?portrait=1`

## 官方 AIUI 校验与打包

```powershell
npx --yes @yodaos-pkg/aix-cli check "F:\Github\AGnet\英仙座远航"
npx --yes @yodaos-pkg/aix-cli pack "F:\Github\AGnet\英仙座远航" -o "F:\Github\AGnet\英仙座远航\dist\英仙座远航.aix"
```

配套设计文档：
- [游戏规则一览.md](./游戏规则一览.md)
- [邮件事件一览.md](./邮件事件一览.md)
- [英仙座远航-类AR游戏设计与架构方案.md](./英仙座远航-类AR游戏设计与架构方案.md)
- [英仙座远航-当前开发工作说明.md](./英仙座远航-当前开发工作说明.md)
- [故事设定.md](./故事设定.md)
- [工作日志.md](./工作日志.md)
