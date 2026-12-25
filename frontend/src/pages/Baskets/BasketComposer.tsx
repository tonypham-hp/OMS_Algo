import { useState } from 'react'
import { FieldError } from '@/components/FieldError'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RiskNotice } from '@/components/risk/RiskNotice'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { PERSISTENCE_LABELS, SIDE_LABELS, STRATEGIES } from '@/config/strategies'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { validateGtdDate } from '@/orders/gtdDate'
import {
  BASKET_STRATEGIES,
  addLeg,
  estimateBasketValue,
  legValue,
  removeLeg,
  validateBasket,
  type Basket,
  type BasketLeg,
  type BasketStrategy,
  type BasketTemplate,
} from '@/baskets/basket'
import type { BasketRiskReport } from '@/risk/runRiskChecks'
import type { Side } from '@/types'

const SELECT_CLASS =
  'border-input bg-background h-8 w-full rounded-lg border px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50'

interface Draft {
  symbol: string
  side: Side
  strategy_type: BasketStrategy
  qty: string
  price: string
  trigger: string
  persistence: 'DAY' | 'GTD'
  validTo: string
}

const EMPTY_DRAFT: Draft = { symbol: '', side: 'BUY', strategy_type: 'LIMIT', qty: '', price: '', trigger: '', persistence: 'DAY', validTo: '' }

/** Số kiểu Việt Nam (chấm ngăn nghìn, phẩy thập phân). Trống → 0, không phải số → NaN. */
function parseNumber(text: string): number {
  const cleaned = text.trim().replaceAll('.', '').replace(',', '.')
  return cleaned === '' ? 0 : Number(cleaned)
}

function describeLeg(leg: BasketLeg) {
  const parts: string[] = [STRATEGIES[leg.strategy_type].label]
  if (leg.trigger_price !== null) parts.push(`kích hoạt ${formatNumber(leg.trigger_price)}`)
  if (leg.persistence_mode === 'GTD' && leg.valid_to) parts.push(`${PERSISTENCE_LABELS.GTD.split(' (')[0]} ${leg.valid_to}`)
  return parts.join(' · ')
}

interface BasketComposerProps {
  basket: Basket
  today: string
  templates: BasketTemplate[]
  busy: boolean
  /** Lỗi gửi rổ (nếu có), hiện ngay trên nút Gửi. */
  submitError: string | null
  /** Kết quả kiểm tra rủi ro của các chân (cùng thứ tự với `riskLegs`); null khi chưa đủ dữ liệu. */
  risk: BasketRiskReport | null
  /** Các chân của rổ đủ dữ liệu để kiểm tra rủi ro, theo đúng thứ tự trong `risk.legs`. */
  riskLegs: BasketLeg[]
  onChange: (basket: Basket) => void
  onSubmit: () => void
  onSaveTemplate: () => void
  onLoadTemplate: (template: BasketTemplate) => void
  onDeleteTemplate: (template: BasketTemplate) => void
}

