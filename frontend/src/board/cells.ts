// Ô của Bảng giá (Đợt 11A): renderer thuần DOM (không phải component React) vì mỗi giây có hàng chục nghìn ô đổi;
// AG Grid gọi refresh() khi dữ liệu dòng đổi, renderer chỉ sửa đúng phần đổi của ô.
import type { ICellRendererComp, ICellRendererParams } from 'ag-grid-community'
import { PRICE_COLOR, priceChipClass, type PriceLevel } from '@/config/priceColors'
import type { SymbolQuote } from '@/types'
import { boardCellLevel, flashDirection, hasPriceMark } from './cellStyle'
import type { BoardColumn } from './columns'
import { formatBoardChange, formatBoardPercent, formatBoardPrice, formatBoardVolume, type BoardPriceUnit, type BoardVolumeScale } from './format'

/** Ngữ cảnh chung của bảng (AG Grid `context`): đổi cài đặt thì gọi refreshCells({ force: true }). */
export interface BoardContext {
  unit: BoardPriceUnit
  scale: BoardVolumeScale
}

export interface BoardCellParams extends ICellRendererParams<SymbolQuote, unknown, BoardContext> {
  boardColumn: BoardColumn
}

/** Chuỗi hiển thị của một ô (hàm thuần, dùng chung cho renderer và nhãn đọc). */
export function cellText(column: BoardColumn, quote: SymbolQuote, context: BoardContext): string {
  if (column.kind === 'symbol') return quote.symbol
  const value = column.value(quote)
  switch (column.kind) {
    case 'price':
      return formatBoardPrice(value, context.unit)
    case 'volume':
      return formatBoardVolume(value, context.scale)
    case 'change':
      return formatBoardChange(value, context.unit)
    case 'percent':
      return formatBoardPercent(value)
  }
}

const LEVEL_CLASSES = Object.values(PRICE_COLOR)

/**
 * Ký hiệu đi kèm màu, cùng quy ước với <PriceMark> (Đợt 9): trần "T", sàn "S" (đọc "Giá trần"/"Giá sàn"),
 * tăng ▲ / giảm ▼ (đọc "tăng"/"giảm"); tham chiếu không có ký hiệu.
 */
function fillMark(mark: HTMLSpanElement, level: PriceLevel | null) {
  mark.replaceChildren()
  mark.removeAttribute('role')
  mark.removeAttribute('aria-label')
  mark.className = 'bp-mark'
  if (level === null || level === 'ref') return
  const doc = mark.ownerDocument
  if (level === 'ceiling' || level === 'floor') {
    const label = level === 'ceiling' ? 'Giá trần' : 'Giá sàn'
    mark.className = 'bp-mark bp-mark-box'
    mark.setAttribute('role', 'img')
    mark.setAttribute('aria-label', label)
    mark.textContent = level === 'ceiling' ? 'T' : 'S'
    mark.dataset.priceMark = level
    return
  }
  const glyph = doc.createElement('span')
  glyph.setAttribute('aria-hidden', 'true')
  glyph.textContent = level === 'up' ? '▲' : '▼'
  const spoken = doc.createElement('span')
  spoken.className = 'sr-only'
  spoken.textContent = level === 'up' ? 'tăng' : 'giảm'
  mark.dataset.priceMark = level
  mark.append(glyph, spoken)
}

export class BoardCellRenderer implements ICellRendererComp<SymbolQuote> {
  private gui!: HTMLSpanElement
  private label!: HTMLSpanElement
  private mark: HTMLSpanElement | null = null
  private cell: HTMLElement | null = null
  private text = ''
  private value: number | null = null
  private level: PriceLevel | null | undefined = undefined
  private flip = false

  init(params: BoardCellParams) {
    const doc = params.eGridCell?.ownerDocument ?? document
    this.cell = params.eGridCell ?? null
    this.gui = doc.createElement('span')
    this.gui.className = 'bp-cell'
    this.label = doc.createElement('span')
    this.gui.append(this.label)
    if (hasPriceMark(params.boardColumn)) {
      this.mark = doc.createElement('span')
      this.gui.append(this.mark)
    }
    this.render(params, false)
  }

  getGui() {
    return this.gui
  }

  refresh(params: BoardCellParams) {
    this.render(params, true)
    return true
  }

  private render(params: BoardCellParams, canFlash: boolean) {
    const quote = params.data
    if (!quote) return
    const column = params.boardColumn
    const text = cellText(column, quote, params.context)
    const value = column.kind === 'symbol' ? null : column.value(quote)
    if (text !== this.text) {
      // Nhấp nháy nền nhạt khi giá trị đổi (không nháy lần đầu, không nháy khi chỉ đổi đơn vị hiển thị).
      if (canFlash && this.text !== '' && value !== this.value) this.flash(flashDirection(this.value, value))
      this.text = text
      this.label.textContent = text
    }
    this.value = value
    const level = text === '' ? null : boardCellLevel(column, quote)
    if (level !== this.level) {
      this.level = level
      this.gui.classList.remove(...LEVEL_CLASSES, 'price-ref')
      if (level) this.gui.classList.add(PRICE_COLOR[level])
      const chip = level && column.kind === 'price' ? priceChipClass(level) : ''
      if (chip) this.gui.classList.add(chip)
      if (this.mark) fillMark(this.mark, level)
    }
  }

  /**
   * Hai lớp luân phiên (bp-flash-*-a / -b) cùng hiệu ứng: đổi tên animation thì trình duyệt chạy lại từ đầu, không cần
   * ép tính lại bố cục. Tắt khi giảm chuyển động hoặc data-flash="off" (board.css).
   */
  private flash(direction: 'up' | 'down' | 'same') {
    const cell = this.cell
    if (!cell) return
    this.flip = !this.flip
    cell.classList.remove('bp-flash-up-a', 'bp-flash-up-b', 'bp-flash-down-a', 'bp-flash-down-b', 'bp-flash-same-a', 'bp-flash-same-b')
    cell.classList.add(`bp-flash-${direction}-${this.flip ? 'a' : 'b'}`)
  }
}
