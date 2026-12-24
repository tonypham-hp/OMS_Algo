import { Bell, BellOff, Trash2 } from 'lucide-react'
import { useCallback } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAuthStore } from '@/store/auth.store'
import { selectAlerts, useAlertStore } from '@/conditions/alertStore'

function formatDate(iso: string | null) {
  if (!iso) return '—'
  return new Date(iso).toLocaleString('vi-VN', { dateStyle: 'short', timeStyle: 'short' })
}

/** Trang danh sách cảnh báo giá: bật/tắt, xóa. */
export default function Alerts() {
  const username = useAuthStore((state) => state.user?.username ?? '')
  const alerts = useAlertStore(selectAlerts(username))
  const toggle = useAlertStore((state) => state.toggle)
  const remove = useAlertStore((state) => state.remove)

  const handleToggle = useCallback((id: string) => toggle(username, id), [toggle, username])
  const handleRemove = useCallback((id: string) => remove(username, id), [remove, username])

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-lg font-semibold">Cảnh báo giá</h1>
        <p className="text-muted-foreground text-sm">
          Danh sách cảnh báo giá đang theo dõi. Khi điều kiện đạt, hệ thống gửi thông báo qua chuông.
        </p>
      </div>

      {alerts.length === 0 ? (
        <Card>
          <CardContent className="flex flex-col items-center gap-2 py-12 text-center">
            <Bell className="text-muted-foreground h-10 w-10" />
            <p className="text-muted-foreground text-sm">Chưa có cảnh báo nào. Tạo cảnh báo từ Bảng giá hoặc biểu đồ.</p>
          </CardContent>
        </Card>
      ) : (
        <Card>
          <CardHeader>
            <CardTitle className="text-sm">
              {alerts.length} cảnh báo · {alerts.filter((a) => a.enabled).length} đang bật
            </CardTitle>
          </CardHeader>
          <CardContent className="p-0">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-16">Trạng thái</TableHead>
                  <TableHead>Mô tả</TableHead>
                  <TableHead className="w-24">Mã/DM</TableHead>
                  <TableHead className="w-36">Tạo lúc</TableHead>
                  <TableHead className="w-36">Kích hoạt</TableHead>
                  <TableHead className="w-16 text-right">Xóa</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {alerts.map((alert) => (
                  <TableRow key={alert.id} data-demo-id={`alert-row-${alert.id}`} className={alert.group.fired ? 'opacity-50' : ''}>
                    <TableCell>
                      <Button
                        variant="ghost"
                        size="icon"
                        className="h-7 w-7"
                        aria-label={alert.enabled ? 'Tắt cảnh báo' : 'Bật cảnh báo'}
                        onClick={() => handleToggle(alert.id)}
                        disabled={alert.group.fired}
                      >
                        {alert.enabled ? (
                          <Bell className="h-4 w-4 text-primary" />
                        ) : (
                          <BellOff className="text-muted-foreground h-4 w-4" />
                        )}
                      </Button>
                    </TableCell>
                    <TableCell className="text-sm">{alert.description}</TableCell>
                    <TableCell>
                      {alert.symbol ? (
                        <Badge variant="outline">{alert.symbol}</Badge>
                      ) : (
                        <Badge variant="secondary">Danh mục</Badge>
                      )}
                    </TableCell>
                    <TableCell className="text-muted-foreground text-xs">{formatDate(alert.createdAt)}</TableCell>
                    <TableCell className="text-xs">
                      {alert.firedAt ? (
                        <span className="text-green-600">{formatDate(alert.firedAt)}</span>
                      ) : (
                        <span className="text-muted-foreground">Chưa</span>
                      )}
                    </TableCell>
                    <TableCell className="text-right">
                      <Button
                        variant="ghost"
                        size="icon"
                        className="text-destructive hover:text-destructive h-7 w-7"
                        aria-label="Xóa cảnh báo"
                        onClick={() => handleRemove(alert.id)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
