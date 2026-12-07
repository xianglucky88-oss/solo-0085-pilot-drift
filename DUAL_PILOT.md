# 双导频换频校速

同一卷录音的右轨（第二轨）前后使用了两种已知标称导频，现场记录只能给出一个
「可能换频区间」，且其中一段两种导频可能因磁迹串音同时出现。本模块在不重复计时、
不制造换频速度跳变的前提下，给出从头到尾可试听的校速结果，并能逐段追溯解释依据。

## 命令行用法

内置合成换频带（ground truth 已知，用于演示与回归）：

```sh
node tools/calibrate-dual.js --demo --out-dir output --name dual
```

真实双轨 PCM WAV（左声道节目、右声道导频）：

```sh
node tools/calibrate-dual.js \
  --in recording.wav \
  --pilot-a 300 --pilot-b 450 \
  --switch-from 4.4 --switch-to 6.2 \
  --out-dir output --name tape
```

## 产物

| 文件 | 内容 |
| --- | --- |
| `<name>.calibrated.wav` | 校速后单声道、全程可试听，采样率与输入一致 |
| `<name>.report.json` | 频源分段、失判区间、换频区统计、逐块明细 |
| `<name>.track.csv` | 逐块带速与标签，便于外部核查 |

## 判定标签

每个分析块（步长 40ms）给出：

- `source`
  - `A` / `B`：按对应标称导频频率解释周期（换频区间之外只采纳该侧导频，串音副导频不计时）
  - `fused`：换频区间内两导频都可靠，按各自锁相幅度加权融合成**同一条**带速，只计时一次
  - `ambiguous`：无法从连续带速区分频源（换频区内双盲，或无两端同源实测可桥接）
- `mode`
  - `measured`：可靠实测
  - `bridged`：换频区外短失锁（≤200ms），两端同源实测之间线性桥接
  - `nominal`：标称回退（ratio 记为 1），位置与原因写入 `unresolvedRegions`
- `label_ratio`：判定依据的带速；`ratio_applied`：真正用于时轴积分的连续化带速
- `continuity`：回退段用 `hold` / `hold-and-ramp` 延续边界实测带速，保证时轴不跳变，
  但 `mode` 仍保留 `nominal`，不掩盖「这里得不到可靠判断」的事实

## 关键设计

- **窄带锁相检测**（`domain/pilot-detector.js`）：在每个标称频率 ±25% 内做最大锁相幅度
  网格搜索 + 抛物线插值。两导频同时存在、频率接近时仍能区分；对大幅失谐稳健，
  不存在过零法/相位旋转法的相位卷绕问题。
- **单一时轴**（`domain/time-map.js`、`domain/resample.js`）：整条带速只积分一遍，
  anchor 输出坐标严格单调，按逆映射线性重采样左轨。
- **换频无跳变**：融合权重随主导频锁相幅度连续变化，真实换频点处带速轨平滑；
  真实的带速起伏（换频区之外）原样保留。

## 验证

```sh
node verify/verify-dual.js   # 17 条业务规则
node verify/pitch-check.js   # 校速后节目音高收敛（物理正确性）
node verify/edge-cases.js    # 换频区间偏宽/偏窄/贴边、多采样率
node verify/e2e-wav.js       # 真实 WAV 文件端到端
```
