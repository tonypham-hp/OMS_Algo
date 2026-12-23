import { Wallet } from 'lucide-react'
import { useState } from 'react'
import { EmptyState, ErrorState, LoadingState } from '@/components/states'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { usePositions } from '@/hooks/usePositions'
import { formatNumber, formatPercent } from '@/lib/format'
import { cn } from '@/lib/utils'
import { evaluateTpSl, type TpSlConfig, type TpSlLegView } from '@/portfolio/tpsl'
import { positionKey, selectTpSlConfigs, useTpSlStore } from '@/portfolio/tpslStore'
import { useAuthStore } from '@/store/auth.store'
import { useQuote } from '@/store/market.store'
import type { Position } from '@/types'
import { rulesForQuote } from '@/utils/hose'
import { formatCost } from './format'
import { TpSlDialog } from './TpSlDialog'

const NO_CONFIG: TpSlConfig = { tp: null, sl: null }
const unsigned = (value: number) => formatPercent(value).replace('+', '')

function LegCell({ leg, kind, rowId }: { leg: TpSlLegView | null; kind: 'tp' | 'sl'; rowId: string }) {
  if (!leg) return <span className="text-muted-foreground">—</span>
  const remaining = kind === 'tp' ? 'Cần tăng' : 'Còn được giảm'
  return (
    <span className="flex flex-col gap-0.5">
      <span className="font-medium tabular-nums" data-demo-id={`position-${kind}-${rowId}`}>
        {formatNumber(leg.price)}
      </span>
      {leg.hit ? (
        <span className={cn('text-xs font-medium', kind === 'tp' ? 'text-status-success' : 'text-status-danger')}>Đã chạm ngưỡng</span>
      ) : (
        <span className="text-muted-foreground text-xs tabular-nums" data-demo-id={`position-${kind}-gap-${rowId}`}>
          {remaining} {formatNumber(Math.round(leg.remaining))}đ ({unsigned(leg.remainingPct)})
        </span>
      )}
    </span>
  )
}

function PositionRow({ position, config, onEdit }: { position: Position; config: TpSlConfig | undefined; onEdit: () => void }) {
  const quote = useQuote(position.symbol)
  const { rules, secType } = rulesForQuote(quote)
  const rowId = `${position.account_no}-${position.symbol}`
  const view = quote ? evaluateTpSl(position, config ?? NO_CONFIG, quote.last_price, secType, rules) : null

  return (
    <TableRow data-demo-id={`position-row-${rowId}`}>
      <TableCell className="font-medium">{position.symbol}</TableCell>
      <TableCell className="text-muted-foreground font-mono text-xs">{position.account_no}</TableCell>
      <TableCell className="text-right tabular-nums">{formatNumber(position.qty)}</TableCell>
      <TableCell className="text-right tabular-nums" data-demo-id={`position-cost-${rowId}`}>
        {formatCost(position.avg_cost)}
      </TableCell>
      <TableCell className="text-right tabular-nums">{quote ? formatNumber(quote.last_price) : '—'}</TableCell>
      <TableCell
        className={cn('text-right tabular-nums', view && (view.pnlPct > 0 ? 'text-price-up' : view.pnlPct < 0 ? 'text-price-down' : ''))}
      >
        {view ? formatPercent(view.pnlPct) : '—'}
      </TableCell>
      <TableCell>
        <LegCell leg={view?.tp ?? null} kind="tp" rowId={rowId} />
      </TableCell>
      <TableCell>
        <LegCell leg={view?.sl ?? null} kind="sl" rowId={rowId} />
      </TableCell>
      <TableCell className="text-right">
        <Button variant="outline" size="sm" data-demo-id={`position-edit-${rowId}`} onClick={onEdit}>
          {config ? 'Sửa TP/SL' : 'Đặt TP/SL'}
        </Button>
      </TableCell>
    </TableRow>
  )
}

/** Bảng vị thế: giá vốn trung bình, mức TP/SL tính từ giá vốn và khoảng còn lại tới từng ngưỡng. */
export default function Positions() {
  const username = useAuthStore((state) => state.user?.username ?? '')
  const positions = usePositions()
  const configs = useTpSlStore(selectTpSlConfigs(username))
  const setConfig = useTpSlStore((state) => state.set)
  const clearConfig = useTpSlStore((state) => state.clear)
  const [editing, setEditing] = useState<Position | null>(null)
  const editingQuote = useQuote(editing?.symbol)
  const editingRules = rulesForQuote(editingQuote)

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-lg font-semibold">Vị thế</h1>
        <p className="text-muted-foreground text-sm">
          Vị thế đang nắm giữ và giá vốn trung bình. Chốt lời (TP), cắt lỗ (SL) tính trên giá vốn, không phải giá đặt lệnh. Mức TP/SL
          chỉ để theo dõi, chưa tự gửi lệnh.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-sm">Danh mục vị thế</CardTitle>
        </CardHeader>
        <CardContent className="p-0">
          {positions.isPending ? (
            <div className="p-4">
              <LoadingState label="Đang tải vị thế..." />
            </div>
          ) : positions.isError ? (
            <ErrorState message={positions.error.message} onRetry={() => void positions.refetch()} />
          ) : positions.data.length === 0 ? (
            <EmptyState icon={Wallet} title="Chưa có vị thế nào" />
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Mã</TableHead>
                  <TableHead>Tài khoản</TableHead>
                  <TableHead className="text-right">KL</TableHead>
                  <TableHead className="text-right">Giá vốn</TableHead>
                  <TableHead className="text-right">Giá hiện tại</TableHead>
                  <TableHead className="text-right">Lãi/lỗ</TableHead>
                  <TableHead>Chốt lời (TP)</TableHead>
                  <TableHead>Cắt lỗ (SL)</TableHead>
                  <TableHead className="text-right">
                    <span className="sr-only">Thao tác</span>
                  </TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {positions.data.map((position) => (
                  <PositionRow
                    key={positionKey(position.account_no, position.symbol)}
                    position={position}
                    config={configs[positionKey(position.account_no, position.symbol)]}
                    onEdit={() => setEditing(position)}
                  />
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {editing && (
        <TpSlDialog
          position={editing}
          initial={configs[positionKey(editing.account_no, editing.symbol)]}
          secType={editingRules.secType}
          rules={editingRules.rules}
          onSave={(config) => {
            setConfig(username, positionKey(editing.account_no, editing.symbol), config)
            setEditing(null)
          }}
          onRemove={() => {
            clearConfig(username, positionKey(editing.account_no, editing.symbol))
            setEditing(null)
          }}
          onClose={() => setEditing(null)}
        />
      )}
    </div>
  )
}
