import { useMemo } from 'react'
import { useUiStore } from '@/store/ui.store'
import { useSymbolScope } from '@/workspace/symbolScope'
import { useWorkspaceActions } from '@/workspace/workspaceContext'
import { isStressSymbol } from '@/market/stressFeed'

export type Side = 'BUY' | 'SELL'

export interface BoardActions {
  selectedSymbol: string
  onSelect: (symbol: string) => void
  onPickPrice: (symbol: string, price: number, side: Side) => void
  onOpenTicket: (symbol: string, side?: Side) => void
  onOpenBook?: (symbol: string) => void
  /** Trong Bàn làm việc phím B/S do phím tắt của bàn làm việc xử lý (theo nhóm liên kết). */
  tradeKeys: boolean
}

/**
 * Thao tác của bảng giá theo nơi đặt bảng (Đợt 11A, mục 7):
 * - Bàn làm việc: mã đi theo nhóm liên kết; bấm giá / B / S mở Phiếu lệnh cùng nhóm; Enter mở Sổ lệnh 3 mức cùng nhóm.
 * - Ngoài Bàn làm việc (màn Bảng giá, Đặt lệnh): ui.store; `showTicket` / `showBook` do màn cung cấp.
 * Không thao tác nào gửi lệnh: chỉ điền phiếu, người dùng vẫn bấm Đặt lệnh rồi Xác nhận.
 * Mã giả của chế độ tải (benchmark) không đặt lệnh được: bỏ qua thao tác đặt lệnh.
 */
export function useBoardActions(options: { showTicket?: () => void; showBook?: (symbol: string) => void } = {}): BoardActions {
  const scope = useSymbolScope()
  const workspace = useWorkspaceActions()
  const requestSide = useUiStore((state) => state.requestSide)
  const { showTicket, showBook } = options

  return useMemo<BoardActions>(() => {
    const { setSymbol, pickPrice } = scope
    if (workspace) {
      return {
        selectedSymbol: scope.symbol,
        onSelect: setSymbol,
        onPickPrice: (symbol, price, side) => {
          if (isStressSymbol(symbol)) return
          setSymbol(symbol)
          workspace.openTicket(side)
          // Phiếu cùng nhóm có thể vừa được mở thêm: điền giá sau khi panel đã dựng (phiếu bỏ qua lần bấm có trước khi mở).
          requestAnimationFrame(() => requestAnimationFrame(() => pickPrice(price)))
        },
        onOpenTicket: (symbol, side) => {
          if (isStressSymbol(symbol)) return
          setSymbol(symbol)
          workspace.openTicket(side)
        },
        onOpenBook: (symbol) => {
          setSymbol(symbol)
          workspace.showPanel('depth')
        },
        tradeKeys: false,
      }
    }
    return {
      selectedSymbol: scope.symbol,
      onSelect: setSymbol,
      onPickPrice: (symbol, price, side) => {
        if (isStressSymbol(symbol)) return
        setSymbol(symbol)
        requestSide(side)
        pickPrice(price)
        showTicket?.()
      },
      onOpenTicket: (symbol, side) => {
        if (isStressSymbol(symbol)) return
        setSymbol(symbol)
        if (side) requestSide(side)
        showTicket?.()
      },
      onOpenBook: showBook
        ? (symbol) => {
            setSymbol(symbol)
            showBook(symbol)
          }
        : undefined,
      tradeKeys: true,
    }
  }, [scope, workspace, requestSide, showTicket, showBook])
}
