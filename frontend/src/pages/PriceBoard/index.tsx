import '@/styles/board.css'
import { useShallow } from 'zustand/react/shallow'
import { PriceBoardGrid } from '@/board/PriceBoardGrid'
import { useMarketStore } from '@/store/market.store'
import { useUiStore } from '@/store/ui.store'

/**
 * Màn Bảng giá (Đợt 11A): bảng giá chứng khoán VN đầy đủ cột (giá tham chiếu, 3 mức mua/bán, khớp lệnh, NN, room),
 * dựng trên AG Grid Community. Mã đang chọn dùng chung với màn Đặt lệnh (ui.store).
 */
export default function PriceBoardPage() {
  const symbols = useMarketStore(useShallow((state) => [...state.quotes, ...state.extra_quotes].map((quote) => quote.symbol)))
  const selected = useUiStore((state) => state.selectedSymbol)
  const setSymbol = useUiStore((state) => state.setSelectedSymbol)
  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-xl font-semibold">Bảng giá</h1>
      <PriceBoardGrid
        className="bp-grid h-[calc(100vh-11rem)] min-h-80"
        symbols={symbols}
        label="Bảng giá"
        selectedSymbol={selected}
        onSelect={setSymbol}
      />
    </div>
  )
}
