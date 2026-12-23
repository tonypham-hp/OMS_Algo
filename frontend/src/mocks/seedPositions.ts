import type { DemoUser, Position } from '@/types'
import { canSeeAccount } from './access'

/** Vị thế mẫu của các tài khoản demo. Giá vốn có số lẻ (bình quân nhiều lần mua) để thấy việc làm tròn theo bước giá. */
export const SEED_POSITIONS: readonly Position[] = [
  { account_no: '058C123456', symbol: 'FPT', qty: 2_000, avg_cost: 100_000 },
  { account_no: '058C123456', symbol: 'MWG', qty: 3_000, avg_cost: 58_735.5 },
  { account_no: '058C123456', symbol: 'HPG', qty: 10_000, avg_cost: 24_812.4 },
  { account_no: '058C234567', symbol: 'VCB', qty: 1_500, avg_cost: 63_250 },
  { account_no: '058C234567', symbol: 'ACB', qty: 8_000, avg_cost: 9_876.5 },
  { account_no: '058C345678', symbol: 'VNM', qty: 4_000, avg_cost: 66_120.75 },
  { account_no: '058C999999', symbol: 'SSI', qty: 5_000, avg_cost: 27_340 },
]

/** Vị thế người dùng được thấy: theo tài khoản của họ (vận hành thấy tất cả). */
export function positionsForUser(user: DemoUser): Position[] {
  return SEED_POSITIONS.filter((position) => canSeeAccount(user, position.account_no)).map((position) => ({ ...position }))
}
