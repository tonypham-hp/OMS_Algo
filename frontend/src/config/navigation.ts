import {
  Activity,
  ChartLine,
  Gauge,
  History,
  LayoutDashboard,
  LayoutPanelLeft,
  LayoutTemplate,
  Wallet,
  ListOrdered,
  Scale,
  ShoppingBasket,
  SlidersHorizontal,
  SquarePen,
  Table2,
  type LucideIcon,
} from 'lucide-react'
import type { Role } from '@/types'
import { ROLE_PERMISSIONS, type Permission } from './permissions'

export interface NavItem {
  label: string
  icon: LucideIcon
  /** Không có path với mục "Sắp có". */
  path?: string
  /** Không khai báo: mọi người đã đăng nhập đều thấy. */
  permission?: Permission
  comingSoon?: boolean
}

export interface NavSection {
  /** null: nhóm không có tiêu đề (Trung tâm lệnh). */
  title: string | null
  items: NavItem[]
}

export const NAV_SECTIONS: ReadonlyArray<NavSection> = [
  {
    title: null,
    items: [{ label: 'Trung tâm lệnh', icon: LayoutDashboard, path: '/trung-tam' }],
  },
  {
    title: 'Giao dịch',
    items: [
      { label: 'Bàn làm việc', icon: LayoutPanelLeft, path: '/ban-lam-viec', permission: 'place_order' },
      { label: 'Bảng giá', icon: Table2, path: '/bang-gia', permission: 'place_order' },
      { label: 'Đặt lệnh', icon: SquarePen, path: '/dat-lenh', permission: 'place_order' },
      { label: 'Sổ lệnh', icon: ListOrdered, path: '/so-lenh', permission: 'order_book' },
      { label: 'Giám sát thuật toán', icon: Gauge, path: '/giam-sat-thuat-toan', permission: 'order_book' },
      { label: 'Vị thế', icon: Wallet, path: '/vi-the', permission: 'place_order' },
      { label: 'Rổ lệnh', icon: ShoppingBasket, path: '/ro-lenh', permission: 'place_order' },
      { label: 'Mẫu chiến lược', icon: LayoutTemplate, path: '/mau-chien-luoc', permission: 'place_order' },
    ],
  },
  {
    title: 'Báo cáo',
    items: [
      { label: 'Hiệu quả thực hiện', icon: ChartLine, path: '/bao-cao/hieu-qua' },
      { label: 'Lịch sử và đối soát', icon: History, path: '/bao-cao/lich-su' },
    ],
  },
  {
    title: 'Vận hành',
    items: [
      { label: 'Giám sát hệ thống', icon: Activity, path: '/van-hanh', permission: 'operations' },
      { label: 'Cấu hình chiến lược', icon: SlidersHorizontal, path: '/cau-hinh', permission: 'strategy_config' },
      { label: 'Luật giao dịch', icon: Scale, path: '/cau-hinh/luat', permission: 'rule_config' },
    ],
  },
]

/** Nhóm "Vận hành" là nhóm chỉ có quyền vận hành: role khác không thấy cả nhóm, kể cả mục "Sắp có". */
const OPS_SECTION_TITLE = 'Vận hành'

function canSee(role: Role, item: NavItem) {
  return item.permission === undefined || ROLE_PERMISSIONS[role].includes(item.permission)
}

/** Menu theo vai trò: bỏ mục thiếu quyền, bỏ nhóm rỗng. */
export function getNavSections(role: Role): NavSection[] {
  return NAV_SECTIONS.filter((section) => section.title !== OPS_SECTION_TITLE || ROLE_PERMISSIONS[role].includes('operations'))
    .map((section) => ({ ...section, items: section.items.filter((item) => canSee(role, item)) }))
    .filter((section) => section.items.length > 0)
}

/** Các màn một vai trò mở được (không tính mục "Sắp có"), để ghi trên thẻ chọn tài khoản. */
export function getAccessibleLabels(role: Role): string[] {
  return getNavSections(role).flatMap((section) =>
    section.items.filter((item) => !item.comingSoon).map((item) => item.label),
  )
}
