/**
 * Dialog tạo nhanh cảnh báo giá từ Bảng giá hoặc biểu đồ.
 * Nhận symbol + giá khởi tạo, cho phép chọn điều kiện qua ConditionChipEditor.
 */
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { useAuthStore } from '@/store/auth.store'
import { describeGroup } from '../alertDescribe'
import { useAlertStore } from '../alertStore'
import type { Condition, ConditionGroup } from '../types'
import { ConditionChipEditor } from './ConditionChipEditor'

interface Props {
  open: boolean
  onOpenChange: (open: boolean) => void
  symbol: string
  refPrice?: number
  watchlistId?: string | null
}

export function CreateAlertDialog({ open, onOpenChange, symbol, refPrice, watchlistId = null }: Props) {
  const username = useAuthStore((state) => state.user?.username ?? '')
  const add = useAlertStore((state) => state.add)

  const [conditions, setConditions] = useState<Condition[]>([])

  function handleSave() {
    if (conditions.length === 0) return

    const group: ConditionGroup = {
      id: crypto.randomUUID(),
      conditions,
      action: 'NOTIFY',
      fired: false,
    }

    add(username, {
      id: crypto.randomUUID(),
      symbol: watchlistId ? null : symbol,
      watchlistId,
      group,
      description: describeGroup(group),
      enabled: true,
      createdAt: new Date().toISOString(),
      firedAt: null,
    })

    setConditions([])
    onOpenChange(false)
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Tạo cảnh báo giá – {symbol}</DialogTitle>
          <DialogDescription>
            Thêm điều kiện (tối đa 5). Tất cả điều kiện phải đạt cùng lúc (AND) thì cảnh báo kích hoạt.
          </DialogDescription>
        </DialogHeader>

        <ConditionChipEditor
          symbol={symbol}
          conditions={conditions}
          onChange={setConditions}
          refPrice={refPrice}
        />

        {conditions.length > 0 && (
          <p className="text-muted-foreground text-xs">
            Mô tả: <span className="text-foreground">{describeGroup({ id: '', conditions, action: 'NOTIFY', fired: false })}</span>
          </p>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" onClick={() => onOpenChange(false)}>Hủy</Button>
          <Button disabled={conditions.length === 0} onClick={handleSave}>Lưu cảnh báo</Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
