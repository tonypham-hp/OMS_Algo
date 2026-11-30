// Ô của Bảng giá (Đợt 11A): renderer thuần DOM (không phải component React) vì mỗi giây có hàng chục nghìn ô đổi;
// AG Grid gọi refresh() khi dữ liệu dòng đổi, renderer chỉ sửa đúng phần đổi của ô.
import type { ICellRendererComp, ICellRendererParams } from 'ag-grid-community'
import { PRICE_COLOR, priceChipClass, type PriceLevel } from '@/config/priceColors'
import type { SymbolQuote } from '@/types'
import { boardCellLevel, flashDirection, hasPriceMark } from './cellStyle'
import { isIndicative, type BoardColumn } from './columns'
import { boardRowStatus } from './rowStatus'
import { formatBoardChange, formatBoardPercent, formatBoardPrice, formatBoardVolume, type BoardPriceUnit, type BoardVolumeScale } from './format'

/** Ngữ cảnh chung của bảng (AG Grid `context`): đổi cài đặt thì gọi refreshCells({ force: true }). */
export interface BoardContext {
  unit: BoardPriceUnit
  scale: BoardVolumeScale
  /** Giờ giả lập (giây trong ngày), cho đếm ngược lượt khớp của mã hạn chế. */
  simSeconds: number
  /** Mã đang chọn (tô dòng). */
  selectedSymbol: string | null
  /** Đang cho kéo dòng đổi thứ tự (xem danh mục). */
  reorderable: boolean
}

export const createBoardContext = (simSeconds = 0): BoardContext => ({ unit: 'thousand', scale: 1, simSeconds, selectedSymbol: null, reorderable: false })

/** Cập nhật ngữ cảnh tại chỗ (AG Grid giữ tham chiếu của object context). Trả về true nếu có đổi. */
export function updateBoardContext(context: BoardContext, patch: Partial<BoardContext>): boolean {
  let changed = false
  for (const key of Object.keys(patch) as Array<keyof BoardContext>) {
    if (key in patch && patch[key] !== undefined && context[key] !== patch[key]) {
      Object.assign(context, { [key]: patch[key] })
      changed = true
    }
  }
  return changed
}

export interface BoardCellParams extends ICellRendererParams<SymbolQuote, unknown, BoardContext> {
  boardColumn: BoardColumn
}

/** Chuỗi hiển thị của một ô (hàm thuần, dùng chung cho renderer và nhãn đọc). */
export function cellText(column: BoardColumn, quote: SymbolQuote, context: BoardContext): string {
  if (column.kind === 'symbol') return quote.symbol
  // Mã không giao dịch (tạm ngừng, ngừng do chuyển sàn): giá 3 mức và khớp lệnh để trống.
  if ((column.book || column.group === 'match') && boardRowStatus(quote, context.simSeconds).inactive) return ''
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
 * Phần phụ của ô: nhãn hiện ra (trạng thái mã, "Dự kiến") và chữ chỉ để đọc (dư mua/bán) trong phiên khớp định kỳ.
 */
export function cellNote(column: BoardColumn, quote: SymbolQuote, context: BoardContext): { tag: string | null; tone: string | null; title: string; spoken: string; indicative: boolean } {
  if (column.kind === 'symbol') {
    const status = boardRowStatus(quote, context.simSeconds)
    return { tag: status.tag, tone: status.tone, title: status.title, spoken: '', indicative: false }
  }
  if (!isIndicative(quote)) return { tag: null, tone: null, title: '', spoken: '', indicative: false }
  if (column.id === 'last') return { tag: 'Dự kiến', tone: 'info', title: 'Giá khớp dự kiến (phiên khớp định kỳ)', spoken: '', indicative: true }
  if (column.id === 'lastq') return { tag: null, tone: null, title: 'KL khớp dự kiến', spoken: ' khớp dự kiến', indicative: true }
  if (column.id === 'change' || column.id === 'pct') return { tag: null, tone: null, title: 'So với giá dự kiến', spoken: '', indicative: true }
  if (column.book?.level === 1 && column.kind === 'volume') {
    const label = column.book.side === 'bid' ? 'Dư mua sau khớp dự kiến' : 'Dư bán sau khớp dự kiến'
    return { tag: null, tone: null, title: label, spoken: ` ` + label.toLowerCase(), indicative: true }
  }
  return { tag: null, tone: null, title: '', spoken: '', indicative: false }
}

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
  private label!: HTMLElement
  private mark: HTMLSpanElement | null = null
  private tag: HTMLSpanElement | null = null
  private spoken: HTMLSpanElement | null = null
  private note = ''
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
    this.tag = doc.createElement('span')
    this.tag.hidden = true
    // Ô Mã là nút (bấm để chọn mã) nhưng KHÔNG nhận Tab: bảng chỉ có một điểm dừng Tab, đi trong bảng bằng mũi tên.
    if (params.boardColumn.kind === 'symbol') {
      const button = doc.createElement('button')
      button.type = 'button'
      button.tabIndex = -1
      button.className = 'bp-symbol-btn'
      // Bấm chuột không đưa focus vào nút: focus ở ô (AG Grid), để mũi tên và phím B/S/Enter đi theo ô.
      button.addEventListener('mousedown', (event) => event.preventDefault())
      this.label = button
    } else {
      this.label = doc.createElement('span')
    }
    this.spoken = doc.createElement('span')
    this.spoken.className = 'sr-only'
    // Mã: "XRS [Hạn chế 07:12]"; cột khớp: "[Dự kiến] 24,95".
    if (params.boardColumn.kind === 'symbol') this.gui.append(this.label, this.tag, this.spoken)
    else this.gui.append(this.tag, this.label, this.spoken)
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
    const note = cellNote(column, quote, params.context)
    const noteKey = `${note.tag}|${note.tone}|${note.title}|${note.spoken}|${note.indicative}`
    if (noteKey !== this.note) {
      this.note = noteKey
      if (this.tag) {
        this.tag.hidden = note.tag === null
        this.tag.textContent = note.tag ?? ''
        this.tag.className = note.tone ? `bp-tag bp-tag-${note.tone}` : 'bp-tag'
      }
      if (this.spoken) this.spoken.textContent = note.spoken
      if (note.title) this.gui.title = note.title
      else this.gui.removeAttribute('title')
      this.gui.classList.toggle('bp-indicative', note.indicative)
      this.cell?.classList.toggle('bp-inactive', column.kind === 'symbol' && boardRowStatus(quote, params.context.simSeconds).inactive)
    }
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
