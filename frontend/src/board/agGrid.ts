// Cấu hình AG Grid Community cho Bảng giá (Đợt 11A). CHỈ dùng gói MIT `ag-grid-community`; KHÔNG import `ag-grid-enterprise`
// (test agGrid.test.ts quét mã nguồn). Chỉ đăng ký module cần dùng, để bản build nhỏ hơn AllCommunityModule.
import {
  CellStyleModule,
  ClientSideRowModelApiModule,
  ClientSideRowModelModule,
  ColumnApiModule,
  EventApiModule,
  ExternalFilterModule,
  ModuleRegistry,
  RenderApiModule,
  RowApiModule,
  RowDragModule,
  RowSelectionModule,
  RowStyleModule,
  ScrollApiModule,
  ValidationModule,
  themeQuartz,
  type Module,
} from 'ag-grid-community'

export const BOARD_MODULES: Module[] = [
  ClientSideRowModelModule,
  ClientSideRowModelApiModule,
  RowApiModule,
  ColumnApiModule,
  CellStyleModule,
  RowStyleModule,
  ExternalFilterModule,
  RowDragModule,
  RowSelectionModule,
  ScrollApiModule,
  RenderApiModule,
  EventApiModule,
]

let registered = false

/** Đăng ký module một lần (gọi khi tải component bảng). Bản dev thêm ValidationModule để báo cấu hình sai. */
export function registerBoardModules() {
  if (registered) return
  registered = true
  ModuleRegistry.registerModules(import.meta.env.DEV ? [...BOARD_MODULES, ValidationModule] : BOARD_MODULES)
}

/**
 * Theme của bảng: mọi màu là biến CSS của token (src/config/theme.ts), nên đổi theme / bảng màu mù màu / tương phản cao
 * thì bảng đổi theo ngay, kể cả trong cửa sổ tách (Đợt 10B phản chiếu data-theme).
 */
export const boardTheme = themeQuartz.withParams({
  backgroundColor: 'var(--surface)',
  foregroundColor: 'var(--text)',
  chromeBackgroundColor: 'var(--surface-panel)',
  headerBackgroundColor: 'var(--surface-panel)',
  headerTextColor: 'var(--text)',
  borderColor: 'var(--border)',
  oddRowBackgroundColor: 'var(--surface)',
  selectedRowBackgroundColor: 'var(--nav-active)',
  accentColor: 'var(--focus-ring)',
  headerCellHoverBackgroundColor: 'var(--surface-hover)',
  headerColumnResizeHandleColor: 'var(--border-strong)',
  focusShadow: { radius: 0, spread: 2, color: 'var(--focus-ring)' },
  fontFamily: 'var(--font-sans)',
  fontSize: 'var(--board-font-size, 13px)',
  headerFontSize: 'var(--board-font-size, 13px)',
  headerFontWeight: 600,
  wrapperBorderRadius: 6,
  cellHorizontalPadding: 6,
  spacing: 4,
  columnBorder: true,
  headerColumnBorder: true,
})

/** Chiều cao dòng theo mật độ (Đợt 9). */
export const boardRowHeight = (density: 'comfortable' | 'compact') => (density === 'compact' ? 24 : 30)
