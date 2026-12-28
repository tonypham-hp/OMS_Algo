import { useQueryClient } from '@tanstack/react-query'
import type { RowSelectionState, Updater } from '@tanstack/react-table'
import { useCallback, useMemo, useState } from 'react'
import { executeBulkPlan, planBulkEdit, type BulkChange } from '@/algo/bulk'
import type { AlgoAction } from '@/algo/controls'
import { buildAlgoRows } from '@/algo/rows'
import { DEFAULT_ALGO_THRESHOLDS } from '@/algo/thresholds'
import { EmptyState, ErrorState, LoadingState } from '@/components/states'
import { useAlgoOverview } from '@/hooks/useOrders'
import { useMarketStore } from '@/store/market.store'
import { AlgoBlotter } from './AlgoBlotter'
import { AlgoProgressChart } from './AlgoProgressChart'
import { BulkToolbar } from './BulkToolbar'
import { ExceptionQueue } from './ExceptionQueue'
import { runAlgoOp } from './runOp'

// Giám sát lệnh thuật toán (Đợt 14): blotter cha-con, tiến độ so với lịch, hàng đợi ngoại lệ, Tạm dừng/Tiếp tục/Kết thúc
// sớm và sửa hàng loạt. Toàn bộ tính toán nằm ở src/algo (hàm thuần); trang chỉ ghép dữ liệu và hiển thị.

const CHANGE_OF: Record<AlgoAction, BulkChange> = { PAUSE: { kind: 'PAUSE' }, RESUME: { kind: 'RESUME' }, TERMINATE: { kind: 'TERMINATE' } }

export default function AlgoMonitor() {
  const overview = useAlgoOverview()
  const queryClient = useQueryClient()
  const simSeconds = useMarketStore((state) => state.sim_seconds)
  const [rowSelection, setRowSelection] = useState<RowSelectionState>({})
  const [focusId, setFocusId] = useState<string | null>(null)
  const [confirmingId, setConfirmingId] = useState<string | null>(null)
  const [busyIds, setBusyIds] = useState<ReadonlySet<string>>(new Set())
  const [notice, setNotice] = useState<string | null>(null)

  const rows = useMemo(
    () => (overview.data ? buildAlgoRows(overview.data, simSeconds, DEFAULT_ALGO_THRESHOLDS) : []),
    [overview.data, simSeconds],
  )
  const targets = useMemo(
    () => rows.map((row) => ({ id: row.id, strategy_type: row.order.strategy_type, status: row.order.status, maxPct: row.spec?.maxPct ?? null })),
    [rows],
  )
  const selectedIds = useMemo(() => Object.keys(rowSelection).filter((id) => rowSelection[id] && rows.some((row) => row.id === id)), [rowSelection, rows])
  // Lệnh đang xem biểu đồ: lệnh được chọn, nếu không thì lệnh có ngoại lệ đầu tiên, nếu không thì lệnh đầu danh sách.
  const focusRow = rows.find((row) => row.id === focusId) ?? rows.find((row) => row.exceptions.length > 0) ?? rows[0] ?? null
  const marketVolume = overview.data?.find((item) => item.order.parent_order_id === focusRow?.id)?.market_volume ?? null

  const run = useCallback(
    async (ids: string[], change: BulkChange) => {
      const plan = planBulkEdit(targets, ids, change)
      if (plan.error) {
        setNotice(plan.error)
        return
      }
      setBusyIds(new Set(plan.ops.map((op) => op.id)))
      const result = await executeBulkPlan(plan, runAlgoOp)
      setBusyIds(new Set())
      await queryClient.invalidateQueries({ queryKey: ['orders'] })
      const parts = [`Đã áp dụng cho ${result.done.length} lệnh`]
      if (plan.skipped.length > 0) parts.push(`bỏ qua ${plan.skipped.length} (${plan.skipped.map((item) => `${item.id}: ${item.reason}`).join('; ')})`)
      if (result.failed.length > 0) parts.push(`lỗi ${result.failed.length} (${result.failed.map((item) => `${item.id}: ${item.message}`).join('; ')})`)
      setNotice(parts.join(', ') + '.')
    },
    [targets, queryClient],
  )

  const onAction = useCallback(
    (orderId: string, action: AlgoAction) => {
      // Kết thúc sớm không hoàn tác được: bấm lần đầu chỉ xin xác nhận.
      if (action === 'TERMINATE' && confirmingId !== orderId) {
        setConfirmingId(orderId)
        return
      }
      setConfirmingId(null)
      void run([orderId], CHANGE_OF[action])
    },
    [confirmingId, run],
  )

  const onSelectionChange = (updater: Updater<RowSelectionState>) => setRowSelection(updater)

  if (overview.isLoading) return <LoadingState />
  if (overview.isError) return <ErrorState message="Không tải được danh sách lệnh thuật toán." onRetry={() => void overview.refetch()} />

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-lg font-semibold">Giám sát lệnh thuật toán</h1>
        <p className="text-muted-foreground text-sm">
          TWAP, VWAP, POV: so tiến độ khớp thực tế với lịch kỳ vọng, xem lệnh con sinh ra theo lịch, xử lý lệnh lệch hoặc lỗi, và
          điều khiển cả nhóm lệnh cùng lúc.
        </p>
      </div>

      {rows.length === 0 ? (
        <EmptyState title="Chưa có lệnh thuật toán." description="Đặt lệnh TWAP, VWAP hoặc POV ở màn Đặt lệnh để theo dõi tại đây." />
      ) : (
        <>
          <ExceptionQueue rows={rows} focusId={focusRow?.id ?? null} onFocus={setFocusId} />

          <section aria-label="Danh sách lệnh thuật toán" className="flex flex-col gap-2">
            <h2 className="text-sm font-semibold">Lệnh thuật toán ({rows.length})</h2>
            <BulkToolbar selectedCount={selectedIds.length} busy={busyIds.size > 0} onApply={(change) => void run(selectedIds, change)} />
            {notice && (
              <p role="status" className="text-sm" data-testid="algo-notice">
                {notice}
              </p>
            )}
            <AlgoBlotter
              rows={rows}
              rowSelection={rowSelection}
              onRowSelectionChange={onSelectionChange}
              focusId={focusRow?.id ?? null}
              onFocus={setFocusId}
              onAction={onAction}
              confirmingId={confirmingId}
              busyIds={busyIds}
            />
          </section>

          {focusRow && (
            <section aria-label="Biểu đồ tiến độ" className="flex flex-col gap-2">
              <h2 className="text-sm font-semibold">
                Tiến độ lệnh {focusRow.id} · {focusRow.order.symbol} · {focusRow.order.strategy_type}
              </h2>
              <AlgoProgressChart row={focusRow} marketVolume={marketVolume} />
            </section>
          )}
        </>
      )}
    </div>
  )
}
