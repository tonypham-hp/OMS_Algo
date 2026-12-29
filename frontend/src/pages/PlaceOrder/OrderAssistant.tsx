import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useShallow } from 'zustand/react/shallow'
import { RiskNotice } from '@/components/risk/RiskNotice'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { answerClarification } from '@/assistant/clarify'
import { buildAssistantContext } from '@/assistant/context'
import { interpret } from '@/assistant/interpret'
import { checkDraft, conditionalStrategy } from '@/assistant/toOrder'
import type { CancelDraft, OrderDraft, ParseResult } from '@/assistant/types'
import { STRATEGIES } from '@/config/strategies'
import { useCancelOrder, useCreateOrder, useOrders } from '@/hooks/useOrders'
import { usePositions } from '@/hooks/usePositions'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { riskOrderFromForm } from '@/risk/riskOrder'
import { runRiskChecks } from '@/risk/runRiskChecks'
import { useRiskContext } from '@/risk/useRiskContext'
import { sessionForQuote } from '@/rules/context'
import { SYMBOL_LISTINGS } from '@/rules/symbols'
import { useAuthStore } from '@/store/auth.store'
import { selectQuote, useMarketStore } from '@/store/market.store'
import { toCreateOrderRequest, type OrderValidationContext } from './orderSchema'

const OPERATOR_TEXT = { LT: 'xuống dưới', LTE: 'xuống tới hoặc thấp hơn', GT: 'lên trên', GTE: 'lên tới hoặc cao hơn', EQ: 'bằng' } as const
const PRICE_TYPE_TEXT = { LO: 'LO (giới hạn)', ATO: 'ATO (khớp mở cửa)', ATC: 'ATC (khớp đóng cửa)', MP: 'MP (giá thị trường)' } as const

/** Ngữ cảnh kiểm tra luật tại thời điểm gọi, cùng cách với phiếu lệnh. */
function validationContext(): OrderValidationContext {
  const market = useMarketStore.getState()
  const foreign = useAuthStore.getState().user?.foreign_accounts ?? []
  return {
    getQuote: (symbol) => selectQuote(market, symbol),
    today: market.trading_date,
    getAccount: (accountNo) => ({ isForeign: foreign.includes(accountNo) }),
    getSession: (symbol) => sessionForQuote(selectQuote(market, symbol), market),
  }
}

interface DraftCardProps {
  draft: OrderDraft
  accountNo: string
  onEdit: () => void
  onCancel: () => void
  onSent: (orderId: string) => void
}

