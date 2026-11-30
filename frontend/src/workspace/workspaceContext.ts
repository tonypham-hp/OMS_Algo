import { createContext, useContext } from 'react'
import type { LinkGroup, PanelKind } from './panelTypes'

/** Thao tác cấp bàn làm việc mà panel cần (cần tới dockview api, nên do trang Bàn làm việc cung cấp). */
export interface WorkspaceActions {
  /** Mở lệnh ở panel Chi tiết lệnh cùng nhóm; chưa có panel đó thì mở thêm một panel. */
  openOrder: (group: LinkGroup, orderId: string, fromPanelId: string) => void
  /** Tách panel ra cửa sổ trình duyệt riêng (Đợt 10B). Chỉ gọi từ thao tác của người dùng (bấm menu). */
  popout: (panelId: string) => void
  /** Tách panel ra cửa sổ riêng trên màn hình khác (Window Management API; có hỏi quyền, chọn màn hình). */
  popoutToScreen: (panelId: string) => void
  /** Trình duyệt có Window Management API không (ẩn mục "Mở trên màn hình khác…" nếu không). */
  canPlaceOnScreen: boolean
  /** Mở Phiếu lệnh của nhóm panel đang hoạt động (như phím B/S); không có chiều thì giữ chiều đang chọn (Đợt 11A). */
  openTicket: (side?: 'BUY' | 'SELL') => void
  /** Tới panel một loại của nhóm đang hoạt động, chưa có thì mở thêm (Enter trên bảng giá: Sổ lệnh 3 mức). */
  showPanel: (kind: PanelKind) => void
}

export const WorkspaceActionsContext = createContext<WorkspaceActions | null>(null)

export function useWorkspaceActions(): WorkspaceActions | null {
  return useContext(WorkspaceActionsContext)
}
