# 导频校速台产品规格

从立体声第二轨的稳定导频估计局部播放速度，标出失锁区并用速度积分建立时基，把第一轨重采样成校速后的单声道 WAV。

主要用户为修复带速波动录音的音频编辑者。领域对象包括双轨带、导频周期、速度观测、失锁间隙、时基表、重采样片段、校速输出。

## 输入、输出和规则

加载样例或双轨 PCM WAV，左声道为节目、右声道为导频。填入标称导频频率和可桥接窗数，点击校速。选速度图中的观察窗核对结果，试听并下载校速单声道 WAV 或 JSON 报告。

导频过零产生周期估计，局部观测缺口按长度和两端证据决定桥接或标称回退。积分得到单调输出时基，按逆映射重采样左轨。

右轨也可是三脉冲导频：正常走带每个标称周期有三个同形短脉冲，相邻脉冲（含跨周期）间隔依次为周期的 1/6、1/3、1/2，采样起点可以任意错开。此时先从右轨确定整卷走向，再把节目按正常顺序校速；导频接线整体反相不改变判向或带速。沿用现有带速范围和观察窗，只有认出完整三脉冲周期的部分才贡献实测带速，每个实测周期按完整一圈的时长计算。局部缺口仍按已确认方向走，缺证窗口沿用桥接和标称回退；全卷只能听到等间隔脉冲，或前后各有可靠完整周期却给出相反方向时，提示无法确认走带方向，并禁用该卷的校速试听和下载。校速后的播放时间从零向前，速度窗仍按原 WAV 样帧排列；从一个窗点听，要跳到该窗中心在校速节目中的位置，播放时也能回查当下正在听的源样帧。原来的连续导频仍按原方式校速。

## 业务流程

| 流程 | 操作 | 可观察结果 | 边界 | 本地演示 |
| --- | --- | --- | --- | --- |
| 导入双轨带 | 从文件选择双轨 PCM WAV | 保留采样率和左右帧索引 | 输入格式错误时提示 | `npm run demo -- input` |
| 导频边沿 | 载入合成带后执行校速并选窗查看 | 上升过零位置可以按顺序推算导频周期 | 低幅段不足以构成可靠观测 | `npm run demo -- cross` |
| 三脉冲导频判向 | 载入反录脉冲带并执行校速 | 右轨确定整卷走向，节目按正常顺序校速 | 等间隔脉冲或两端反向证据拒绝判向 | `npm run demo -- direction` |
| 校速试听定位 | 校速后选观察窗并播放 | 跳到窗中心在校速节目中的位置，可回查源样帧 | 没有校速结果时禁用试听与下载 | `npm run demo -- seek` |
| 局部速度观测 | 检查图上的异速段及失锁窗 | 可靠窗有估速且失锁窗保留空值 | 缺周期的窗不产生实测速度 | `npm run demo -- observe` |
| 短失锁桥接 | 允许跨过合成带的短失锁区 | 诊断区报告桥接窗 | 缺少两端观测时无法桥接 | `npm run demo -- bridge` |
| 标称速度回退 | 将桥接上限设为零 | 失锁窗使用标称速度 | 禁止桥接时不标记桥接窗 | `npm run demo -- fallback` |
| 校速时基 | 点击校速生成原始到输出的映射 | 输出时钟严格递增且端点能反算 | 失锁窗依据所选模型产生映射 | `npm run demo -- clock` |
| 节目重采样 | 试听合成带的校速结果 | 左轨输出帧数随积分时长变化 | 变速输出保持有限样值 | `npm run demo -- resample` |
| 不可校准素材 | 尝试零导频频率或无可靠导频的双轨 | 拒绝计算并显示原因 | 禁止把全段失锁当成功文件导出 | `npm run demo -- reject` |
| 导频连续时的报告 | 对无失锁样例计算速度轨 | 报告不含标称回退窗 | 实测覆盖仍受频率和周期条件约束 | `npm run demo -- clean` |
| 校速 WAV 导出 | 执行校速后下载结果 | 单轨 WAV 帧数和校速结果一致 | 导出使用校速结果的采样率 | `npm run demo -- export` |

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
| 三脉冲导频判向 | `domain/pulses.js`、`domain/direction.js`、`domain/calibration.js`、`domain/window-observations.js` |
| 校速试听定位 | `domain/time-map.js`、`domain/invert-map.js`、`ui/pilot-inspector.js`、`ui/player.js` |

## 验证范围

本地演示使用与浏览器入口相同的领域模块和内置素材，检查结果和边界。`direction` 演示用一卷正常带序前慢后快、中段每圈缺同一个脉冲的反录带，核对判向、前后试听顺序、校速时长与桥接/标称回退。专用测试套件留待后续开发。