/** Bản nháp đặt lệnh: hiển thị lại điều đã hiểu để người dùng xác nhận. Chỉ nút Xác nhận mới gửi lệnh. */
function DraftCard({ draft, accountNo, onEdit, onCancel, onSent }: DraftCardProps) {
  const createOrder = useCreateOrder()
  // Đọc giá và phiên để kiểm tra lại khi thị trường đổi.
  useMarketStore((state) => selectQuote(state, draft.symbol)?.last_price)
  useMarketStore((state) => state.session)
  const check = checkDraft(draft, accountNo, validationContext())
  const quote = selectQuote(useMarketStore.getState(), draft.symbol)
  const riskContext = useRiskContext(accountNo, [draft.symbol])
  const riskOrder = check.values ? riskOrderFromForm(check.values, quote?.last_price) : null
  const risk = riskContext && riskOrder ? runRiskChecks(riskOrder, riskContext) : null
  const strategy = conditionalStrategy(draft) ?? 'LIMIT'
  const canSend = check.values !== null && check.errors.length === 0 && check.blocker === null && !(risk?.blocked ?? false) && !createOrder.isPending

  function send() {
    if (!check.values || !canSend) return
    createOrder.mutate(toCreateOrderRequest(check.values, crypto.randomUUID()), {
      onSuccess: (response) => onSent(response.parent_order.parent_order_id),
    })
  }

  const rows: Array<[string, string]> = [
    ['Chiều', draft.side === 'BUY' ? 'Mua' : 'Bán'],
    ['Mã', draft.symbol],
    ['Khối lượng', `${formatNumber(draft.qty)} CP${draft.qtyFromHolding ? ' (toàn bộ vị thế)' : ''}`],
    ['Loại giá', PRICE_TYPE_TEXT[draft.priceType]],
    ...(draft.price !== null ? ([['Giá', `${formatNumber(draft.price)}đ`]] as Array<[string, string]>) : []),
    ...(draft.condition
      ? ([['Điều kiện', `Khi giá ${draft.condition.symbol} ${OPERATOR_TEXT[draft.condition.operator]} ${formatNumber(draft.condition.value)}đ → ${STRATEGIES[strategy].label}`]] as Array<[string, string]>)
      : []),
    ['Hiệu lực', 'Trong ngày'],
    ['Tài khoản', accountNo],
  ]

  return (
    <section aria-label="Bản nháp lệnh" data-testid="assistant-draft" className="bg-surface-2 flex flex-col gap-3 rounded-md p-3">
      <p className="text-sm font-medium">Mình hiểu như sau, hãy kiểm tra trước khi gửi:</p>
      <dl className="grid grid-cols-[6rem_1fr] gap-x-3 gap-y-1 text-sm">
        {rows.map(([label, value]) => (
          <div key={label} className="contents">
            <dt className="text-muted-foreground">{label}</dt>
            <dd className={cn('font-medium', label === 'Chiều' && (draft.side === 'BUY' ? 'text-buy' : 'text-sell'))} data-testid={`assistant-draft-${label}`}>
              {value}
            </dd>
          </div>
        ))}
      </dl>
      {draft.assumptions.length > 0 && (
        <ul className="text-muted-foreground list-disc pl-4 text-xs" data-testid="assistant-assumptions">
          {draft.assumptions.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
      {check.errors.length > 0 && (
        <ul role="alert" data-testid="assistant-errors" className="bg-status-danger-bg text-status-danger list-disc rounded-md p-2 pl-6 text-xs">
          {check.errors.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      )}
      {check.blocker && (
        <p role="status" data-testid="assistant-blocker" className="bg-status-warning-bg text-status-warning rounded-md p-2 text-xs">
          {check.blocker}
        </p>
      )}
      {risk && <RiskNotice failures={risk.failures} warnings={risk.warnings} />}
      {createOrder.error && (
        <p role="alert" className="bg-status-danger-bg text-status-danger rounded-md p-2 text-xs">
          {createOrder.error.message}
        </p>
      )}
      <div className="grid grid-cols-3 gap-2">
        <Button type="button" onClick={send} disabled={!canSend} data-testid="assistant-confirm">
          Xác nhận gửi
        </Button>
        <Button type="button" variant="outline" onClick={onEdit} data-testid="assistant-edit">
          Sửa lại
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel} data-testid="assistant-discard">
          Hủy
        </Button>
      </div>
    </section>
  )
}

function CancelCard({ draft, onEdit, onCancel, onDone }: { draft: CancelDraft; onEdit: () => void; onCancel: () => void; onDone: (message: string) => void }) {
  const cancelOrder = useCancelOrder()
  const { target } = draft
  return (
    <section aria-label="Bản nháp hủy lệnh" data-testid="assistant-cancel-draft" className="bg-surface-2 flex flex-col gap-3 rounded-md p-3">
      <p className="text-sm font-medium">
        Hủy lệnh {target.side === 'BUY' ? 'mua' : 'bán'} {formatNumber(target.total_qty)} {target.symbol} ({target.id})?
      </p>
      {cancelOrder.error && (
        <p role="alert" className="bg-status-danger-bg text-status-danger rounded-md p-2 text-xs">
          {cancelOrder.error.message}
        </p>
      )}
      <div className="grid grid-cols-3 gap-2">
        <Button
          type="button"
          disabled={cancelOrder.isPending}
          data-testid="assistant-confirm"
          onClick={() => cancelOrder.mutate(target.id, { onSuccess: () => onDone(`Đã gửi yêu cầu hủy lệnh ${target.id}.`) })}
        >
          Xác nhận hủy
        </Button>
        <Button type="button" variant="outline" onClick={onEdit} data-testid="assistant-edit">
          Sửa lại
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel} data-testid="assistant-discard">
          Bỏ qua
        </Button>
      </div>
    </section>
  )
}

/** Ô chat nhỏ: gõ câu tiếng Việt → bản nháp → Xác nhận gửi / Sửa lại / Hủy. Không có đường nào gửi lệnh mà không qua nút Xác nhận. */
export function OrderAssistant() {
  const user = useAuthStore((state) => state.user)
  const accountNo = user?.accounts[0] ?? ''
  const symbols = useMarketStore(useShallow((state) => state.quotes.map((quote) => quote.symbol)))
  const orders = useOrders().data
  const positions = usePositions().data
  const [text, setText] = useState('')
  const [result, setResult] = useState<ParseResult | null>(null)
  const [done, setDone] = useState<{ message: string; orderId?: string } | null>(null)
  const [busy, setBusy] = useState(false)

  const context = buildAssistantContext({ symbols, listings: SYMBOL_LISTINGS, positions, orders, accountNo })

  async function submit(event: React.FormEvent) {
    event.preventDefault()
    const input = text.trim()
    if (!input || busy) return
    setDone(null)
    setBusy(true)
    try {
      const next = result?.kind === 'clarify' ? answerClarification(result, input, context) : await interpret(input, context)
      setResult(next)
      setText('')
    } finally {
      setBusy(false)
    }
  }

  function reset() {
    setResult(null)
    setText('')
  }

  function edit() {
    const source = result && result.kind !== 'unknown' ? (result.kind === 'clarify' ? result.sourceText : result.draft.sourceText) : ''
    setText(source.split(' → ')[0] ?? '')
    setResult(null)
  }

  const asking = result?.kind === 'clarify'

  return (
    <Card data-testid="order-assistant">
      <CardHeader>
        <CardTitle>
          <h2>Trợ lý nháp lệnh</h2>
        </CardTitle>
        <CardDescription>Gõ câu tiếng Việt, ví dụ "mua 1000 FPT giá 118". Trợ lý chỉ soạn bản nháp (chạy offline); lệnh chỉ được gửi khi bạn bấm Xác nhận.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <form onSubmit={submit} className="flex flex-col gap-2" noValidate>
          <Label htmlFor="assistant-input">{asking ? 'Trả lời câu hỏi' : 'Câu lệnh tiếng Việt'}</Label>
          <div className="flex gap-2">
            <Input
              id="assistant-input"
              value={text}
              onChange={(event) => setText(event.target.value)}
              placeholder={asking ? 'Ví dụ: 1000 hoặc giá 85.5' : 'Ví dụ: mua 1000 FPT giá 118'}
              autoComplete="off"
              data-testid="assistant-input"
            />
            <Button type="submit" variant="secondary" disabled={busy || text.trim() === ''} data-testid="assistant-submit">
              {asking ? 'Trả lời' : 'Soạn nháp'}
            </Button>
          </div>
        </form>

        <div aria-live="polite" className="flex flex-col gap-3">
          {done && (
            <p role="status" data-testid="assistant-done" className="bg-status-success-bg text-status-success rounded-md p-2 text-sm">
              {done.message}{' '}
              <Link to="/so-lenh" className="underline">
                Xem Sổ lệnh
              </Link>
            </p>
          )}
          {result?.kind === 'draft' && (
            <DraftCard
              draft={result.draft}
              accountNo={accountNo}
              onEdit={edit}
              onCancel={reset}
              onSent={(orderId) => {
                setDone({ message: `Đã gửi lệnh ${orderId}.`, orderId })
                reset()
              }}
            />
          )}
          {result?.kind === 'cancel' && (
            <CancelCard
              draft={result.draft}
              onEdit={edit}
              onCancel={reset}
              onDone={(message) => {
                setDone({ message })
                reset()
              }}
            />
          )}
          {result?.kind === 'clarify' && (
            <section aria-label="Câu hỏi làm rõ" data-testid="assistant-clarify" className="bg-surface-2 flex flex-col gap-2 rounded-md p-3 text-sm">
              {result.notUnderstood && <p className="text-status-warning text-xs">Chưa hiểu câu trả lời. Mình vẫn cần:</p>}
              <ul className="list-disc pl-4">
                {result.questions.map((question) => (
                  <li key={question.field + question.text}>{question.text}</li>
                ))}
              </ul>
              <Button type="button" variant="ghost" size="sm" onClick={reset} data-testid="assistant-discard" className="self-start">
                Hủy
              </Button>
            </section>
          )}
          {result?.kind === 'unknown' && (
            <section aria-label="Chưa hiểu" data-testid="assistant-unknown" className="bg-surface-2 flex flex-col gap-2 rounded-md p-3 text-sm">
              <p>{result.message}</p>
              <ul className="flex flex-col gap-1">
                {result.examples.map((example) => (
                  <li key={example}>
                    <button type="button" className="text-left underline" onClick={() => setText(example)}>
                      {example}
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </CardContent>
    </Card>
  )
}
