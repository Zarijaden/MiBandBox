/**
 * 「剩余时间」页展示值内核。
 *
 * 纯逻辑：只算值，不碰 ViewModel / 定时器 / @system.*，Node 可直接 import 单测
 * （tools/test-time-remain.mjs）。倒计时口径统一走传入的 time 工具（运行期是
 * g.time 全局单例、单测是 src/utils/time.js），不另立第二套实现。
 *
 * 刷新策略：页面只按「字段值是否变化」决定写不写，绝不按时间单位（小时/天）门控。
 * 「本小时还剩」是 MM:SS、「今天还剩」是 HH:MM:SS，每秒都在变；拿 now.getHours()
 * 当判据会让整小时内只写一次，倒计时看起来冻住（2026-12-11 反馈的问题）。
 * 慢字段（本周/今年天数与百分比）值没变就不赋，省下的重绘与按单位门控一致。
 */

/** 页面 data 里的展示字段（顺序无关，仅用于逐字段比较） */
export const FIELDS = [
  'clock',
  'minuteSec',
  'minutePercent',
  'hourText',
  'hourPercent',
  'todayText',
  'dayPercent',
  'weekDays',
  'weekPercent',
  'yearDays',
  'yearPercent',
  'dateText'
]

/** 百分比：四舍五入到整数并夹在 0..100（倒计时口径的 passed 理论上有界，夹紧防浮点越界） */
function percent(passed, total) {
  const v = Math.round((passed / total) * 100)
  if (v < 0) return 0
  return v > 100 ? 100 : v
}

/** 时分秒文本（HH:MM:SS） */
function hms(T, sec) {
  const d = T.splitDuration(sec)
  return T.pad2(d.hours) + ':' + T.pad2(d.minutes) + ':' + T.pad2(d.seconds)
}

/**
 * 分秒文本（MM:SS）。
 *
 * 不能拿 hms(remainHour).slice(3)：整点第 0 秒 remainHour=3600，格式化成 01:00:00
 * 再切掉小时位会变成 "00:00"，读起来像「本小时已结束」（随后 1 秒又跳成 59:59）。
 * 直接按分/秒分量格式化，整点那一刻显示 "60:00"，与进度条对齐且不误导。
 */
function ms(T, sec) {
  return T.pad2(Math.floor(sec / 60)) + ':' + T.pad2(sec % 60)
}

/**
 * 算出一帧的全部展示值。
 *
 * @param {Date} now 当前时刻（不传取 new Date()）
 * @param {object} T time 工具（pad2 / formatClock / splitDuration / isLeap + 各 countdown）
 * @returns {object} 与 FIELDS 同键的展示值
 */
export function snapshot(now, T) {
  const d = now || new Date()
  const remainMinute = T.countdownEndOfMinute(d)
  const remainHour = T.countdownEndOfHour(d)
  const remainDay = T.countdownToEndOfDay(d)
  const remainWeek = T.countdownEndOfWeek(d)
  const remainYear = T.countdownToEndOfYear(d)
  const weekTotal = 7 * 86400
  const dayTotal = 86400
  const yearDaysTotal = T.isLeap(d.getFullYear()) ? 366 : 365
  const yearTotal = yearDaysTotal * 86400
  const wd = T.splitDuration(remainWeek)
  const yd = T.splitDuration(remainYear)

  return {
    clock: T.formatClock(d),
    minuteSec: remainMinute,
    minutePercent: percent(60 - remainMinute, 60),
    // 本小时还剩：只显示 MM:SS（整点第 0 秒是 60:00，不显示成 00:00）
    hourText: ms(T, remainHour),
    hourPercent: percent(3600 - remainHour, 3600),
    todayText: hms(T, remainDay),
    dayPercent: percent(dayTotal - remainDay, dayTotal),
    weekDays: wd.days,
    weekPercent: percent(weekTotal - remainWeek, weekTotal),
    yearDays: yd.days,
    yearPercent: percent(yearTotal - remainYear, yearTotal),
    dateText: d.getFullYear() + '年' + (d.getMonth() + 1) + '月' + d.getDate() + '日'
  }
}

/**
 * 该字段在 prev → next 之间是否变了；prev 为 null（首次）时一律算变。
 *
 * 页面必须用 per-field 的显式赋值（this.hourText = next.hourText）而不是
 * 动态 key（this[k] = …）：Vela 对动态属性写入没有验证过的保证，全仓也无先例；
 * 所以判据放在这里（可 Node 单测），赋值留在页面里逐字段写死。
 */
export function changed(prev, next, key) {
  if (!prev) return true
  return prev[key] !== next[key]
}


/**
 * 让定宽单行时间串（如 今天还剩 HH:MM:SS）永远塞进可用宽度的字号。
 *
 * 为什么不用固定 32px：窄屏机型（band9 内容宽 154px）或系统字体字宽偏大时，
 * 8 个字符会超出文本框触发 text-overflow: ellipsis（用户反馈「今天还剩」后面变省略号）。
 * 字宽取偏保守档（数字 0.72em、冒号 0.38em，均向上取整），从 maxFont 递减试到能放下为止。
 * 纯函数，不依赖 View，Node 可直接测（tools 里已有引用此工具的测试）。
 *
 * @param {string} text 时间串（':' 按冒号算，其余按数字算）
 * @param {number} maxW 文本框内可用宽度（px）
 * @param {number} maxFont 设计字号上限（px）
 * @returns {number} 能完整放下的最大整数 px 字号（最小 1）
 */
const DIGIT_EM = 0.72
const COLON_EM = 0.38

export function fitClockFont(text, maxW, maxFont) {
  const s = String(text == null ? '' : text)
  let digits = 0
  let colons = 0
  for (let i = 0; i < s.length; i++) {
    if (s.charCodeAt(i) === 58) colons++
    else digits++
  }
  const widthAt = (f) => digits * Math.ceil(f * DIGIT_EM) + colons * Math.ceil(f * COLON_EM)
  const cap = maxFont > 0 ? Math.floor(maxFont) : 32
  const limit = maxW > 0 ? maxW : 174
  for (let f = cap; f >= 1; f--) {
    if (widthAt(f) <= limit) return f
  }
  return 1
}

export default { FIELDS, snapshot, changed, fitClockFont }
