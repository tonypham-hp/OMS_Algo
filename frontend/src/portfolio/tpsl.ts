// TP/SL theo giá vốn trung bình (Đợt 12.5): hàm thuần, tách khỏi UI. Mức giá tính từ giá vốn, rồi biểu diễn bằng
// ConditionGroup của src/conditions/ (không có bộ tính điều kiện riêng): TP là PRICE >= mức TP, SL là PRICE <= mức SL.
import { evaluateSingle } from '@/conditions/evaluate'
import type { Condition, ConditionGroup, ConditionSnapshot } from '@/conditions/types'
import { isValidTick, roundToTick } from '@/rules/price'
import type { RulePack, SecType } from '@/rules/types'
import type { Position } from '@/types'

/** PCT: % so với giá vốn. PRICE: giá tuyệt đối. */
export type TpSlMode = 'PCT' | 'PRICE'

export interface TpSlLeg {
  mode: TpSlMode
  /** PCT: TP là % lãi (vd 15), SL là % lỗ (vd 7), cả hai nhập số dương. PRICE: giá đồng. */
  value: number
}

export interface TpSlConfig {
  tp: TpSlLeg | null
  sl: TpSlLeg | null
}

export interface TpSlPrices {
  tp: number | null
  sl: number | null
}

export interface TpSlFieldError {
  field: 'tp' | 'sl'
  message: string
}

/** Bỏ nhiễu số thực (100000 × 0,93 = 93000,00000000001) trước khi làm tròn lên theo bước giá. */
const settle = (value: number) => Math.round(value * 1e6) / 1e6

/**
 * Mức giá TP/SL từ giá vốn. Theo %: TP = giá vốn × (1 + %) và SL = giá vốn × (1 − %), cả hai làm tròn LÊN theo bước giá
 * của mức giá đó để giữ cam kết: lãi không thấp hơn % chốt lời, lỗ không vượt % cắt lỗ. Theo giá: dùng nguyên giá nhập.
 */
export function computeTpSlPrices(avgCost: number, config: TpSlConfig, secType: SecType, rules: RulePack): TpSlPrices {
  const price = (leg: TpSlLeg | null, direction: 1 | -1): number | null => {
    if (!leg) return null
    if (leg.mode === 'PRICE') return leg.value
    return roundToTick(settle(avgCost * (1 + (direction * leg.value) / 100)), 'up', secType, rules)
  }
  return { tp: price(config.tp, 1), sl: price(config.sl, -1) }
}

/** Kiểm cấu hình: có ít nhất một chân, % hợp lý, giá tuyệt đối đúng bước giá và đúng phía so với giá vốn. */
export function validateTpSlConfig(avgCost: number, config: TpSlConfig, secType: SecType, rules: RulePack): TpSlFieldError[] {
  const errors: TpSlFieldError[] = []
  if (!config.tp && !config.sl) return [{ field: 'tp', message: 'Nhập ít nhất một mức chốt lời hoặc cắt lỗ' }]
  const { tp, sl } = config
  if (tp) {
    if (!Number.isFinite(tp.value) || tp.value <= 0) {
      errors.push({ field: 'tp', message: tp.mode === 'PCT' ? '% chốt lời phải lớn hơn 0' : 'Giá chốt lời phải lớn hơn 0' })
    } else if (tp.mode === 'PRICE') {
      if (tp.value <= avgCost) errors.push({ field: 'tp', message: 'Giá chốt lời phải cao hơn giá vốn' })
      else if (!isValidTick(tp.value, secType, rules)) errors.push({ field: 'tp', message: 'Giá chốt lời không đúng bước giá' })
    }
  }
  if (sl) {
    if (!Number.isFinite(sl.value) || sl.value <= 0) {
      errors.push({ field: 'sl', message: sl.mode === 'PCT' ? '% cắt lỗ phải lớn hơn 0' : 'Giá cắt lỗ phải lớn hơn 0' })
    } else if (sl.mode === 'PCT') {
      if (sl.value >= 100) errors.push({ field: 'sl', message: '% cắt lỗ phải nhỏ hơn 100' })
    } else if (sl.value >= avgCost) {
      errors.push({ field: 'sl', message: 'Giá cắt lỗ phải thấp hơn giá vốn' })
    } else if (!isValidTick(sl.value, secType, rules)) {
      errors.push({ field: 'sl', message: 'Giá cắt lỗ không đúng bước giá' })
    }
  }
  return errors
}

