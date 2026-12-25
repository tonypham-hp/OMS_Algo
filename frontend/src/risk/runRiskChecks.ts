// Hàm tổng hợp: chạy tất cả luật rủi ro cho một lệnh mới. Là lớp kiểm tra BỔ SUNG, chạy sau các kiểm tra hợp lệ
// của lệnh (src/rules/, orderSchema) và trước khi cho gửi; không thay thế chúng.
import {
  checkBuyingPower,
  checkMaxOpenOrdersPerAccount,
  checkMaxOpenOrdersPerSymbol,
  checkMaxOrderValue,
  checkMaxSymbolQty,
  checkPositionConcentration,
  orderValue,
} from './rules'
import type { RiskCheckResult, RiskContext, RiskOpenOrder, RiskOrder, RiskReport } from './types'

type RiskRule = (order: RiskOrder, ctx: RiskContext) => RiskCheckResult

/** Thứ tự chạy cố định, cũng là thứ tự lý do hiện ra cho người dùng. */
export const RISK_RULES: readonly RiskRule[] = [
  checkMaxOrderValue,
  checkMaxSymbolQty,
  checkPositionConcentration,
  checkMaxOpenOrdersPerSymbol,
  checkMaxOpenOrdersPerAccount,
  checkBuyingPower,
]

/**
 * Chạy TUẦN TỰ mọi luật và GOM HẾT kết quả, không dừng ở luật đầu tiên không đạt. Lý do chọn cách này:
 * (1) người dùng thấy đủ mọi hạn mức đang vượt trong một lần, thay vì sửa một lỗi rồi gặp lỗi kế tiếp khi gửi lại;
 * (2) cảnh báo mềm của các luật sau luật không đạt vẫn cần hiện ra; (3) các luật thuần và rẻ nên chạy hết không tốn gì.
 * Chỉ cần MỘT luật không đạt là `blocked`. Cảnh báo mềm không chặn.
 */
export function runRiskChecks(order: RiskOrder, ctx: RiskContext): RiskReport {
  const results = RISK_RULES.map((rule) => rule(order, ctx))
  const failures = results.flatMap((result) => (result.status === 'fail' && result.violation ? [result.violation] : []))
  const warnings = results.flatMap((result) => (result.status === 'warn' && result.violation ? [result.violation] : []))
  return { blocked: failures.length > 0, results, failures, warnings }
}

/** Biến lệnh đã được chấp nhận thành "lệnh đang mở ảo" để các chân sau của rổ cộng dồn vào. */
function asOpenOrder(order: RiskOrder): RiskOpenOrder {
  return { account_no: order.account_no, symbol: order.symbol, side: order.side, total_qty: order.qty, executed_qty: 0, limit_price: order.price, status: 'ACTIVE' }
}

export interface BasketRiskReport {
  /** Có chân nào không đạt: không gửi cả rổ (rổ gửi một lần, nên chặn từ đầu thay vì gửi dở). */
  blocked: boolean
  /** Một báo cáo cho mỗi chân, theo đúng thứ tự đầu vào. */
  legs: RiskReport[]
  /** Tổng giá trị các chân (chưa trừ chân không đạt). */
  totalValue: number
}

/**
 * Kiểm tra một rổ: mỗi chân đi qua `runRiskChecks`, và các chân đã đạt được cộng dồn vào lệnh đang mở của các chân
 * sau, nên hạn mức khối lượng, số lệnh, tập trung và sức mua tính cho cả rổ chứ không riêng từng chân.
 * Chân không đạt không cộng dồn để không che mất lỗi thật của các chân sau.
 */
export function runBasketRiskChecks(orders: readonly RiskOrder[], ctx: RiskContext): BasketRiskReport {
  let openOrders = ctx.openOrders
  const legs: RiskReport[] = []
  for (const order of orders) {
    const report = runRiskChecks(order, { ...ctx, openOrders })
    legs.push(report)
    if (!report.blocked) openOrders = [...openOrders, asOpenOrder(order)]
  }
  return {
    blocked: legs.some((leg) => leg.blocked),
    legs,
    totalValue: orders.reduce((sum, order) => sum + orderValue(order), 0),
  }
}

/**
 * Mức đang dùng của một mã/tài khoản, không có lệnh mới (lệnh thăm dò KL 0, chiều MUA), cho khu "tình trạng hạn mức".
 * `price` là giá của mã; thiếu thì lấy giá khớp gần nhất trong ngữ cảnh.
 */
export function measureRiskUsage(accountNo: string, symbol: string, ctx: RiskContext): RiskCheckResult[] {
  const probe: RiskOrder = { account_no: accountNo, symbol, side: 'BUY', qty: 0, price: ctx.prices[symbol] ?? 0 }
  return runRiskChecks(probe, ctx).results
}
