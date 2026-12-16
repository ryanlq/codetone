# codetone v0 MVP 原型

上传旋律 MIDI → 规则编曲引擎生成和弦/贝斯/鼓三轨 → Walzer WASM 引擎试听/渲染。
全部浏览器本地处理，无后端。旋律轨锁定，编曲不改旋律一个音。

## 本地预览

```bash
cd ~/workspace/goals/codetone-music-generation-website/app
python3 -m http.server 8000
# 打开 http://localhost:8000
```

必须走 http（ES module + AudioWorklet + fetch wasm），不能直接双击 index.html。

## 结构

- `index.html` — 页面（中文 UI，深色主题）
- `js/music.js` — 核心：MIDI 解析、调性检测（Krumhansl）、三风格编曲
  （流行抒情/电子/古风）、IR→Walzer ScoreV2 adapter、MIDI 导出、WAV 渲染（引擎 WASM ABI）
- `js/main.js` — UI 逻辑：上传/拖放、Piano Roll 只读 canvas、播放控制、
  每轨静音/音量、A/B、导出
- `vendor/walzer/` — walzerjs 0.2.0（MIT）：`index.js` + `engine/`（wasm + worklet）。
  纯合成音色，零采样；未包含任何 opt-in 采样包。

## 设计要点

- codetone 自有 IR（轨道×音符事件），adapter 直构 ScoreV2，Walzer 只是可替换的
  试听/渲染引擎；试听与 WAV 导出同一引擎，听到的就是导出的。
- 多轨 MIDI 取音符最多的一轨为旋律（跳过鼓通道）；tempo 取文件第一个，缺失默认 120。
- 自然语言入口未做（MIDI 先行，用户 2026-12-17 确认）。

## 已知限制

- Piano Roll 只读，无编辑；无撤销/工程保存。
- 变速 MIDI 只取第一个 tempo；SMPTE 格式不支持。
- 合成音色（无采样钢琴/GM），听感待真实浏览器验证。
