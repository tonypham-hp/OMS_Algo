import { useState } from 'react'
import { FieldError } from '@/components/FieldError'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { formatNumber } from '@/lib/format'
import { computeTpSlPrices, validateTpSlConfig, type TpSlConfig, type TpSlLeg, type TpSlMode } from '@/portfolio/tpsl'
import type { RulePack, SecType } from '@/rules/types'
import type { Position } from '@/types'
import { formatCost } from './format'

interface TpSlDialogProps {
  position: Position
  initial: TpSlConfig | undefined
  secType: SecType
  rules: RulePack
  onSave: (config: TpSlConfig) => void
  onRemove: () => void
  onClose: () => void
}

const MODE_LABELS: Record<TpSlMode, string> = { PCT: '% so với giá vốn', PRICE: 'Giá tuyệt đối' }

/** Số kiểu Việt Nam: dấu chấm ngăn nghìn, dấu phẩy thập phân. Trống hoặc không phải số → undefined. */
function parseNumber(text: string): number | undefined {
  const cleaned = text.trim().replaceAll('.', '').replace(',', '.')
  if (cleaned === '') return undefined
  const value = Number(cleaned)
  return Number.isFinite(value) ? value : Number.NaN
}

const textOf = (leg: TpSlLeg | null | undefined) => (leg ? String(leg.value).replace('.', ',') : '')

interface LegFieldProps {
  id: 'tp' | 'sl'
  label: string
  hint: string
  mode: TpSlMode
  text: string
  price: number | null
  error?: string
  onMode: (mode: TpSlMode) => void
  onText: (text: string) => void
}

function LegField({ id, label, hint, mode, text, price, error, onMode, onText }: LegFieldProps) {
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={`${id}_value`}>{label}</Label>
      <div className="flex gap-2">
        <Select value={mode} onValueChange={(value) => onMode(value as TpSlMode)}>
          <SelectTrigger id={`${id}_mode`} aria-label={`${label}: cách nhập`} className="w-48">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {(Object.keys(MODE_LABELS) as TpSlMode[]).map((item) => (
              <SelectItem key={item} value={item}>
                {MODE_LABELS[item]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Input
          id={`${id}_value`}
          inputMode="decimal"
          autoComplete="off"
          className="text-right tabular-nums"
          placeholder={mode === 'PCT' ? 'vd 15' : 'vd 115.000'}
          value={text}
          aria-invalid={Boolean(error)}
          onChange={(event) => onText(event.target.value)}
        />
      </div>
      <p className="text-muted-foreground text-xs" data-demo-id={`tpsl-preview-${id}`}>
        {hint}
        {price !== null && ` Mức giá tính ra: ${formatNumber(price)}đ.`}
      </p>
      <FieldError message={error} />
    </div>
  )
}

/** Cấu hình chốt lời, cắt lỗ của một vị thế theo giá vốn trung bình (không phải giá đặt lệnh). */
export function TpSlDialog({ position, initial, secType, rules, onSave, onRemove, onClose }: TpSlDialogProps) {
  const [tpMode, setTpMode] = useState<TpSlMode>(initial?.tp?.mode ?? 'PCT')
  const [slMode, setSlMode] = useState<TpSlMode>(initial?.sl?.mode ?? 'PCT')
  const [tpText, setTpText] = useState(textOf(initial?.tp))
  const [slText, setSlText] = useState(textOf(initial?.sl))
  const [errors, setErrors] = useState<Record<string, string>>({})

  const leg = (mode: TpSlMode, text: string): TpSlLeg | null => {
    const value = parseNumber(text)
    return value === undefined ? null : { mode, value }
  }
  const config: TpSlConfig = { tp: leg(tpMode, tpText), sl: leg(slMode, slText) }
  const valid = validateTpSlConfig(position.avg_cost, config, secType, rules).length === 0
  const prices = valid ? computeTpSlPrices(position.avg_cost, config, secType, rules) : { tp: null, sl: null }

  function submit() {
    const found = validateTpSlConfig(position.avg_cost, config, secType, rules)
    setErrors(Object.fromEntries(found.map((error) => [error.field, error.message])))
    if (found.length === 0) onSave(config)
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>
            TP/SL theo giá vốn · {position.symbol}
          </DialogTitle>
          <DialogDescription>
            Giá vốn trung bình {formatCost(position.avg_cost)}đ, {formatNumber(position.qty)} CP. Mức TP/SL tính trên giá vốn,
            làm tròn lên theo bước giá.
          </DialogDescription>
        </DialogHeader>
        <div className="flex flex-col gap-4">
          <LegField
            id="tp"
            label="Chốt lời (TP)"
            hint={tpMode === 'PCT' ? 'Ví dụ 15 là chốt lời khi lãi 15% so với giá vốn.' : 'Giá bán chốt lời, cao hơn giá vốn.'}
            mode={tpMode}
            text={tpText}
            price={prices.tp}
            error={errors.tp}
            onMode={setTpMode}
            onText={setTpText}
          />
          <LegField
            id="sl"
            label="Cắt lỗ (SL)"
            hint={slMode === 'PCT' ? 'Ví dụ 7 là cắt lỗ khi lỗ 7% so với giá vốn.' : 'Giá bán cắt lỗ, thấp hơn giá vốn.'}
            mode={slMode}
            text={slText}
            price={prices.sl}
            error={errors.sl}
            onMode={setSlMode}
            onText={setSlText}
          />
        </div>
        <DialogFooter>
          {initial && (
            <Button type="button" variant="outline" onClick={onRemove}>
              Xóa TP/SL
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            Quay lại
          </Button>
          <Button type="button" onClick={submit}>
            Lưu TP/SL
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
