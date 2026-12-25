// Hạn mức rủi ro mặc định, CỐ ĐỊNH TẠM THỜI (Đợt 13.1 + 13.2). Màn cấu hình hạn mức và phân quyền làm ở Đợt 13.4;
// đến lúc đó chỉ cần thay nguồn của `useRiskContext`, không sửa logic trong src/risk/.
// Số dưới đây là dữ liệu mẫu của bản demo, không phải số liệu thật của tài khoản nào.
import type { RiskLimits } from './types'

export const DEFAULT_RISK_LIMITS: RiskLimits = {
  maxOrderValue: 50_000_000_000,
  maxQtyPerSymbol: 300_000,
  maxConcentrationPct: 50,
  maxOpenOrdersPerSymbol: 20,
  maxOpenOrdersPerAccount: 100,
  warnRatio: 0.8,
}

/** Tiền khả dụng mẫu của một tài khoản (chưa có dịch vụ số dư). Đơn vị: đồng. */
export const DEMO_AVAILABLE_CASH = 100_000_000_000

/** Tiền khả dụng của tài khoản. Mọi tài khoản demo dùng chung một mức mẫu cho tới khi có dữ liệu số dư. */
export function availableCashFor(accountNo: string): number {
  void accountNo
  return DEMO_AVAILABLE_CASH
}
