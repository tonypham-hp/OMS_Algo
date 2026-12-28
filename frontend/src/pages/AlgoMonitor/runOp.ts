import type { BulkOp } from '@/algo/bulk'
import { ordersService } from '@/services/orders.service'

/** Thực thi một thao tác của kế hoạch sửa hàng loạt qua API (mỗi thao tác là một lời gọi như thao tác tay trên 1 lệnh). */
export function runAlgoOp(op: BulkOp) {
  const { change, id } = op
  switch (change.kind) {
    case 'PAUSE':
      return ordersService.pauseOrder(id)
    case 'RESUME':
      return ordersService.resumeOrder(id)
    case 'TERMINATE':
      return ordersService.cancelOrder(id)
    case 'SET_POV':
      return ordersService.updateAlgoParameters(id, { participation_pct: change.participationPct, max_pct: change.maxPct })
  }
}
