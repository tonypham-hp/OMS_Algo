import { useState } from 'react'
import type { BulkChange } from '@/algo/bulk'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

// Sửa hàng loạt (Đợt 14.5): một thay đổi chung cho các lệnh đang chọn trong blotter.

interface BulkToolbarProps {
  selectedCount: number
  busy: boolean
  onApply: (change: BulkChange) => void
}

export function BulkToolbar({ selectedCount, busy, onApply }: BulkToolbarProps) {
  const [povPct, setPovPct] = useState('')
  const [confirmingTerminate, setConfirmingTerminate] = useState(false)
  const disabled = selectedCount === 0 || busy
  const apply = (change: BulkChange) => {
    setConfirmingTerminate(false)
    onApply(change)
  }

  return (
    <div role="toolbar" aria-label="Sửa hàng loạt" className="flex flex-wrap items-end gap-2" data-testid="algo-bulk" data-demo-id="algo-bulk">
      <span className="text-sm" data-testid="algo-bulk-count">
        Đã chọn <strong>{selectedCount}</strong> lệnh
      </span>
      <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => apply({ kind: 'PAUSE' })} data-testid="algo-bulk-pause">
        Tạm dừng tất cả
      </Button>
      <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => apply({ kind: 'RESUME' })} data-testid="algo-bulk-resume">
        Tiếp tục tất cả
      </Button>
      {confirmingTerminate ? (
        <>
          <Button type="button" size="sm" variant="destructive" disabled={disabled} onClick={() => apply({ kind: 'TERMINATE' })} data-testid="algo-bulk-terminate-confirm">
            Xác nhận kết thúc sớm {selectedCount} lệnh
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setConfirmingTerminate(false)}>
            Bỏ
          </Button>
        </>
      ) : (
        <Button type="button" size="sm" variant="outline" disabled={disabled} onClick={() => setConfirmingTerminate(true)} data-testid="algo-bulk-terminate">
          Kết thúc sớm
        </Button>
      )}
      <form
        className="flex items-end gap-1.5"
        onSubmit={(event) => {
          event.preventDefault()
          apply({ kind: 'SET_POV', participationPct: Number(povPct) })
        }}
      >
        <div className="flex flex-col gap-1">
          <Label htmlFor="algo-bulk-pov" className="text-xs">
            Đổi tỷ lệ POV (%)
          </Label>
          <Input
            id="algo-bulk-pov"
            type="number"
            inputMode="numeric"
            min={1}
            max={100}
            step={1}
            value={povPct}
            onChange={(event) => setPovPct(event.target.value)}
            className="h-7 w-20"
            data-testid="algo-bulk-pov-input"
          />
        </div>
        <Button type="submit" size="sm" variant="outline" disabled={disabled || povPct === ''} data-testid="algo-bulk-pov-apply">
          Áp dụng
        </Button>
      </form>
    </div>
  )
}
