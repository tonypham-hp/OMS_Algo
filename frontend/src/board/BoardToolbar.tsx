import { Filter, Search } from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'
import { SECTORS, type Sector } from '@/rules/sectors'
import { useAppearanceStore } from '@/store/appearance.store'
import { BOARD_TABS, type BoardTab } from './boardFilter'

/** Nút chọn danh sách mã (HOSE / HNX / UPCoM / VN30 / ETF / Chứng quyền / Danh mục của tôi): nút bật/tắt, phím Tab đi qua. */
export function BoardTabs({ value, onChange }: { value: BoardTab; onChange: (tab: BoardTab) => void }) {
  return (
    <div role="group" aria-label="Danh sách mã" className="bg-muted inline-flex flex-wrap gap-1 rounded-lg p-1" data-testid="board-tabs">
      {BOARD_TABS.map((tab) => (
        <button
          key={tab.id}
          type="button"
          aria-pressed={value === tab.id}
          data-tab={tab.id}
          onClick={() => onChange(tab.id)}
          className={cn(
            'focus-visible:ring-ring rounded-md px-2.5 py-1 text-sm font-medium outline-none focus-visible:ring-2',
            value === tab.id ? 'bg-surface text-text shadow-sm' : 'text-text-muted hover:text-text',
          )}
        >
          {tab.label}
        </button>
      ))}
    </div>
  )
}

export function BoardSearch({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <div className="relative">
      <Search aria-hidden className="text-muted-foreground pointer-events-none absolute top-1/2 left-2 size-4 -translate-y-1/2" />
      <Input
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Tìm mã, tên (không dấu)"
        aria-label="Tìm mã hoặc tên công ty, gõ không dấu được"
        className="w-56 pl-8"
        data-testid="board-search"
      />
    </div>
  )
}

/** Lọc theo ngành (tự làm, không dùng row grouping của bản Enterprise). */
export function SectorFilter({ value, onChange }: { value: readonly Sector[]; onChange: (value: Sector[]) => void }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" data-testid="board-sector-button">
          <Filter aria-hidden /> Ngành{value.length > 0 ? ` (${value.length})` : ''}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Lọc theo ngành (mô phỏng)</DropdownMenuLabel>
        {SECTORS.map((sector) => (
          <DropdownMenuCheckboxItem
            key={sector}
            checked={value.includes(sector)}
            onSelect={(event) => event.preventDefault()}
            onCheckedChange={(checked) => onChange(checked ? [...value, sector] : value.filter((item) => item !== sector))}
          >
            {sector}
          </DropdownMenuCheckboxItem>
        ))}
        <DropdownMenuSeparator />
        <DropdownMenuItem disabled={value.length === 0} onSelect={() => onChange([])}>
          Bỏ lọc ngành
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

/** Đơn vị giá / KL của bảng giá (lưu trong Cài đặt giao diện của tài khoản). Phiếu lệnh luôn dùng đồng. */
export function BoardUnitMenu() {
  const unit = useAppearanceStore((state) => state.settings.boardPriceUnit)
  const scale = useAppearanceStore((state) => state.settings.boardVolumeScale)
  const update = useAppearanceStore((state) => state.update)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="outline" size="sm" data-testid="board-unit-button">
          Đơn vị: {unit === 'thousand' ? 'nghìn đ' : 'đồng'} · KL {scale === 10 ? '×10' : '×1'}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuLabel>Đơn vị giá</DropdownMenuLabel>
        <DropdownMenuCheckboxItem checked={unit === 'thousand'} onCheckedChange={() => update({ boardPriceUnit: 'thousand' })}>
          Nghìn đồng (25,15)
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem checked={unit === 'dong'} onCheckedChange={() => update({ boardPriceUnit: 'dong' })}>
          Đồng (25.150)
        </DropdownMenuCheckboxItem>
        <DropdownMenuSeparator />
        <DropdownMenuLabel>Khối lượng</DropdownMenuLabel>
        <DropdownMenuCheckboxItem checked={scale === 1} onCheckedChange={() => update({ boardVolumeScale: 1 })}>
          Cổ phiếu
        </DropdownMenuCheckboxItem>
        <DropdownMenuCheckboxItem checked={scale === 10} onCheckedChange={() => update({ boardVolumeScale: 10 })}>
          Đơn vị 10 cổ phiếu (×10)
        </DropdownMenuCheckboxItem>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}
