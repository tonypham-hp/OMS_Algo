import { useCallback } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { PriceBoardGrid } from '@/board/PriceBoardGrid'
import { useBoardActions } from '@/board/useBoardActions'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { VN30_MEMBERS } from '@/rules/indexes'
import { useMarketStore } from '@/store/market.store'

/** Đưa focus vào ô Khối lượng của phiếu lệnh trên cùng màn (B/S, bấm đúp dòng). */
function focusTicketQuantity() {
  requestAnimationFrame(() => document.querySelector<HTMLElement>('#total_qty')?.focus())
}

/**
 * Bảng giá thu gọn (Đợt 11A: chế độ thu gọn của cùng component Bảng giá, thay bảng VN30 cũ). Dùng ở màn Đặt lệnh và
 * panel Danh mục theo dõi của Bàn làm việc: mọi mã đang có giá (VN30 trước), cột Mã · TC · Trần · Sàn · Mua 1 · Giá ·
 * +/− · % · Bán 1 · Tổng KL. Bấm Mua 1 / Bán 1 điền giá vào phiếu, mũi tên + B/S / Enter như bảng đầy đủ.
 */
export function PriceBoardTable() {
  // Mã thật của bộ giả lập (không gồm mã giả của chế độ tải), VN30 lên trước.
  const symbols = useMarketStore(
    useShallow((state) => {
      const all = state.quotes.map((quote) => quote.symbol)
      return [...VN30_MEMBERS.filter((symbol) => all.includes(symbol)), ...all.filter((symbol) => !VN30_MEMBERS.includes(symbol))]
    }),
  )
  const showTicket = useCallback(() => focusTicketQuantity(), [])
  const actions = useBoardActions({ showTicket })
  return (
    <PriceBoardGrid
      compact
      symbols={symbols}
      label="Bảng giá thu gọn"
      selectedSymbol={actions.selectedSymbol}
      onSelect={actions.onSelect}
      onPickPrice={actions.onPickPrice}
      onOpenTicket={actions.onOpenTicket}
      onOpenBook={actions.onOpenBook}
      tradeKeys={actions.tradeKeys}
    />
  )
}

export function PriceBoard() {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Bảng giá VN30</CardTitle>
      </CardHeader>
      <CardContent>
        <PriceBoardTable />
      </CardContent>
    </Card>
  )
}
