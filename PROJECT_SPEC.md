# 导频校速台产品规格

从立体声第二轨的稳定导频估计局部播放速度，标出失锁区并用速度积分建立时基，把第一轨重采样成校速后的单声道 WAV。

主要用户为修复带速波动录音的音频编辑者。领域对象包括双轨带、导频周期、速度观测、失锁间隙、时基表、重采样片段、校速输出。

## 输入、输出和规则

加载样例或双轨 PCM WAV，左声道为节目、右声道为导频。填入标称导频频率和可桥接窗数，点击校速。选速度图中的观察窗核对结果，试听并下载校速单声道 WAV 或 JSON 报告。

导频过零产生周期估计，局部观测缺口按长度和两端证据决定桥接或标称回退。积分得到单调输出时基，按逆映射重采样左轨。

## 业务流程

| 流程 | 操作 | 可观察结果 | 边界 | 本地演示 |
| --- | --- | --- | --- | --- |
| 导入双轨带 | 从文件选择双轨 PCM WAV | 保留采样率和左右帧索引 | 输入格式错误时提示 | `npm run demo -- input` |
| 导频边沿 | 载入合成带后执行校速并选窗查看 | 上升过零位置可以按顺序推算导频周期 | 低幅段不足以构成可靠观测 | `npm run demo -- cross` |
| 局部速度观测 | 检查图上的异速段及失锁窗 | 可靠窗有估速且失锁窗保留空值 | 缺周期的窗不产生实测速度 | `npm run demo -- observe` |
| 短失锁桥接 | 允许跨过合成带的短失锁区 | 诊断区报告桥接窗 | 缺少两端观测时无法桥接 | `npm run demo -- bridge` |
| 标称速度回退 | 将桥接上限设为零 | 失锁窗使用标称速度 | 禁止桥接时不标记桥接窗 | `npm run demo -- fallback` |
| 校速时基 | 点击校速生成原始到输出的映射 | 输出时钟严格递增且端点能反算 | 失锁窗依据所选模型产生映射 | `npm run demo -- clock` |
| 节目重采样 | 试听合成带的校速结果 | 左轨输出帧数随积分时长变化 | 变速输出保持有限样值 | `npm run demo -- resample` |
| 不可校准素材 | 尝试零导频频率或无可靠导频的双轨 | 拒绝计算并显示原因 | 禁止把全段失锁当成功文件导出 | `npm run demo -- reject` |
| 导频连续时的报告 | 对无失锁样例计算速度轨 | 报告不含标称回退窗 | 实测覆盖仍受频率和周期条件约束 | `npm run demo -- clean` |
| 校速 WAV 导出 | 执行校速后下载结果 | 单轨 WAV 帧数和校速结果一致 | 导出使用校速结果的采样率 | `npm run demo -- export` |
| 校准片对准 | 载入同一脉冲送两路的校准片并解析 | 给出领先一路与亚帧时差，音量不同/多一次触发仍对准 | 两个时差同样说得通时回退现有校速并要求重做标定 | `npm run demo -- align` |
| 对准鲁棒性 | 变换波形、采样率、时差、音量与多余触发 | 90 组组合时差误差均小于一帧 | 窄脉冲允许略大但仍 <0.6 帧 | `npm run demo -- align-robust` |
| 歧义标定回退 | 用周期重复的歧义校准片跑完整流程 | 状态 ambiguous，结果与无时差校速逐样一致并提示重做 | 不得静默选择任一候选时差 | `npm run demo -- ambiguous` |
| 共同覆盖片段核带 | 在覆盖区内选节目秒数试听/导出 | 片段样值与全长版相同输出帧逐样一致 | 区间渲染沿用同一分段时基 | `npm run demo -- segment` |
| 边段标称回退 | 大时差节目带校速 | 无导频对应的节目边段速度比恒为 1 | 覆盖边界可为小数帧 | `npm run demo -- edge` |
| 跨边线周期与变速 | 完整周期跨覆盖起点且附近有变速 | 该周期参与估速；估计/真值时差输出一致；半帧标记落点偏差 <1 帧 | 周期必须在原导频中完整记录 | `npm run demo -- boundary` |

## 源码职责

