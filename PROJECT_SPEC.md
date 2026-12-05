# 导频校速台产品规格

从立体声第二轨的稳定导频估计局部播放速度，标出失锁区并用速度积分建立时基，把节目轨和导频轨按同一条校正时基重采样，交付保留原始同步关系的双轨 WAV，并对校速后的导频逐窗核查频率。

主要用户为修复带速波动录音的音频编辑者。领域对象包括双轨带、导频周期、速度观测、失锁间隙、时基表、重采样片段、校速输出、频率核查区间。

## 输入、输出和规则

加载样例或双轨 PCM WAV，左声道为节目、右声道为导频。填入标称导频频率、可桥接窗数和频率容差，点击校速。选速度图中的观察窗核对结果，在频率核查区查看校速后导频每窗的实测频率与判定，点中超差区间可复听该段节目并回查原始导频位置。可下载双轨校速 WAV、与双轨同源的单轨节目 WAV 或 JSON 报告。

导频过零产生周期估计，局部观测缺口按长度和两端证据决定桥接或标称回退。积分得到单调输出时基，按逆映射以同一组锚点重采样节目轨与导频轨，两轨等长。核查在即将交付的校速导频上逐窗实测频率：实测频率在标称频率容差内为达标，超出容差为超差；原始导频掉线或输出区间周期证据不足时不能判定。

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
| 双轨交付 | 下载双轨校速 WAV | 节目与导频等长，共用同一校正时基 | 两轨帧数不一致时拒绝导出 | `npm run demo -- stereo` |
| 校速后频率核查 | 查看核查图与每窗实测频率 | 区分达标、超差、不能判定 | 容差须为 0–20% 的正数 | `npm run demo -- audit` |
| 容差判定 | 收紧容差后重新核查 | 残差超差的窗口标记为超差 | 无证据窗口不因容差变化而变成达标 | `npm run demo -- tolerance` |
| 原始导频回查 | 选中不能判定或超差区间 | 给出对应原始样帧范围与过零证据 | 掉线区回查到零过零 | `npm run demo -- traceback` |
| 单双轨同源 | 分别下载单轨与双轨 WAV | 单轨节目与双轨左轨逐帧一致 | 单轨不得另走重采样 | `npm run demo -- sameTake` |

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
| 双轨交付 | `domain/calibration.js`、`domain/resample.js`、`domain/delivery.js`、`domain/wave-write.js`、`ui/calibration-files.js` |
| 校速后频率核查 | `domain/frequency-audit.js`、`domain/crossings.js`、`domain/periods.js`、`domain/pilot-settings.js`、`ui/audit-panel.js` |
| 原始导频回查 | `domain/frequency-audit.js`、`domain/invert-map.js`、`domain/crossings.js`、`ui/audit-panel.js`、`ui/player.js` |
| 单双轨同源 | `domain/delivery.js`、`domain/calibration.js`、`ui/calibration-files.js` |

## 验证范围

本地演示使用与浏览器入口相同的领域模块和内置素材，检查结果和边界。专用测试套件留待后续开发。
