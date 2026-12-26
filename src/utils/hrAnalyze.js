/**
 * 心率采样分析（纯逻辑，无 @system.* 依赖，Node 可直接单测）。
 *
 * 逻辑移植自 Smart Box「健康」页的分析模型：
 *   - 基础统计：采样数 / 平均 / 最低 / 最高 / 极差
 *   - 文字结论：按平均心率分低/正常/偏高，按极差分稳定/有波动/波动大
 *   - 异常值：Tukey IQR 规则（Q1 - 1.5·IQR, Q3 + 1.5·IQR 之外判为异常）
 *   - 末尾附固定健康建议
 * 全部是确定性函数：传入采样数组即可得到展示文案，页面只负责取数与渲染。
 */

const ADVICE =
  '一般建议：\n' +
  '在相同条件下测量（如晨起静息时）以获得可比数据\n' +
  '持续观察趋势比单个数值更重要\n' +
  '若心率长期异常并伴随不适，请及时就医\n' +
  '规律运动有助于心血管健康\n'

function num(v) {
  const n = Number(v)
  return isFinite(n) && n > 0 ? n : 0
}

/** 有效采样（>0 的数值） */
export function cleanSamples(samples) {
  const out = []
  if (!samples || !samples.length) return out
  for (let i = 0; i < samples.length; i++) {
    const v = num(samples[i])
    if (v > 0) out.push(v)
  }
  return out
}

/** 线性插值分位数（p ∈ [0,1]，arr 为升序数组） */
export function percentile(sorted, p) {
  const n = sorted.length
  if (!n) return 0
  if (n === 1) return sorted[0]
  const pos = (n - 1) * p
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  if (lo === hi) return sorted[lo]
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo)
}

/** 基础统计；空数组返回全 0 */
export function stats(samples) {
  const arr = cleanSamples(samples)
  const n = arr.length
  if (!n) return { count: 0, average: 0, min: 0, max: 0, spread: 0 }
  let sum = 0
  let min = arr[0]
  let max = arr[0]
  for (let i = 0; i < n; i++) {
    const v = arr[i]
    sum += v
    if (v < min) min = v
    if (v > max) max = v
  }
  return { count: n, average: sum / n, min, max, spread: max - min }
}

/** 异常值边界（Tukey IQR）：样本不足 4 个时不做异常判定 */
export function outlierBounds(samples) {
  const arr = cleanSamples(samples)
  if (arr.length < 4) return { q1: 0, q3: 0, iqr: 0, low: 0, high: 0, enabled: false }
  const sorted = arr.slice().sort((a, b) => a - b)
  const q1 = percentile(sorted, 0.25)
  const q3 = percentile(sorted, 0.75)
  const iqr = q3 - q1
  return { q1, q3, iqr, low: q1 - 1.5 * iqr, high: q3 + 1.5 * iqr, enabled: iqr > 0 }
}

/** 超出 [low, high] 的采样（保持原始顺序） */
export function outliersOf(samples) {
  const b = outlierBounds(samples)
  const out = []
  if (!b.enabled) return out
  const arr = cleanSamples(samples)
  for (let i = 0; i < arr.length; i++) {
    if (arr[i] < b.low || arr[i] > b.high) out.push(arr[i])
  }
  return out
}

/** 平均心率结论文案 */
export function averageVerdict(avg) {
  if (avg < 60) return '您的平均心率较低，这可能表明您有良好的心血管健康或经常锻炼。\n'
  if (avg <= 100) return '您的平均心率在正常范围内。\n'
  return '您的平均心率偏高，建议关注心血管健康。\n'
}

/** 极差（波动）结论文案 */
export function spreadVerdict(spread) {
  if (spread > 30) return '心率波动较大，建议在相同条件下测量以获得更一致的数据。\n'
  if (spread > 15) return '心率数据有一定波动，属正常现象。\n'
  return '心率数据稳定，身体状况较为稳定。\n'
}

/**
 * 生成分析报告。
 * @param {number[]} samples 心率采样（bpm）
 * @returns {{count:number,average:number,min:number,max:number,spread:number,outliers:number[],text:string}}
 */
export function analyze(samples) {
  const arr = cleanSamples(samples)
  const st = stats(arr)
  if (!st.count) {
    return { count: 0, average: 0, min: 0, max: 0, spread: 0, outliers: [], text: '' }
  }
  const outs = outliersOf(arr)
  let text = averageVerdict(st.average)
  text += spreadVerdict(st.spread)
  if (outs.length) {
    text += '检测到 ' + outs.length + ' 个异常值: ' + outs.join(', ') + ' bpm。\n'
  }
  text += ADVICE
  return {
    count: st.count,
    average: st.average,
    min: st.min,
    max: st.max,
    spread: st.spread,
    outliers: outs,
    text
  }
}

export default { cleanSamples, percentile, stats, outlierBounds, outliersOf, averageVerdict, spreadVerdict, analyze }