`index.html` 加载 `ui/app.js`。`ui/` 处理表单、文件交互和页面呈现。`domain/` 处理领域模型及计算，以值、样本数组或显式状态传递结果。文件接口使用浏览器的本地读取和下载能力。构建工具检查生产模块并复制页面源码到 `dist/`，Node.js 服务从该目录提供资源。

| 流程 | 主要参与模块 |
| --- | --- |
| 导入双轨带 | `domain/riff.js`、`domain/wave-format.js`、`domain/wave-read.js`、`domain/calibration.js` |
| 导频边沿 | `domain/pilot-sample.js`、`domain/crossings.js`、`domain/periods.js`、`domain/window-observations.js` |
| 局部速度观测 | `domain/periods.js`、`domain/window-observations.js`、`domain/pilot-track.js`、`ui/pilot-inspector.js` |
| 短失锁桥接 | `domain/gaps.js`、`domain/pilot-track.js`、`domain/speed-track.js`、`domain/calibration-report.js` |
| 标称速度回退 | `domain/gaps.js`、`domain/speed-track.js`、`domain/calibration-report.js`、`ui/pilot-inspector.js` |
| 校速时基 | `domain/speed-track.js`、`domain/time-map.js`、`domain/invert-map.js`、`domain/calibration.js` |
| 节目重采样 | `domain/time-map.js`、`domain/invert-map.js`、`domain/interpolate.js`、`domain/resample.js` |
| 不可校准素材 | `domain/pilot-settings.js`、`domain/window-observations.js`、`domain/pilot-track.js`、`domain/calibration.js` |
| 导频连续时的报告 | `domain/pilot-sample.js`、`domain/pilot-track.js`、`domain/speed-track.js`、`domain/calibration-report.js` |
| 校速 WAV 导出 | `domain/calibration.js`、`domain/resample.js`、`domain/wave-write.js`、`ui/calibration-files.js` |
| 校准片脉冲事件 | `domain/pulse-events.js` |
| 双通道脉冲对准与歧义判定 | `domain/channel-alignment.js`、`domain/alignment.js` |
| 校准片+节目带流程与回退 | `domain/aligned-calibration.js`、`domain/pulse-calibration.js` |
| 对齐时基与共同覆盖 | `domain/aligned-time-map.js`、`domain/channel-alignment.js` |
| 片段区间渲染与全长一致性 | `domain/segment-render.js`、`ui/alignment-panel.js`、`ui/app.js` |

## 对准标定规则（换接口后）

- 校准片为双声道：左为节目通路、右为导频通路，两路录同一串**非等间隔**脉冲；允许两路增益不同、任一路多录一次触发。
- 报告 `programShift = E_节目(左) − E_导频(右)`（帧，亚帧）：导频证据位于导频坐标 `r` 时，对应节目帧坐标为 `l = r + programShift`。`pilotDelay = −programShift`；`pilotDelay > 0` 表示导频路更晚、节目轨领先。
- 事件提取用相对包络阈值与峰位抛物线插值；候选时差由跨路脉冲对生成，固定时差下做保序 DP 配对（允许跳过额外/缺失脉冲），再对配对脉冲做逐脉冲互相关亚帧精修并取中位数。
- 两个明显不同的时差若配对数相同且残差质量相当，判为 `ambiguous`：不应用任何偏移，返回普通校速结果并提示录音师重做标定；脉冲不足或离散过大判为 `unresolved`，同样安全回退。
- 共同覆盖区是导频坐标 `[0, frames−1]` 经 `l=r+programShift` 与节目 `[0,frames−1]` 的交集；覆盖区外的节目边段在全长导出中按标称速（ratio 1）积分。跨过覆盖边线但两个边沿都在原导频内的完整周期照常进入周期/窗口观测。
- 核带片段由同一标定与全长时基按输出帧区间即时渲染；`renderCalibrationRange(result,a,b)` 的样值必须等于 `result.samples.subarray(a,b)`。

## 验证范围

本地演示使用与浏览器入口相同的领域模块和内置素材，检查结果和边界。`npm run demo` 运行十六项场景（原十项校速流程 + `align`、`align-robust`、`ambiguous`、`segment`、`edge`、`boundary` 六项对准标定）；`npm test` 运行 `test/alignment.test.js` 的 12 项断言，覆盖对准精度矩阵、音量/多余触发、歧义回退、片段逐样一致、边段标称策略、跨边线周期与半帧标记、WAV 往返和旧管线回归。