/** Soạn rổ: thêm từng lệnh (thường, PRO, GTD, có điều kiện), xem tổng giá trị dự kiến, lưu mẫu hoặc gửi cả rổ. */
export function BasketComposer({
  basket,
  today,
  templates,
  busy,
  submitError,
  risk,
  riskLegs,
  onChange,
  onSubmit,
  onSaveTemplate,
  onLoadTemplate,
  onDeleteTemplate,
}: BasketComposerProps) {
  const [draft, setDraft] = useState<Draft>(EMPTY_DRAFT)
  const [error, setError] = useState<string | null>(null)
  const [selectedTemplate, setSelectedTemplate] = useState('')
  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => setDraft((current) => ({ ...current, [key]: value }))
  const conditional = draft.strategy_type === 'STOP_LIMIT' || draft.strategy_type === 'TAKE_PROFIT'

  function add() {
    const leg: Omit<BasketLeg, 'id'> = {
      symbol: draft.symbol.trim().toUpperCase(),
      side: draft.side,
      strategy_type: draft.strategy_type,
      total_qty: parseNumber(draft.qty),
      limit_price: parseNumber(draft.price),
      trigger_price: conditional ? parseNumber(draft.trigger) : null,
      persistence_mode: draft.persistence,
      valid_to: draft.persistence === 'GTD' ? draft.validTo || null : null,
    }
    const probe = validateBasket({ ...addLeg({ ...basket, name: 'x' }, leg) })
    const legIssue = probe.find((issue) => issue.legId !== null)
    const dateIssue = leg.persistence_mode === 'GTD' && leg.valid_to ? validateGtdDate(leg.valid_to, today) : null
    const message = legIssue?.message ?? dateIssue
    setError(message)
    if (message) return
    onChange(addLeg(basket, leg))
    setDraft({ ...EMPTY_DRAFT, side: draft.side })
  }

  const selected = templates.find((template) => template.id === selectedTemplate)

  return (
    <Card data-demo-id="basket-composer">
      <CardHeader>
        <CardTitle className="text-sm">Soạn rổ lệnh</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="basket_name">Tên rổ</Label>
            <Input
              id="basket_name"
              data-demo-id="basket-name"
              autoComplete="off"
              placeholder="vd Danh mục tuần này"
              value={basket.name}
              onChange={(event) => onChange({ ...basket, name: event.target.value })}
            />
          </div>
          <div className="flex flex-col gap-1.5 sm:w-64">
            <Label htmlFor="basket_template">Rổ mẫu</Label>
            <div className="flex gap-2">
              <select
                id="basket_template"
                className={SELECT_CLASS}
                data-demo-id="basket-template-select"
                value={selectedTemplate}
                onChange={(event) => setSelectedTemplate(event.target.value)}
              >
                <option value="">{templates.length === 0 ? 'Chưa có mẫu' : 'Chọn mẫu...'}</option>
                {templates.map((template) => (
                  <option key={template.id} value={template.id}>
                    {template.name} ({template.legs.length} lệnh)
                  </option>
                ))}
              </select>
              <Button type="button" variant="outline" size="sm" disabled={!selected} onClick={() => selected && onLoadTemplate(selected)}>
                Tải
              </Button>
              <Button type="button" variant="outline" size="sm" disabled={!selected} onClick={() => selected && onDeleteTemplate(selected)}>
                Xóa
              </Button>
            </div>
          </div>
        </div>

        <fieldset className="grid gap-3 sm:grid-cols-4 lg:grid-cols-8" aria-label="Thêm lệnh vào rổ">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="leg_symbol">Mã</Label>
            <Input id="leg_symbol" autoComplete="off" placeholder="FPT" value={draft.symbol} onChange={(event) => set('symbol', event.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="leg_side">Chiều</Label>
            <select id="leg_side" className={SELECT_CLASS} value={draft.side} onChange={(event) => set('side', event.target.value as Side)}>
              <option value="BUY">{SIDE_LABELS.BUY}</option>
              <option value="SELL">{SIDE_LABELS.SELL}</option>
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="leg_type">Loại lệnh</Label>
            <select
              id="leg_type"
              className={SELECT_CLASS}
              value={draft.strategy_type}
              onChange={(event) => set('strategy_type', event.target.value as BasketStrategy)}
            >
              {BASKET_STRATEGIES.map((type) => (
                <option key={type} value={type}>
                  {STRATEGIES[type].label}
                </option>
              ))}
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="leg_qty">Khối lượng</Label>
            <Input id="leg_qty" inputMode="numeric" autoComplete="off" className="text-right tabular-nums" value={draft.qty} onChange={(event) => set('qty', event.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="leg_price">Giá</Label>
            <Input id="leg_price" inputMode="decimal" autoComplete="off" className="text-right tabular-nums" value={draft.price} onChange={(event) => set('price', event.target.value)} />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="leg_trigger">Giá kích hoạt</Label>
            <Input
              id="leg_trigger"
              inputMode="decimal"
              autoComplete="off"
              disabled={!conditional}
              className="text-right tabular-nums"
              value={draft.trigger}
              onChange={(event) => set('trigger', event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="leg_persistence">Hiệu lực</Label>
            <select
              id="leg_persistence"
              className={SELECT_CLASS}
              value={draft.persistence}
              onChange={(event) => set('persistence', event.target.value as 'DAY' | 'GTD')}
            >
              <option value="DAY">{PERSISTENCE_LABELS.DAY}</option>
              <option value="GTD">GTD</option>
            </select>
          </div>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="leg_valid_to">Hết hạn (GTD)</Label>
            <Input
              id="leg_valid_to"
              type="date"
              min={today || undefined}
              disabled={draft.persistence !== 'GTD'}
              value={draft.validTo}
              onChange={(event) => set('validTo', event.target.value)}
            />
          </div>
        </fieldset>
        <div className="flex items-center gap-3">
          <Button type="button" variant="outline" size="sm" data-demo-id="basket-add-leg" onClick={add}>
            Thêm vào rổ
          </Button>
          <FieldError message={error ?? undefined} />
        </div>

        {basket.legs.length === 0 ? (
          <p className="text-muted-foreground text-sm">Rổ chưa có lệnh nào.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>#</TableHead>
                <TableHead>Mã</TableHead>
                <TableHead>Chiều</TableHead>
                <TableHead>Loại lệnh</TableHead>
                <TableHead className="text-right">KL</TableHead>
                <TableHead className="text-right">Giá</TableHead>
                <TableHead className="text-right">Giá trị dự kiến</TableHead>
                <TableHead>
                  <span className="sr-only">Xóa</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {basket.legs.map((leg) => (
                <TableRow key={leg.id} data-demo-id={`basket-draft-leg-${leg.id}`}>
                  <TableCell className="text-muted-foreground">{leg.id}</TableCell>
                  <TableCell className="font-medium">{leg.symbol}</TableCell>
                  <TableCell className={cn('font-medium', leg.side === 'BUY' ? 'text-price-up' : 'text-price-down')}>{SIDE_LABELS[leg.side]}</TableCell>
                  <TableCell>{describeLeg(leg)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(leg.total_qty)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(leg.limit_price)}</TableCell>
                  <TableCell className="text-right tabular-nums">{formatNumber(legValue(leg))}</TableCell>
                  <TableCell className="text-right">
                    <Button type="button" variant="ghost" size="sm" aria-label={`Xóa lệnh ${leg.id} khỏi rổ`} onClick={() => onChange(removeLeg(basket, leg.id))}>
                      Xóa
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}

        {risk && (
          <div className="flex flex-col gap-2" data-demo-id="basket-risk">
            {risk.legs.map((report, index) => (
              <RiskNotice
                key={riskLegs[index]?.id ?? index}
                id={report.blocked ? `basket-risk-${riskLegs[index]?.id}` : undefined}
                prefix={`Lệnh #${riskLegs[index]?.id} ${riskLegs[index]?.symbol}`}
                failures={report.failures}
                warnings={report.warnings}
              />
            ))}
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm">
            Tổng giá trị dự kiến:{' '}
            <span className="font-semibold tabular-nums" data-demo-id="basket-draft-total">
              {formatNumber(estimateBasketValue(basket.legs))}đ
            </span>{' '}
            <span className="text-muted-foreground">({basket.legs.length} lệnh)</span>
          </p>
          <div className="flex items-center gap-2">
            <FieldError message={submitError ?? undefined} />
            <Button type="button" variant="outline" disabled={basket.legs.length === 0 || basket.name.trim() === ''} data-demo-id="basket-save-template" onClick={onSaveTemplate}>
              Lưu làm mẫu
            </Button>
            <Button type="button" disabled={busy || (risk?.blocked ?? false)} data-demo-id="basket-submit" onClick={onSubmit}>
              {busy ? 'Đang gửi...' : 'Gửi cả rổ'}
            </Button>
          </div>
        </div>
      </CardContent>
    </Card>
  )
}
