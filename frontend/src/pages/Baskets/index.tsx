import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useOrders } from '@/hooks/useOrders'
import { riskOrderFromLeg } from '@/risk/riskOrder'
import { runBasketRiskChecks } from '@/risk/runRiskChecks'
import { useRiskContext } from '@/risk/useRiskContext'
import { ordersService } from '@/services/orders.service'
import { useAuthStore } from '@/store/auth.store'
import { useMarketStore } from '@/store/market.store'
import {
  basketFromTemplate,
  cancelBasketAsync,
  createBasket,
  submitBasketAsync,
  toTemplate,
  type Basket,
  type BasketTemplate,
} from '@/baskets/basket'
import { selectSubmissions, selectTemplates, useBasketStore } from '@/baskets/basketStore'
import { BasketComposer } from './BasketComposer'
import { SubmittedBasket } from './SubmittedBasket'

const NO_ORDERS: never[] = []

/** Mã rổ theo ngày giao dịch và số thứ tự trong phiên làm việc. */
function nextBasketId(today: string, sequence: number) {
  return `BK-${today.replaceAll('-', '') || 'NODATE'}-${String(sequence).padStart(3, '0')}`
}

/** Rổ lệnh: soạn nhiều lệnh (thường, PRO, GTD, có điều kiện), gửi cùng lúc, theo dõi từng lệnh, hủy cả rổ, lưu rổ mẫu. */
export default function Baskets() {
  const user = useAuthStore((state) => state.user)
  const username = user?.username ?? ''
  const accountNo = user?.accounts[0] ?? ''
  const today = useMarketStore((state) => state.trading_date)
  const orders = useOrders().data ?? NO_ORDERS
  const queryClient = useQueryClient()

  const templates = useBasketStore(selectTemplates(username))
  const submissions = useBasketStore(selectSubmissions(username))
  const { saveTemplate, removeTemplate, addSubmission, removeSubmission } = useBasketStore.getState()

  const [sequence, setSequence] = useState(1)
  const [basket, setBasket] = useState<Basket>(() => createBasket(nextBasketId(today, 1), '', accountNo))
  const [busy, setBusy] = useState(false)
  const [submitError, setSubmitError] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState<string | null>(null)
  const [notices, setNotices] = useState<Record<string, string>>({})

  // Bộ kiểm tra rủi ro (Đợt 13.2): mọi chân của rổ đi qua, các chân cộng dồn vào nhau. Có chân không đạt thì không gửi cả rổ.
  const riskContext = useRiskContext(accountNo, basket.legs.map((leg) => leg.symbol))
  const risk = riskContext
    ? runBasketRiskChecks(
        basket.legs.flatMap((leg) => riskOrderFromLeg(accountNo, leg, riskContext.prices[leg.symbol]) ?? []),
        riskContext,
      )
    : null
  const riskLegs = basket.legs.filter((leg) => riskOrderFromLeg(accountNo, leg, riskContext?.prices[leg.symbol]) !== null)

  const refreshOrders = () => queryClient.invalidateQueries({ queryKey: ['orders'] })

  async function submit() {
    if (risk?.blocked) return
    setSubmitError(null)
    setBusy(true)
    try {
      const submission = await submitBasketAsync(
        { ...basket, account_no: accountNo },
        (request) => ordersService.createOrder(request).then((response) => response.parent_order),
        new Date().toISOString(),
      )
      addSubmission(username, submission)
      const next = sequence + 1
      setSequence(next)
      setBasket(createBasket(nextBasketId(today, next), '', accountNo))
      await refreshOrders()
    } catch (error) {
      setSubmitError(error instanceof Error ? error.message : String(error))
    } finally {
      setBusy(false)
    }
  }

  async function cancel(basketId: string) {
    const submission = submissions.find((item) => item.basket_id === basketId)
    if (!submission) return
    setCancelling(basketId)
    try {
      const result = await cancelBasketAsync(submission, orders, (orderId) => ordersService.cancelOrder(orderId))
      const failed = result.failed.length > 0 ? `, ${result.failed.length} lệnh hủy không được (${result.failed[0].message})` : ''
      setNotices((current) => ({
        ...current,
        [basketId]: `Đã hủy ${result.cancelled.length} lệnh còn hiệu lực, giữ nguyên ${result.skipped.length} lệnh đã kết thúc${failed}.`,
      }))
      await refreshOrders()
    } finally {
      setCancelling(null)
    }
  }

  function saveAsTemplate() {
    saveTemplate(username, toTemplate(basket, `TPL-${basket.name.trim().toLowerCase().replaceAll(/\s+/g, '-')}`, new Date().toISOString()))
  }

  const loadTemplate = (template: BasketTemplate) => setBasket(basketFromTemplate(template, basket.id, accountNo))

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h1 className="text-lg font-semibold">Rổ lệnh</h1>
        <p className="text-muted-foreground text-sm">
          Gom nhiều lệnh (nhiều mã; lệnh thường, PRO, GTD hoặc có điều kiện) và gửi cùng lúc. Mỗi lệnh trong rổ vẫn được kiểm tra luật
          như lệnh đặt riêng: lệnh bị từ chối không chặn các lệnh còn lại.
        </p>
      </div>

      <BasketComposer
        basket={basket}
        today={today}
        templates={templates}
        busy={busy}
        submitError={submitError}
        risk={risk}
        riskLegs={riskLegs}
        onChange={setBasket}
        onSubmit={() => void submit()}
        onSaveTemplate={saveAsTemplate}
        onLoadTemplate={loadTemplate}
        onDeleteTemplate={(template) => removeTemplate(username, template.id)}
      />

      <section aria-label="Rổ đã gửi" className="flex flex-col gap-3" data-demo-id="basket-submitted">
        <h2 className="text-sm font-semibold">Rổ đã gửi ({submissions.length})</h2>
        {submissions.length === 0 ? (
          <p className="text-muted-foreground text-sm">Chưa gửi rổ nào trong phiên làm việc này.</p>
        ) : (
          submissions.map((submission) => (
            <SubmittedBasket
              key={submission.basket_id}
              submission={submission}
              orders={orders}
              cancelling={cancelling === submission.basket_id}
              notice={notices[submission.basket_id] ?? null}
              onCancel={() => void cancel(submission.basket_id)}
              onDismiss={() => removeSubmission(username, submission.basket_id)}
            />
          ))
        )}
      </section>
    </div>
  )
}
