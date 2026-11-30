import { ArrowDown, ArrowUp, Columns3, RotateCcw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { BOARD_GROUPS, columnById } from './columns'
import { moveColumn, setColumnHidden, setSymbolPinned, type SavedColumn } from './columnState'

/**
 * Hộp chọn cột (thay side bar cột của bản Enterprise): ẩn/hiện, đổi thứ tự bằng nút Lên/Xuống (dùng được bằng bàn phím),
 * ghim cột Mã bên trái, "Về mặc định". Độ rộng chỉnh bằng kéo viền tiêu đề cột; kéo tiêu đề cũng đổi được thứ tự.
 */
export function ColumnSettingsDialog({
  state,
  onChange,
  onReset,
}: {
  state: readonly SavedColumn[]
  onChange: (next: SavedColumn[]) => void
  onReset: () => void
}) {
  const groupLabel = (colId: string) => BOARD_GROUPS.find((group) => group.id === columnById(colId)?.group)?.label ?? ''
  const pinned = state.find((column) => column.colId === 'symbol')?.pinned === 'left'
  const visible = state.filter((column) => !column.hide).length
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" data-testid="board-columns-button">
          <Columns3 aria-hidden /> Cột ({visible}/{state.length})
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-hidden" data-testid="board-columns-dialog">
        <DialogHeader>
          <DialogTitle>Chọn cột bảng giá</DialogTitle>
          <DialogDescription>Lưu riêng cho tài khoản này. Kéo viền tiêu đề cột trong bảng để đổi độ rộng.</DialogDescription>
        </DialogHeader>
        <label className="flex items-center gap-2 text-sm">
          <Checkbox checked={pinned} onCheckedChange={(checked) => onChange(setSymbolPinned(state, checked === true))} />
          Ghim cột Mã bên trái
        </label>
        <ul className="-mx-1 max-h-[50vh] overflow-y-auto px-1" aria-label="Các cột theo thứ tự hiển thị">
          {state.map((column, index) => {
            const info = columnById(column.colId)
            if (!info) return null
            const name = `${info.label} (${groupLabel(column.colId)})`
            const locked = column.colId === 'symbol'
            return (
              <li key={column.colId} className="flex items-center gap-2 border-b py-1 last:border-b-0" data-col={column.colId}>
                <label className="flex flex-1 items-center gap-2 text-sm">
                  <Checkbox
                    checked={!column.hide}
                    disabled={locked}
                    onCheckedChange={(checked) => onChange(setColumnHidden(state, column.colId, checked !== true))}
                  />
                  <span>
                    {info.label} <span className="text-muted-foreground text-xs">· {groupLabel(column.colId)}</span>
                  </span>
                </label>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Đưa lên: ${name}`}
                  disabled={locked || index <= 1}
                  onClick={() => onChange(moveColumn(state, column.colId, -1))}
                >
                  <ArrowUp aria-hidden />
                </Button>
                <Button
                  variant="ghost"
                  size="icon-sm"
                  aria-label={`Đưa xuống: ${name}`}
                  disabled={locked || index === state.length - 1}
                  onClick={() => onChange(moveColumn(state, column.colId, 1))}
                >
                  <ArrowDown aria-hidden />
                </Button>
              </li>
            )
          })}
        </ul>
        <DialogFooter>
          <Button variant="outline" size="sm" onClick={onReset}>
            <RotateCcw aria-hidden /> Về mặc định
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
