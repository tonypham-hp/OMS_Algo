// Logic kéo đường giá để sửa lệnh (hàm thuần, Đợt 11B). Quy đổi tọa độ → giá bám bước giá, kiểm biên độ, kiểm luật
// có cho sửa, và tính dời khoảng cho Bracket/OCO. Phần DOM/kéo chuột ở OrderLineHandles.tsx.
import { formatNumber } from '@/lib/format'
import { getTickSize, roundToTick, stepPrice } from '@/rules/price'
import type { RulePack, SecType } from '@/rules/types'
import { getAllowedActions, type ActionAvailability } from '@/utils/orderActions'
import type { ParentOrder, SessionCode, SymbolPhase } from '@/types'
import type { PriceBand } from './useChart'

/** Giá thô (từ tọa độ chuột) → bám bước giá gần nhất (hòa thì về mức dưới). */
export function roundDraftPrice(raw: number, secType: SecType, rules: RulePack): number {
  const down = roundToTick(raw, 'down', secType, rules)
  const up = roundToTick(raw, 'up', secType, rules)
  return raw - down <= up - raw ? down : up
}

/** Dịch `steps` bước giá (mũi tên lên/xuống). */
export function nudgePrice(price: number, steps: number, secType: SecType, rules: RulePack): number {
  return stepPrice(price, steps, secType, rules)
}

export function isWithinBand(price: number, band: PriceBand | null): boolean {
  if (!band) return true
  return price >= band.floor && price <= band.ceiling
}

/** Lý do chặn khi giá ngoài biên; null khi trong biên. */
export function bandBlockReason(price: number, band: PriceBand | null): string | null {
  if (!band) return null
  if (price > band.ceiling) return `Giá ${formatNumber(price)} vượt trần ${formatNumber(band.ceiling)}`
  if (price < band.floor) return `Giá ${formatNumber(price)} dưới sàn ${formatNumber(band.floor)}`
  return null
}

/**
 * Lệnh có được kéo sửa giá không: dựa trạng thái + khóa phiên (getAllowedActions, Đợt 8), còn phần chưa khớp, và
 * có giá giới hạn để kéo.
 */
export function canAmendByDrag(
  order: ParentOrder,
  session: SessionCode,
  rules: RulePack,
  phase?: SymbolPhase,
): ActionAvailability {
  const edit = getAllowedActions(order.status, session, order.reason_code, rules, phase).edit
  if (!edit.allowed) return edit
  if (order.total_qty - order.executed_qty <= 0) return { allowed: false, reason: 'Lệnh đã khớp hết, không còn phần để sửa' }
  if (order.limit_price === null) return { allowed: false, reason: 'Lệnh không có giá giới hạn để kéo' }
  return { allowed: true }
}

export type BracketLeg = 'entry' | 'tp' | 'sl'

export interface BracketPrices {
  entry: number
  tp?: number
  sl?: number
}

/**
 * Kéo một chân Bracket/OCO. Kéo chân gốc (entry) thì chốt lời và cắt lỗ dời theo cùng khoảng; kéo riêng TP/SL chỉ đổi
 * khoảng của chân đó. Giá đã bám bước giá trước khi gọi. (Hàm thuần — API sửa tham số TP/SL là khoảng trống backend.)
 */
export function bracketDrag(current: BracketPrices, leg: BracketLeg, newPrice: number): BracketPrices {
  if (leg === 'entry') {
    const delta = newPrice - current.entry
    return {
      entry: newPrice,
      tp: current.tp === undefined ? undefined : current.tp + delta,
      sl: current.sl === undefined ? undefined : current.sl + delta,
    }
  }
  if (leg === 'tp') return { ...current, tp: newPrice }
  return { ...current, sl: newPrice }
}

/** Số bước giá giữa hai giá (dấu theo chiều), để hiện "đã dời N bước" khi kéo. */
export function tickDistance(from: number, to: number, secType: SecType, rules: RulePack): number {
  if (from === to) return 0
  let steps = 0
  let price = from
  const direction = to > from ? 1 : -1
  // Chặn vòng lặp vô hạn nếu giá lệch bước; dừng khi vượt qua đích.
  while ((direction > 0 ? price < to : price > to) && Math.abs(steps) < 10_000) {
    price += direction * getTickSize(direction > 0 ? price : price - 1, secType, rules)
    steps += direction
  }
  return steps
}
