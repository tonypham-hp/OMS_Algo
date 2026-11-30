import { ArrowDown, ArrowUp, ListPlus, Pencil, Plus, Trash2, X } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { getListing } from '@/rules/symbols'
import { addSymbol, createWatchlist, deleteWatchlist, moveSymbol, removeSymbol, renameWatchlist, useWatchlistStore } from './watchlists'

/**
 * Sửa danh mục theo dõi: tạo / đổi tên / xóa danh mục, thêm / bớt mã, đổi thứ tự bằng nút Lên/Xuống (bàn phím).
 * Trong bảng còn kéo dòng để đổi thứ tự. Lưu riêng cho tài khoản đang đăng nhập.
 */
export function WatchlistDialog({ knownSymbols }: { knownSymbols: ReadonlySet<string> }) {
  const lists = useWatchlistStore((state) => state.lists)
  const activeId = useWatchlistStore((state) => state.activeId)
  const apply = useWatchlistStore((state) => state.apply)
  const setActive = useWatchlistStore((state) => state.setActive)
  const active = lists.find((list) => list.id === activeId) ?? lists[0]
  const [code, setCode] = useState('')
  const [name, setName] = useState('')
  const [error, setError] = useState<string | null>(null)

  const add = (event: FormEvent) => {
    event.preventDefault()
    const symbol = code.trim().toUpperCase()
    if (!symbol) return
    if (!knownSymbols.has(symbol)) {
      setError(`Không có mã ${symbol} trên bảng giá.`)
      return
    }
    setError(null)
    apply((state) => addSymbol(state, active.id, symbol))
    setCode('')
  }

  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm" data-testid="watchlist-edit-button">
          <Pencil aria-hidden /> Sửa danh mục
        </Button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto" data-testid="watchlist-dialog">
        <DialogHeader>
          <DialogTitle>Danh mục theo dõi</DialogTitle>
          <DialogDescription>Lưu riêng cho tài khoản này. Trong bảng giá có thể kéo dòng để đổi thứ tự.</DialogDescription>
        </DialogHeader>

        <section aria-label="Các danh mục" className="flex flex-col gap-2">
          <ul className="flex flex-wrap gap-2">
            {lists.map((list) => (
              <li key={list.id}>
                <Button size="sm" variant={list.id === active.id ? 'default' : 'outline'} aria-pressed={list.id === active.id} onClick={() => setActive(list.id)}>
                  {list.name} ({list.symbols.length})
                </Button>
              </li>
            ))}
          </ul>
          <form
            className="flex gap-2"
            onSubmit={(event) => {
              event.preventDefault()
              apply((state) => createWatchlist(state, name))
              setName('')
            }}
          >
            <Input value={name} onChange={(event) => setName(event.target.value)} placeholder="Tên danh mục mới" aria-label="Tên danh mục mới" maxLength={40} />
            <Button type="submit" size="sm" variant="outline">
              <ListPlus aria-hidden /> Tạo danh mục
            </Button>
          </form>
        </section>

        <section aria-label={`Danh mục ${active.name}`} className="flex flex-col gap-2 border-t pt-3">
          <div className="flex gap-2">
            <Input
              defaultValue={active.name}
              key={active.id}
              aria-label="Đổi tên danh mục"
              maxLength={40}
              onBlur={(event) => apply((state) => renameWatchlist(state, active.id, event.target.value))}
            />
            <Button size="sm" variant="outline" onClick={() => apply((state) => deleteWatchlist(state, active.id))}>
              <Trash2 aria-hidden /> Xóa danh mục
            </Button>
          </div>
          <form className="flex gap-2" onSubmit={add}>
            <Input
              value={code}
              onChange={(event) => setCode(event.target.value)}
              placeholder="Mã, ví dụ ACB"
              aria-label="Thêm mã vào danh mục"
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? 'watchlist-error' : undefined}
              maxLength={12}
            />
            <Button type="submit" size="sm">
              <Plus aria-hidden /> Thêm mã
            </Button>
          </form>
          {error && (
            <p id="watchlist-error" role="alert" className="text-status-danger text-sm">
              {error}
            </p>
          )}
          {active.symbols.length === 0 ? (
            <p className="text-muted-foreground text-sm">Danh mục chưa có mã nào.</p>
          ) : (
            <ol className="flex flex-col" aria-label="Mã trong danh mục, theo thứ tự hiển thị">
              {active.symbols.map((symbol, index) => (
                <li key={symbol} className="flex items-center gap-2 border-b py-1 last:border-b-0" data-symbol={symbol}>
                  <span className="w-20 font-semibold">{symbol}</span>
                  <span className="text-muted-foreground flex-1 truncate text-xs">{getListing(symbol)?.name ?? ''}</span>
                  <Button variant="ghost" size="icon-sm" aria-label={`Đưa ${symbol} lên`} disabled={index === 0} onClick={() => apply((state) => moveSymbol(state, active.id, index, index - 1))}>
                    <ArrowUp aria-hidden />
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Đưa ${symbol} xuống`}
                    disabled={index === active.symbols.length - 1}
                    onClick={() => apply((state) => moveSymbol(state, active.id, index, index + 1))}
                  >
                    <ArrowDown aria-hidden />
                  </Button>
                  <Button variant="ghost" size="icon-sm" aria-label={`Bỏ ${symbol} khỏi danh mục`} onClick={() => apply((state) => removeSymbol(state, active.id, symbol))}>
                    <X aria-hidden />
                  </Button>
                </li>
              ))}
            </ol>
          )}
        </section>
      </DialogContent>
    </Dialog>
  )
}
