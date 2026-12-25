// Gom dữ liệu từ ứng dụng (lệnh đang mở, vị thế, giá) thành `RiskContext` cho các hàm thuần của src/risk/.
// Đây là chỗ DUY NHẤT nối bộ kiểm tra rủi ro với store và API; Đợt 13.4 chỉ cần đổi nguồn hạn mức ở đây.
import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { useOrders } from '@/hooks/useOrders'
import { usePositions } from '@/hooks/usePositions'
import { selectQuote, useMarketStore } from '@/store/market.store'
import { availableCashFor, DEFAULT_RISK_LIMITS } from './defaultLimits'
import type { RiskContext } from './types'

/**
 * Ngữ cảnh rủi ro của một tài khoản. Trả null khi lệnh đang mở hoặc vị thế chưa tải xong: lúc đó chưa đủ dữ liệu để
 * kiểm tra nên form không chặn (engine vẫn kiểm tra khi nhận lệnh). `extraSymbols` là các mã cần giá ngoài vị thế và lệnh mở.
 */
export function useRiskContext(accountNo: string | undefined, extraSymbols: readonly string[] = []): RiskContext | null {
  const orders = useOrders().data
  const positions = usePositions().data

  const symbolsKey = useMemo(() => {
    const set = new Set<string>(extraSymbols)
    for (const order of orders ?? []) set.add(order.symbol)
    for (const position of positions ?? []) set.add(position.symbol)
    return [...set].sort().join(',')
  }, [orders, positions, extraSymbols])

  // Chỉ lấy giá của các mã cần dùng; useShallow giữ nguyên tham chiếu khi giá không đổi nên form không vẽ lại thừa.
  const prices = useMarketStore(
    useShallow((state) => {
      const result: Record<string, number> = {}
      for (const symbol of symbolsKey ? symbolsKey.split(',') : []) {
        const quote = selectQuote(state, symbol)
        if (quote) result[symbol] = quote.last_price
      }
      return result
    }),
  )

  return useMemo(() => {
    if (!accountNo || !orders || !positions) return null
    return { limits: DEFAULT_RISK_LIMITS, openOrders: orders, positions, prices, availableCash: availableCashFor(accountNo) }
  }, [accountNo, orders, positions, prices])
}
