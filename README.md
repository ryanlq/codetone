# codetone — MIDI 自动编曲工具

**在线使用：https://ryanlq.github.io/codetone/**

上传旋律 MIDI → 自动生成和弦 / 贝斯 / 鼓三轨伴奏 → 试听并导出 WAV / MIDI。
不用注册、不用积分、文件不上传，全部在浏览器本地处理；旋律轨锁定，一个音不改。
三种风格：流行抒情 / 电子 / 古风（五声音阶开放和弦）。
纯工具 App 界面（v2）：全视口 Piano Roll + 轨道条 + transport，无营销文案。
编曲控制：「能量」滑杆实时调伴奏密度（稀疏→满编），「🎲 换一版」按种子生成
不同编曲变体可反复掷/回退，按住听旋律做 A/B，空格播放/暂停，全页拖放 MIDI。
顶栏「能力测试」下拉有四个 Walzer 引擎边界示例：采样钢琴（grand，CC0）、
管弦 GM（FluidR3 长笛/弦乐/大提琴/小号 + 定音鼓/管钟/锣/镲，MIT/CC0）、
VCSL 乐器（丹筝/羽管键琴/巴拉风琴/打击，CC0）、合成效果链
（chorus/delay/reverb/phaser/滤波包络/侧链 duck）。采样按 Walzer 的设计从
其 pinned 仓库 URL 按需加载（每个示例约 4–5.5 MB，浏览器缓存后免重复下载），
不含授权未核实的 Dirt-Samples / 鼓机 opt-in 包；示例可导出 WAV/MIDI。

## 本地预览

```bash
python3 -m http.server 8000
# 打开 http://localhost:8000
```

必须走 http（ES module + AudioWorklet + fetch wasm），不能直接双击 index.html。

## 结构

- `index.html` — 纯 App 界面（顶栏 / 轨道条 / Piano Roll / transport）
- `favicon.svg` — 站点 icon（顶栏复用）
- `js/music.js` — 核心：MIDI 解析、调性检测（Krumhansl）、三风格编曲、
  IR→Walzer ScoreV2 adapter、MIDI 导出、WAV 渲染（引擎 WASM ABI）
- `js/main.js` — UI 逻辑：上传/拖放、示例旋律、Piano Roll 只读 canvas、
  播放控制（首次点击解锁音频）、能量密度/种子变体、每轨静音/音量、按住 A/B、导出
- `js/examples.js` — 四个能力测试示例（Walzer 程序，运行时 compileProgram 编译，
  采样解析/分区/循环点由 Walzer 注册表负责）。
- `vendor/walzer/` — walzerjs 0.2.0（MIT）：`index.js` + `engine/` +
  `fluidr3-*.js` / `vcsl-*.js` 采样包索引（按需动态加载）。
  引擎 wasm 以 base64 文本存放（`music-engine.wasm.b64`），页面加载时解码，
  以便全站以文本文件形式推送；不含任何 opt-in 采样包。

## 设计要点

- codetone 自有 IR（轨道×音符事件），adapter 直构 ScoreV2，Walzer 只是可替换的
  试听/渲染引擎；试听与 WAV 导出同一引擎，听到的就是导出的。
- 多轨 MIDI 取音符最多的一轨为旋律（跳过鼓通道）；tempo 取文件第一个，缺失默认 120。
- 自然语言入口未做（MIDI 先行）。

## 已知限制

- Piano Roll 只读，无逐音编辑；无撤销/工程保存。
- 变速 MIDI 只取第一个 tempo；SMPTE 格式不支持。
- 合成音色（无采样钢琴/GM）。

codetone 是 [GetDone 工具箱](https://getdone.cc/) 的一员。