/** Nhóm điều kiện của một chân TP (giá lên tới mức TP) hoặc SL (giá xuống tới mức SL). Chỉ báo, không tự gửi lệnh. */
function legGroup(position: Pick<Position, 'account_no' | 'symbol'>, leg: 'tp' | 'sl', price: number): ConditionGroup {
  const id = `tpsl-${leg}-${position.account_no}-${position.symbol}`
  const condition: Condition = { id, kind: 'PRICE', symbol: position.symbol, operator: leg === 'tp' ? 'GTE' : 'LTE', value: price }
  return { id, conditions: [condition], action: 'NOTIFY', fired: false }
}

export function buildTpSlGroups(position: Pick<Position, 'account_no' | 'symbol'>, prices: TpSlPrices): ConditionGroup[] {
  const groups: ConditionGroup[] = []
  if (prices.tp !== null) groups.push(legGroup(position, 'tp', prices.tp))
  if (prices.sl !== null) groups.push(legGroup(position, 'sl', prices.sl))
  return groups
}

export interface TpSlLegView {
  /** Mức giá đã tính ra. */
  price: number
  /** Khoảng còn lại tới ngưỡng, đồng (≥ 0). TP: giá cần tăng thêm. SL: giá được phép giảm thêm. */
  remaining: number
  /** Khoảng còn lại theo % giá hiện tại. */
  remainingPct: number
  /** Giá hiện tại đã chạm hoặc vượt ngưỡng. */
  hit: boolean
}

export interface TpSlView {
  avgCost: number
  lastPrice: number
  /** Lãi/lỗ so với giá vốn, %. */
  pnlPct: number
  tp: TpSlLegView | null
  sl: TpSlLegView | null
}

function snapshotOf(symbol: string, lastPrice: number): ConditionSnapshot {
  return { symbol, lastPrice, prevClose: lastPrice, volume: 0, secondsOfDay: 0 }
}

/**
 * Bảng vị thế một dòng: giá vốn, lãi/lỗ, mức TP/SL đã tính, khoảng còn lại tới từng ngưỡng.
 * "Đã chạm" lấy từ `evaluateSingle` của model điều kiện chung (không xét phiên, chỉ so giá).
 */
export function evaluateTpSl(
  position: Pick<Position, 'account_no' | 'symbol' | 'avg_cost'>,
  config: TpSlConfig,
  lastPrice: number,
  secType: SecType,
  rules: RulePack,
): TpSlView {
  const prices = computeTpSlPrices(position.avg_cost, config, secType, rules)
  const snap = snapshotOf(position.symbol, lastPrice)
  const hitOf = (leg: 'tp' | 'sl', price: number) => evaluateSingle(legGroup(position, leg, price).conditions[0], snap)
  const view = (leg: 'tp' | 'sl', price: number | null): TpSlLegView | null => {
    if (price === null) return null
    const hit = hitOf(leg, price)
    const remaining = hit ? 0 : Math.abs(price - lastPrice)
    return { price, remaining, remainingPct: lastPrice > 0 ? (remaining / lastPrice) * 100 : 0, hit }
  }
  return {
    avgCost: position.avg_cost,
    lastPrice,
    pnlPct: position.avg_cost > 0 ? ((lastPrice - position.avg_cost) / position.avg_cost) * 100 : 0,
    tp: view('tp', prices.tp),
    sl: view('sl', prices.sl),
  }
}
