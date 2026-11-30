import { Eye, EyeOff } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Button } from '@/components/ui/button'
import { useAppearanceStore } from '@/store/appearance.store'
import { selectQuote, useMarketStore } from '@/store/market.store'
import { createAnnouncer } from './announcer'

/**
 * Nút "Theo dõi mã này" và vùng đọc aria-live="polite" cho ĐÚNG một mã (tối đa một câu mỗi 5 giây).
 * Bảng giá không có vùng aria-live nào khác. Phím W trên dòng đang chọn bật/tắt.
 */
export function WatchAnnouncer({
  symbol,
  watching,
  onToggle,
}: {
  /** Mã đang chọn (đích của nút). */
  symbol: string | null
  /** Mã đang được theo dõi; null: tắt. */
  watching: string | null
  onToggle: () => void
}) {
  const unit = useAppearanceStore((state) => state.settings.boardPriceUnit)
  const [text, setText] = useState('')

  useEffect(() => {
    if (!watching) return
    const read = createAnnouncer()
    const say = () => {
      const message = read(selectQuote(useMarketStore.getState(), watching), Date.now(), unit)
      if (message) setText(message)
    }
    // Bật theo dõi: đọc ngay giá hiện tại (sau lần vẽ này), rồi mỗi lần giá đổi (có giới hạn tần suất).
    const first = setTimeout(say, 0)
    const unsubscribe = useMarketStore.subscribe(say)
    return () => {
      clearTimeout(first)
      unsubscribe()
    }
  }, [watching, unit])

  const active = watching !== null && watching === symbol
  return (
    <>
      <Button
        variant={watching ? 'secondary' : 'outline'}
        size="sm"
        aria-pressed={active}
        disabled={!symbol}
        onClick={onToggle}
        data-testid="board-watch-button"
        title="Đọc thay đổi giá của mã này cho trình đọc màn hình (tối đa một lần mỗi 5 giây). Phím W."
      >
        {active ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
        {active ? `Ngừng theo dõi ${symbol}` : `Theo dõi ${symbol ?? 'mã'}`}
      </Button>
      <div role="status" aria-live="polite" aria-atomic="true" className="sr-only" data-testid="board-watch-live">
        {watching ? text : ''}
      </div>
    </>
  )
}
