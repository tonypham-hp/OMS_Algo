import {
  flexRender,
  getCoreRowModel,
  getExpandedRowModel,
  useReactTable,
  type ColumnDef,
  type ExpandedState,
  type OnChangeFn,
  type RowSelectionState,
} from '@tanstack/react-table'
import { useVirtualizer } from '@tanstack/react-virtual'
import { ChevronDown, ChevronRight, Pause, Play, Square } from 'lucide-react'
import { useMemo, useRef, useState } from 'react'
import { ALGO_ACTION_LABELS, algoActionAvailability, type AlgoAction } from '@/algo/controls'
import type { AlgoRow } from '@/algo/rows'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { CHILD_STATUS_STYLES, PARENT_STATUS_STYLES } from '@/config/orderStatus'
import { SIDE_LABELS } from '@/config/strategies'
import { formatNumber, formatDateTime } from '@/lib/format'
import { cn } from '@/lib/utils'
import { ProgressCell } from './ProgressCell'
import { toTree, type TreeRow } from './tree'

// Blotter lệnh cha-con (Đợt 14.2): TanStack Table lo cấu trúc cây (dòng mở rộng, chọn dòng), TanStack Virtual chỉ vẽ
// các dòng đang nhìn thấy. Lệnh cha là dòng chọn được; lệnh con sinh theo lịch hiện khi mở rộng.

/** Cột lưới dùng chung cho dòng tiêu đề và dòng dữ liệu (CSS grid, vì dòng ảo hóa được đặt tuyệt đối). */
const GRID = 'grid-cols-[2rem_2rem_minmax(8rem,1.1fr)_4.5rem_4rem_5rem_minmax(13rem,2fr)_7.5rem_10rem]'
const ROW_HEIGHT = 64

const ACTION_ICONS: Record<AlgoAction, typeof Pause> = { PAUSE: Pause, RESUME: Play, TERMINATE: Square }

interface AlgoBlotterProps {
  rows: AlgoRow[]
  rowSelection: RowSelectionState
  onRowSelectionChange: OnChangeFn<RowSelectionState>
  focusId: string | null
  onFocus: (orderId: string) => void
  onAction: (orderId: string, action: AlgoAction) => void
  /** Id lệnh đang chờ xác nhận kết thúc sớm (nút đổi thành "Xác nhận"). */
  confirmingId: string | null
  busyIds: ReadonlySet<string>
}

