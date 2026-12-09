/**
 * Chip condition editor: thêm/xóa tối đa 5 điều kiện AND cho một cảnh báo giá.
 * Mỗi chip: symbol + kind + operator + value (snap to tick size cho PRICE).
 * Hiển thị mô tả tiếng Việt tự động.
 */
import { Plus, X } from 'lucide-react'
import { useId, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { roundToTick } from '@/utils/hose'
import { describeCondition } from '../alertDescribe'
import type { Condition, ConditionKind, ConditionOperator } from '../types'

const MAX_CONDITIONS = 5

const KIND_LABELS: Record<ConditionKind, string> = {
  PRICE: 'Giá',
  PRICE_CHANGE_PCT: '% Thay đổi',
  VOLUME: 'Khối lượng',
  TIME_WINDOW: 'Khung giờ',
  TRAILING: 'Trailing',
}

const OPERATOR_LABELS: Record<ConditionOperator, string> = {
  GTE: '≥',
  LTE: '≤',
  GT: '>',
  LT: '<',
  EQ: '=',
}

function newCondition(symbol: string): Condition {
  return { id: crypto.randomUUID(), kind: 'PRICE', symbol, operator: 'GTE', value: 0 }
}

interface Props {
  symbol: string
  conditions: Condition[]
  onChange: (conditions: Condition[]) => void
  /** Giá tham chiếu để snap tick size (optional). */
  refPrice?: number
}

export function ConditionChipEditor({ symbol, conditions, onChange, refPrice }: Props) {
  const uid = useId()
  const [draft, setDraft] = useState<Condition>(() => newCondition(symbol))

  function snapValue(value: number, kind: ConditionKind): number {
    if (kind !== 'PRICE' || value <= 0) return value
    return roundToTick(value, 'down')
  }

  function addDraft() {
    if (conditions.length >= MAX_CONDITIONS) return
    const snapped: Condition = { ...draft, value: snapValue(draft.value, draft.kind) }
    onChange([...conditions, snapped])
    setDraft(newCondition(symbol))
  }

  function remove(id: string) {
    onChange(conditions.filter((c) => c.id !== id))
  }

  function updateDraftKind(kind: ConditionKind) {
    setDraft((d) => ({ ...d, kind }))
  }

  function updateDraftOperator(op: ConditionOperator) {
    setDraft((d) => ({ ...d, operator: op }))
  }

  function updateDraftValue(raw: string) {
    const num = parseFloat(raw.replace(/[.,]/g, ''))
    setDraft((d) => ({ ...d, value: isNaN(num) ? 0 : num }))
  }

  function updateDraftTime(field: 'validFrom' | 'validTo', val: string) {
    setDraft((d) => ({ ...d, [field]: val }))
  }

  const canAdd = conditions.length < MAX_CONDITIONS && (draft.kind === 'TIME_WINDOW' ? true : draft.value > 0)

  return (
    <div className="flex flex-col gap-3">
      {/* Chip list */}
      <div className="flex flex-wrap gap-2 min-h-[2rem]">
        {conditions.length === 0 && (
          <span className="text-muted-foreground text-xs self-center">Chưa có điều kiện nào</span>
        )}
        {conditions.map((cond) => (
          <Badge key={cond.id} variant="secondary" className="gap-1 pr-1 text-xs">
            <span>{describeCondition(cond)}</span>
            <button
              type="button"
              className="hover:text-destructive ml-1 rounded"
              aria-label="Xóa điều kiện"
              onClick={() => remove(cond.id)}
            >
              <X className="h-3 w-3" />
            </button>
          </Badge>
        ))}
      </div>

      {/* Add row */}
      {conditions.length < MAX_CONDITIONS && (
        <div className="flex flex-wrap items-end gap-2">
          {/* Kind */}
          <div className="flex flex-col gap-1">
            <Label htmlFor={`${uid}-kind`} className="text-xs">Loại</Label>
            <Select value={draft.kind} onValueChange={(v) => updateDraftKind(v as ConditionKind)}>
              <SelectTrigger id={`${uid}-kind`} className="h-8 w-32 text-xs">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {(Object.keys(KIND_LABELS) as ConditionKind[]).map((k) => (
                  <SelectItem key={k} value={k} className="text-xs">{KIND_LABELS[k]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {/* Operator */}
          {draft.kind !== 'TIME_WINDOW' && (
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${uid}-op`} className="text-xs">So sánh</Label>
              <Select value={draft.operator} onValueChange={(v) => updateDraftOperator(v as ConditionOperator)}>
                <SelectTrigger id={`${uid}-op`} className="h-8 w-20 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {(Object.keys(OPERATOR_LABELS) as ConditionOperator[]).map((op) => (
                    <SelectItem key={op} value={op} className="text-xs">{OPERATOR_LABELS[op]}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}

          {/* Value or time range */}
          {draft.kind === 'TIME_WINDOW' ? (
            <>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`${uid}-from`} className="text-xs">Từ</Label>
                <Input
                  id={`${uid}-from`}
                  type="time"
                  className="h-8 w-24 text-xs"
                  value={draft.validFrom ?? ''}
                  onChange={(e) => updateDraftTime('validFrom', e.target.value)}
                />
              </div>
              <div className="flex flex-col gap-1">
                <Label htmlFor={`${uid}-to`} className="text-xs">Đến</Label>
                <Input
                  id={`${uid}-to`}
                  type="time"
                  className="h-8 w-24 text-xs"
                  value={draft.validTo ?? ''}
                  onChange={(e) => updateDraftTime('validTo', e.target.value)}
                />
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-1">
              <Label htmlFor={`${uid}-val`} className="text-xs">
                {draft.kind === 'PRICE' ? 'Giá (đ)' : draft.kind === 'PRICE_CHANGE_PCT' ? '%' : 'KL'}
              </Label>
              <Input
                id={`${uid}-val`}
                type="number"
                className="h-8 w-32 text-xs"
                placeholder={refPrice ? String(refPrice) : '0'}
                value={draft.value || ''}
                onChange={(e) => updateDraftValue(e.target.value)}
              />
            </div>
          )}

          <Button
            type="button"
            size="sm"
            variant="outline"
            className="h-8 gap-1 self-end text-xs"
            disabled={!canAdd}
            onClick={addDraft}
          >
            <Plus className="h-3 w-3" />
            Thêm
          </Button>
        </div>
      )}

      {conditions.length >= MAX_CONDITIONS && (
        <p className="text-muted-foreground text-xs">Tối đa {MAX_CONDITIONS} điều kiện.</p>
      )}
    </div>
  )
}