export function AlgoBlotter({ rows, rowSelection, onRowSelectionChange, focusId, onFocus, onAction, confirmingId, busyIds }: AlgoBlotterProps) {
  const data = useMemo(() => toTree(rows), [rows])
  const [expanded, setExpanded] = useState<ExpandedState>({})

  const columns = useMemo<ColumnDef<TreeRow>[]>(
    () => [
      {
        id: 'select',
        header: () => <span className="sr-only">Chọn</span>,
        cell: ({ row }) =>
          row.original.kind === 'parent' ? (
            <Checkbox
              checked={row.getIsSelected()}
              onCheckedChange={(value) => row.toggleSelected(value === true)}
              aria-label={`Chọn lệnh ${row.original.id}`}
              data-testid="algo-select"
            />
          ) : null,
      },
      {
        id: 'expand',
        header: () => <span className="sr-only">Mở rộng</span>,
        cell: ({ row }) =>
          row.original.kind === 'parent' && row.original.subRows.length > 0 ? (
            <button
              type="button"
              onClick={row.getToggleExpandedHandler()}
              aria-expanded={row.getIsExpanded()}
              aria-label={`${row.getIsExpanded() ? 'Thu gọn' : 'Mở'} lệnh con của ${row.original.id}`}
              className="hover:bg-muted rounded p-0.5"
              data-testid="algo-expand"
            >
              {row.getIsExpanded() ? <ChevronDown className="size-4" /> : <ChevronRight className="size-4" />}
            </button>
          ) : null,
      },
      {
        id: 'id',
        header: 'Mã lệnh',
        cell: ({ row }) => {
          const item = row.original
          if (item.kind === 'child') return <span className="text-muted-foreground pl-4 text-xs">↳ {item.child.child_order_id}</span>
          return (
            <button
              type="button"
              onClick={() => onFocus(item.id)}
              className={cn('truncate text-left font-medium underline-offset-2 hover:underline', focusId === item.id && 'text-primary')}
              aria-pressed={focusId === item.id}
              title="Xem biểu đồ tiến độ"
            >
              {item.id}
            </button>
          )
        },
      },
      {
        id: 'symbol',
        header: 'Mã CK',
        cell: ({ row }) => {
          const item = row.original
          return item.kind === 'parent' ? <span className="font-medium">{item.row.order.symbol}</span> : null
        },
      },
      {
        id: 'side',
        header: 'Mua/Bán',
        cell: ({ row }) => {
          const item = row.original
          const side = item.kind === 'parent' ? item.row.order.side : item.child.side
          return <span className={side === 'BUY' ? 'text-price-up' : 'text-price-down'}>{SIDE_LABELS[side]}</span>
        },
      },
      {
        id: 'strategy',
        header: 'Loại',
        cell: ({ row }) => {
          const item = row.original
          return item.kind === 'parent' ? item.row.order.strategy_type : <span className="text-muted-foreground text-xs">{item.child.order_type}</span>
        },
      },
      {
        id: 'progress',
        header: 'Khớp / Tiến độ so với lịch',
        cell: ({ row }) => {
          const item = row.original
          if (item.kind === 'child') {
            return (
              <span className="text-muted-foreground text-xs tabular-nums">
                {formatNumber(item.child.filled_qty)}/{formatNumber(item.child.quantity)} CP
                {item.child.price !== null && ` @ ${formatNumber(item.child.price)}`}
              </span>
            )
          }
          const behind = item.row.exceptions.find((exception) => exception.code === 'BEHIND_SCHEDULE')
          return (
            <div className="flex flex-col gap-0.5">
              <span className="text-xs tabular-nums">
                {formatNumber(item.row.order.executed_qty)}/{formatNumber(item.row.order.total_qty)} CP
              </span>
              <ProgressCell orderId={item.id} progress={item.row.progress} behindSeverity={behind?.severity} />
            </div>
          )
        },
      },
      {
        id: 'status',
        header: 'Trạng thái',
        cell: ({ row }) => {
          const item = row.original
          const style = item.kind === 'parent' ? PARENT_STATUS_STYLES[item.row.order.status] : CHILD_STATUS_STYLES[item.child.status]
          return (
            <Badge variant="secondary" className={style.className} data-testid={item.kind === 'parent' ? 'algo-status' : 'algo-child-status'}>
              {style.label}
            </Badge>
          )
        },
      },
      {
        id: 'actions',
        header: 'Thao tác',
        cell: ({ row }) => {
          const item = row.original
          if (item.kind === 'child') {
            return <span className="text-muted-foreground text-xs">{formatDateTime(item.child.created_at).slice(-8)}</span>
          }
          return (
            <div className="flex gap-1" data-demo-id={`algo-actions-${item.id}`}>
              {(['PAUSE', 'RESUME', 'TERMINATE'] as const).map((action) => {
                const availability = algoActionAvailability(item.row.order, action)
                const Icon = ACTION_ICONS[action]
                const confirming = action === 'TERMINATE' && confirmingId === item.id
                return (
                  <Button
                    key={action}
                    type="button"
                    size="icon-xs"
                    variant={confirming ? 'destructive' : 'outline'}
                    disabled={!availability.allowed || busyIds.has(item.id)}
                    title={availability.allowed ? (confirming ? 'Bấm lần nữa để xác nhận kết thúc sớm' : ALGO_ACTION_LABELS[action]) : availability.reason}
                    aria-label={`${confirming ? 'Xác nhận kết thúc sớm' : ALGO_ACTION_LABELS[action]} lệnh ${item.id}`}
                    data-testid={`algo-${action.toLowerCase()}`}
                    onClick={() => onAction(item.id, action)}
                  >
                    <Icon />
                  </Button>
                )
              })}
            </div>
          )
        },
      },
    ],
    [confirmingId, busyIds, focusId, onFocus, onAction],
  )

  // TanStack Table trả về hàm không memo hóa được: React Compiler bỏ qua component này, đây là chủ ý và an toàn (không truyền hàm đó xuống component memo).
  // eslint-disable-next-line react-hooks/incompatible-library
  const table = useReactTable({
    data,
    columns,
    getRowId: (row) => row.id,
    getSubRows: (row) => row.subRows,
    getCoreRowModel: getCoreRowModel(),
    getExpandedRowModel: getExpandedRowModel(),
    enableRowSelection: (row) => row.original.kind === 'parent',
    // Chọn dòng cha không kéo theo dòng con.
    enableSubRowSelection: false,
    state: { expanded, rowSelection },
    onExpandedChange: setExpanded,
    onRowSelectionChange,
  })

  const visibleRows = table.getRowModel().rows
  const scrollRef = useRef<HTMLDivElement>(null)
  const virtualizer = useVirtualizer({
    count: visibleRows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT,
    overscan: 8,
  })

  return (
    <div
      role="treegrid"
      aria-label="Blotter lệnh thuật toán"
      aria-rowcount={visibleRows.length + 1}
      className="border-border overflow-hidden rounded-md border"
      data-testid="algo-blotter"
      data-demo-id="algo-blotter"
    >
      <div ref={scrollRef} className="max-h-[26rem] min-h-40 overflow-auto">
        <div className="min-w-[62rem]">
          {table.getHeaderGroups().map((group) => (
            <div
              key={group.id}
              role="row"
              className={cn('bg-card text-muted-foreground sticky top-0 z-10 grid items-center gap-2 border-b px-2 py-2 text-xs font-medium', GRID)}
            >
              {group.headers.map((header) => (
                <div key={header.id} role="columnheader">
                  {flexRender(header.column.columnDef.header, header.getContext())}
                </div>
              ))}
            </div>
          ))}
          <div className="relative" style={{ height: virtualizer.getTotalSize() }} data-testid="algo-body">
            {virtualizer.getVirtualItems().map((virtual) => {
              const row = visibleRows[virtual.index]
              const item = row.original
              return (
                <div
                  key={row.id}
                  role="row"
                  aria-level={row.depth + 1}
                  aria-selected={item.kind === 'parent' ? row.getIsSelected() : undefined}
                  aria-expanded={item.kind === 'parent' && item.subRows.length > 0 ? row.getIsExpanded() : undefined}
                  data-testid={item.kind === 'parent' ? 'algo-row' : 'algo-child-row'}
                  data-order-id={item.kind === 'parent' ? item.id : item.child.parent_order_id}
                  data-demo-id={item.kind === 'parent' ? `algo-row-${item.id}` : undefined}
                  className={cn(
                    'border-border absolute left-0 grid w-full items-center gap-2 border-b px-2 text-sm',
                    GRID,
                    item.kind === 'child' && 'bg-muted/40',
                    item.kind === 'parent' && row.getIsSelected() && 'bg-accent/50',
                  )}
                  style={{ height: virtual.size, transform: `translateY(${virtual.start}px)` }}
                >
                  {row.getVisibleCells().map((cell) => (
                    <div key={cell.id} role="gridcell" className="min-w-0">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </div>
                  ))}
                </div>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
