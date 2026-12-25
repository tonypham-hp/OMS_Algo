import { zodResolver } from '@hookform/resolvers/zod'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Controller, useForm, useWatch, type Resolver } from 'react-hook-form'
import { useSearchParams } from 'react-router-dom'
import { useShallow } from 'zustand/react/shallow'
import { FieldError } from '@/components/FieldError'
import { Term } from '@/components/Term'
import { NumberInput } from '@/components/NumberInput'
import { PriceMark } from '@/components/PriceDirection'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { STRATEGY_TERMS } from '@/config/glossary'
import { SESSION_LABELS } from '@/config/hose'
import { getPriceColor, getPriceLevel, PRICE_COLOR, priceChipClass } from '@/config/priceColors'
import { PERSISTENCE_LABELS, STRATEGIES, STRATEGY_TYPES } from '@/config/strategies'
import { getTemplate, type StrategyTemplate } from '@/config/strategyTemplates'
import { RiskNotice } from '@/components/risk/RiskNotice'
import { RiskUsagePanel } from '@/components/risk/RiskUsagePanel'
import { useCreateOrder } from '@/hooks/useOrders'
import { useOrderRules } from '@/hooks/useSystemConfig'
import { riskOrderFromForm } from '@/risk/riskOrder'
import { measureRiskUsage, runRiskChecks } from '@/risk/runRiskChecks'
import { useRiskContext } from '@/risk/useRiskContext'
import { formatNumber } from '@/lib/format'
import { cn } from '@/lib/utils'
import { useAuthStore } from '@/store/auth.store'
import { selectQuote, useMarketStore } from '@/store/market.store'
import { useUiStore } from '@/store/ui.store'
import { useSymbolScope } from '@/workspace/symbolScope'
import type { OrderRules, PersistenceMode, Side, StrategyType } from '@/types'
import { getDisplayPrice, getTickSize, isAuctionSession, isMtlAllowed, rulesForQuote } from '@/utils/hose'
import { applyTemplate, getVisibleTemplates } from '@/utils/strategyTemplates'
import { BoardBadge } from '@/components/BoardBadge'
import { CallCountdown, SymbolStatusBadge } from '@/components/SymbolStatusBadge'
import { sessionForQuote } from '@/rules/context'
import { SEC_TYPE_LABELS } from '@/rules/symbols'
import { ConfirmDialog } from './ConfirmDialog'
import { createOrderSchema, toCreateOrderRequest, type OrderFormValues } from './orderSchema'
import { StrategyFields } from './StrategyFields'
import { TemplateStrip } from './TemplateStrip'

interface OrderResolverContext {
  /** Luật đặt lệnh từ cấu hình hệ thống. Chưa tải xong thì dùng mặc định. */
  orderRules: OrderRules | undefined
}

// Luôn đọc giá và luật đặt lệnh mới nhất ở thời điểm kiểm tra, không giữ bản cũ.
const orderResolver: Resolver<OrderFormValues, OrderResolverContext> = (values, context, options) =>
  zodResolver(
    createOrderSchema(() => {
      const market = useMarketStore.getState()
      const findQuote = (symbol: string) => selectQuote(market, symbol)
      const foreign = useAuthStore.getState().user?.foreign_accounts ?? []
      return {
        getQuote: findQuote,
        today: market.trading_date,
        orderRules: context?.orderRules,
        getAccount: (accountNo: string) => ({ isForeign: foreign.includes(accountNo) }),
        getSession: (symbol: string) => sessionForQuote(findQuote(symbol), market),
      }
    }),
  )(values, context, options)

const PERSISTENCE_MODES = Object.keys(PERSISTENCE_LABELS) as PersistenceMode[]
const DEFAULT_STRATEGY: StrategyType = 'STOP_LIMIT'

function buildDefaults(accountNo: string, symbol: string, strategyType: StrategyType): OrderFormValues {
  return {
    account_no: accountNo,
    symbol,
    side: 'BUY',
    strategy_type: strategyType,
    total_qty: undefined,
    persistence_mode: 'DAY',
    valid_to: '',
  }
}

interface OrderTicketProps {
  /** Trong Bàn làm việc: tiêu đề là h2 "Phiếu lệnh" (trang đã có h1), không viền thẻ riêng. */
  embedded?: boolean
  /** Bàn làm việc: báo phiếu đang có bản nháp (người dùng đã nhập hoặc vừa điền theo mẫu), để không xóa trắng khi nhóm đổi mã. */
  onDraftChange?: (hasDraft: boolean) => void
  /** Bàn làm việc, phím B/S: đặt chiều Mua/Bán của phiếu (chỉ mở phiếu, không gửi lệnh). `nonce` đổi mỗi lần bấm. */
  sideRequest?: { side: Side; nonce: number } | null
  /** Chế độ Demo trên Bàn làm việc: điền sẵn các ô (chưa gửi; vẫn phải Đặt lệnh rồi Xác nhận). */
  fillRequest?: { values: Partial<OrderFormValues>; nonce: number } | null
}

export function OrderTicket({ embedded = false, onDraftChange, sideRequest = null, fillRequest = null }: OrderTicketProps = {}) {
  const user = useAuthStore((state) => state.user)
  const accounts = user?.accounts ?? []
  // Mã đang chọn: store toàn cục ở màn Đặt lệnh, nhóm liên kết của panel ở Bàn làm việc.
  const scope = useSymbolScope()
  const selectedSymbol = scope.symbol
  const setSelectedSymbol = scope.setSymbol
  // Selector hẹp: chỉ vẽ lại khi giá của mã đang chọn đổi (không vẽ lại cả form mỗi tick của mọi mã).
  const quote = useMarketStore((state) => selectQuote(state, selectedSymbol))
  const symbols = useMarketStore(useShallow((state) => state.quotes.map((item) => item.symbol)))
  const createOrder = useCreateOrder()
  const [pendingValues, setPendingValues] = useState<OrderFormValues | null>(null)
  const orderRules = useOrderRules().data
  const allEnabledTypes = STRATEGY_TYPES.filter((type) => !orderRules || orderRules.enabledStrategies.includes(type))
  const defaultStrategy = allEnabledTypes.includes(DEFAULT_STRATEGY) ? DEFAULT_STRATEGY : (allEnabledTypes[0] ?? DEFAULT_STRATEGY)

  const form = useForm<OrderFormValues, OrderResolverContext>({
    resolver: orderResolver,
    context: { orderRules },
    mode: 'onChange',
    defaultValues: buildDefaults(accounts[0] ?? '', selectedSymbol, defaultStrategy),
  })
  const { control, getValues, handleSubmit, reset, setValue, trigger } = form
  // Bản nháp = có ô người dùng đã sửa. Đọc dirtyFields trong lúc vẽ để react-hook-form theo dõi; không dùng isDirty vì
  // cờ đó có thể bật sau setValue của chương trình (đồng bộ mã, kiểm tra lại) dù giá trị vẫn bằng mặc định.
  const isDirty = Object.keys(form.formState.dirtyFields).length > 0
  const values = useWatch({ control })
  const strategyType = values.strategy_type ?? 'STOP_LIMIT'
  const strategy = STRATEGIES[strategyType]
  const persistenceMode = values.persistence_mode ?? 'DAY'
  // Lô lẻ (1–99 CP) chỉ đặt được lệnh LO: danh sách loại lệnh chỉ còn LIMIT.
  const lotType = values.lot_type ?? 'ROUND'
  const enabledTypes = lotType === 'ODD' ? allEnabledTypes.filter((type) => type === 'LIMIT') : allEnabledTypes
  const tradingDate = useMarketStore((state) => state.trading_date)
  const quoteRules = quote ? rulesForQuote(quote, tradingDate) : null
  const symbolSession = useMarketStore((state) => sessionForQuote(quote, state))
  // Bộ kiểm tra rủi ro (Đợt 13.2): chạy sau khi form hợp lệ về luật, chặn gửi khi vượt hạn mức, cảnh báo khi sắp chạm.
  const riskContext = useRiskContext(values.account_no, values.symbol ? [values.symbol] : [])
  const riskOrder = riskOrderFromForm(values, quote?.last_price)
  const riskReport = riskContext && riskOrder ? runRiskChecks(riskOrder, riskContext) : null
  const riskUsage =
    riskReport?.results ?? (riskContext && values.account_no && values.symbol ? measureRiskUsage(values.account_no, values.symbol, riskContext) : null)
  const riskBlocked = riskReport?.blocked ?? false
  const tickBase = typeof values.limit_price === 'number' && values.limit_price > 0 ? values.limit_price : quote?.last_price

  // Mẫu chiến lược: chỉ điền sẵn loại lệnh và tham số, người dùng vẫn sửa được mọi ô, form vẫn kiểm tra như cũ.
  // Đổi sang loại lệnh khác loại của mẫu thì coi như bỏ chọn mẫu.
  const role = user?.role
  const templates = getVisibleTemplates(role, allEnabledTypes)
  // Mở từ trang Mẫu chiến lược (/dat-lenh?mau=<id>): chọn sẵn mẫu đó ngay lần vẽ đầu.
  const [searchParams, setSearchParams] = useSearchParams()
  const requestedTemplate = searchParams.get('mau')
  const [templateId, setTemplateId] = useState<string | null>(() =>
    templates.some((item) => item.id === requestedTemplate) ? requestedTemplate : null,
  )
  const activeTemplate = templates.find((item) => item.id === templateId && item.strategy_type === strategyType) ?? null
  const hasDraft = isDirty || activeTemplate !== null
  useEffect(() => onDraftChange?.(hasDraft), [hasDraft, onDraftChange])

  /** Điền giá trị của mẫu vào form (không đổi mẫu đang chọn). */
  const fillFromTemplate = useCallback(
    (template: StrategyTemplate) => {
      const current = getValues()
      const market = useMarketStore.getState()
      const templateQuote = selectQuote(market, current.symbol)
      if (!templateQuote) return
      const applied = applyTemplate(template, templateQuote, market.sim_seconds)
      reset({
        account_no: current.account_no,
        symbol: current.symbol,
        side: applied.side ?? current.side,
        strategy_type: applied.strategy_type,
        total_qty: applied.total_qty ?? current.total_qty,
        persistence_mode: current.persistence_mode,
        valid_to: current.valid_to,
        ...(applied.values as Partial<OrderFormValues>),
      })
    },
    [getValues, reset],
  )

  function selectTemplate(template: StrategyTemplate) {
    fillFromTemplate(template)
    setTemplateId(template.id)
  }

  // Có giá của mã rồi thì điền mẫu được yêu cầu qua địa chỉ một lần, rồi bỏ tham số khỏi địa chỉ.
  const hasQuote = quote !== undefined
  useEffect(() => {
    if (!requestedTemplate || !hasQuote) return
    const template = getTemplate(requestedTemplate)
    const visible = template && getVisibleTemplates(role, allEnabledTypes).some((item) => item.id === template.id)
    if (template && visible) fillFromTemplate(template)
    setSearchParams((params) => {
      params.delete('mau')
      return params
    }, { replace: true })
    // enabledTypes đổi tham chiếu mỗi lần vẽ; chỉ cần chạy lại khi có yêu cầu mẫu mới.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [requestedTemplate, hasQuote, role, fillFromTemplate, setSearchParams])

  // Loại lệnh đang chọn vừa bị vận hành tắt: chuyển sang loại đầu tiên còn bật.
  useEffect(() => {
    if (orderRules && !orderRules.enabledStrategies.includes(getValues('strategy_type'))) {
      setValue('strategy_type', defaultStrategy, { shouldValidate: true })
    }
  }, [orderRules, defaultStrategy, getValues, setValue])

  // Phím B/S trên Bàn làm việc: đổi chiều (không tính là bản nháp, không gửi gì).
  // Ngoài Bàn làm việc: yêu cầu đổi chiều đến từ bảng giá (ui.store); bỏ qua yêu cầu có từ trước khi phiếu mở.
  const globalSideRequest = useUiStore((state) => state.sideRequest)
  const [initialSideNonce] = useState(() => useUiStore.getState().sideRequest?.nonce ?? 0)
  const effectiveSideRequest =
    sideRequest ?? (!embedded && globalSideRequest && globalSideRequest.nonce > initialSideNonce ? globalSideRequest : null)
  const sideNonce = effectiveSideRequest?.nonce
  const requestedSide = effectiveSideRequest?.side
  useEffect(() => {
    if (sideNonce !== undefined && requestedSide) setValue('side', requestedSide, { shouldValidate: true })
  }, [sideNonce, requestedSide, setValue])

  // Demo: điền sẵn phiếu như người dùng gõ (giữ giá trị mặc định ban đầu nên phiếu được tính là bản nháp).
  const fillNonce = fillRequest?.nonce
  const fillValues = fillRequest?.values
  useEffect(() => {
    if (fillNonce === undefined || !fillValues) return
    reset({ ...getValues(), ...fillValues }, { keepDefaultValues: true })
    // Chỉ chạy khi có yêu cầu điền mới.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fillNonce])

  // Bấm vào bảng giá thì ticket đổi theo mã vừa chọn.
  useEffect(() => {
    setValue('symbol', selectedSymbol)
  }, [selectedSymbol, setValue])

  // Bấm một mức trên sổ lệnh: điền vào ô giá giới hạn (hoặc ô giá đầu tiên của loại lệnh). Form vẫn kiểm tra như cũ.
  // Bỏ qua lần bấm đã có trước khi ticket được mở, để quay lại màn không bị điền giá cũ.
  const pickedPrice = scope.pickedPrice
  const [initialPickNonce] = useState(() => scope.pickedPrice?.nonce ?? 0)
  useEffect(() => {
    if (!pickedPrice || pickedPrice.nonce <= initialPickNonce) return
    const fields = STRATEGIES[getValues('strategy_type')].fields
    const target = fields.find((field) => field.name === 'limit_price') ?? fields.find((field) => field.kind === 'price')
    if (target) setValue(target.name, pickedPrice.price, { shouldValidate: true, shouldDirty: true })
  }, [pickedPrice, initialPickNonce, getValues, setValue])

  // Đồng bộ ngược sang biểu đồ cùng nhóm: giá nháp hiện tại của phiếu (giá giới hạn + chiều) → đường nháp trên biểu đồ.
  // setDraft đi qua ref để effect chỉ chạy khi GIÁ/CHIỀU đổi, không chạy lại khi tham chiếu hàm đổi (tránh vòng lặp cập nhật).
  const setDraftRef = useRef(scope.setDraft)
  useEffect(() => {
    setDraftRef.current = scope.setDraft
  })
  const draftPrice = typeof values.limit_price === 'number' && values.limit_price > 0 ? values.limit_price : null
  const draftSide = (values.side ?? 'BUY') as Side
  useEffect(() => {
    setDraftRef.current?.(draftPrice === null ? null : { price: draftPrice, side: draftSide })
  }, [draftPrice, draftSide])
  useEffect(() => () => setDraftRef.current?.(null), [])

  // Các ô phụ thuộc nhau: đổi chiều, mã hay khối lượng có thể làm ô khác đúng hoặc sai.
  // Nên kiểm tra lại mọi ô đã nhập, nhưng không báo "vui lòng nhập" ở ô chưa đụng tới.
  const valuesKey = JSON.stringify(values)
  useEffect(() => {
    const current = getValues()
    const names = [
      'total_qty' as const,
      'valid_to' as const,
      ...STRATEGIES[current.strategy_type].fields.map((field) => field.name),
    ].filter((name) => current[name] !== undefined && current[name] !== '')
    if (names.length > 0) void trigger(names)
  }, [valuesKey, getValues, trigger])

  function closeDialog() {
    setPendingValues(null)
    createOrder.reset()
  }

  function confirmOrder() {
    if (!pendingValues) return
    createOrder.mutate(toCreateOrderRequest(pendingValues, crypto.randomUUID(), { templateId: activeTemplate?.id }), {
      onSuccess: () => {
        reset(buildDefaults(pendingValues.account_no, selectedSymbol, defaultStrategy))
        setTemplateId(null)
      },
    })
  }

  return (
    <Card className={embedded ? 'border-0 bg-transparent py-0 shadow-none ring-0' : undefined}>
      <CardHeader className={embedded ? 'px-0' : undefined}>
        <CardTitle>{embedded ? <h2>Phiếu lệnh</h2> : <h1>Đặt lệnh nâng cao</h1>}</CardTitle>
        <CardDescription>{strategy.description}</CardDescription>
      </CardHeader>
      <CardContent className={embedded ? 'px-0' : undefined}>
        <form
          noValidate
          className="flex flex-col gap-4"
          onSubmit={handleSubmit((submitted) => {
            if (!riskBlocked) setPendingValues(submitted)
          })}
        >
          <TemplateStrip
            templates={templates}
            activeId={activeTemplate?.id ?? null}
            onSelect={selectTemplate}
            onClear={() => setTemplateId(null)}
          />
          {activeTemplate && (
            <p role="status" className="bg-nav-active rounded-md p-2 text-xs" data-demo-id="template-active">
              Đã điền theo mẫu <span className="font-medium">{activeTemplate.name}</span>. Kiểm tra lại các ô rồi bấm Đặt lệnh.
              {activeTemplate.hint && <span className="text-muted-foreground block">{activeTemplate.hint}</span>}
            </p>
          )}
          <Controller
            control={control}
            name="side"
            render={({ field }) => (
              <div className="grid grid-cols-2 gap-2" role="group" aria-label="Chiều lệnh">
                {(['BUY', 'SELL'] as Side[]).map((side) => {
                  const isActive = field.value === side
                  const activeClass =
                    side === 'BUY'
                      ? 'bg-buy text-buy-fg hover:bg-buy/90'
                      : 'bg-sell text-sell-fg hover:bg-sell/90'
                  return (
                    <Button
                      key={side}
                      type="button"
                      variant={isActive ? 'default' : 'outline'}
                      className={cn(isActive && activeClass)}
                      aria-pressed={isActive}
                      onClick={() => field.onChange(side)}
                    >
                      {side === 'BUY' ? 'Mua' : 'Bán'}
                    </Button>
                  )
                })}
              </div>
            )}
          />

          <Controller
            control={control}
            name="lot_type"
            render={({ field }) => (
              <div className="flex flex-col gap-1.5">
                <div className="grid grid-cols-2 gap-2" role="group" aria-label="Loại lô" data-demo-id="lot-toggle">
                  {(['ROUND', 'ODD'] as const).map((lot) => {
                    const isActive = (field.value ?? 'ROUND') === lot
                    return (
                      <Button
                        key={lot}
                        type="button"
                        size="sm"
                        variant={isActive ? 'secondary' : 'ghost'}
                        aria-pressed={isActive}
                        onClick={() => {
                          field.onChange(lot)
                          // Lô lẻ chỉ có lệnh LO.
                          if (lot === 'ODD') setValue('strategy_type', 'LIMIT', { shouldValidate: true })
                        }}
                      >
                        {lot === 'ROUND' ? 'Lô chẵn' : 'Lô lẻ'}
                      </Button>
                    )
                  })}
                </div>
                {field.value === 'ODD' && quoteRules && (
                  <p className="text-muted-foreground text-xs" data-demo-id="odd-lot-hint">
                    Lô lẻ: {quoteRules.rules.lots.odd.min}–{quoteRules.rules.lots.odd.max} CP, chỉ lệnh LO, khớp trong ATO, liên tục và ATC.
                  </p>
                )}
              </div>
            )}
          />

          <div className="grid grid-cols-2 gap-3">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="symbol" className="flex items-center gap-2">
                Mã
                {quote && <BoardBadge quote={quote} />}
                <SymbolStatusBadge quote={quote} />
              </Label>
              <Select value={selectedSymbol} onValueChange={setSelectedSymbol}>
                <SelectTrigger id="symbol" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {symbols.map((symbol) => (
                    <SelectItem key={symbol} value={symbol}>
                      {symbol}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <Controller
              control={control}
              name="strategy_type"
              render={({ field, fieldState }) => (
                <div className="flex flex-col gap-1.5">
                  <Label htmlFor="strategy_type">
                    Loại lệnh
                    <Term id={STRATEGY_TERMS[field.value]} className="text-muted-foreground font-normal">
                      ({STRATEGIES[field.value].label} là gì?)
                    </Term>
                  </Label>
                  <Select
                    value={field.value}
                    onValueChange={(value) => field.onChange(value as StrategyType)}
                  >
                    <SelectTrigger id="strategy_type" className="w-full" aria-invalid={fieldState.invalid}>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {enabledTypes.map((type) => (
                        <SelectItem key={type} value={type}>
                          {STRATEGIES[type].label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <FieldError message={fieldState.error?.message} />
                </div>
              )}
            />
          </div>

          {quote && (
            <dl className="bg-surface-2 grid grid-cols-5 gap-1 rounded-md p-2 text-center text-xs tabular-nums">
              {[
                ['Trần', quote.ceiling_price, PRICE_COLOR.ceiling],
                ['TC', quote.ref_price, PRICE_COLOR.ref],
                ['Sàn', quote.floor_price, PRICE_COLOR.floor],
                [
                  isAuctionSession(symbolSession) ? 'Dự kiến' : 'Khớp',
                  getDisplayPrice(quote),
                  getPriceColor(getDisplayPrice(quote), quote),
                ],
                ['Bước', quoteRules ? getTickSize(tickBase ?? quote.last_price, quoteRules.secType, quoteRules.rules) : 0, ''],
              ].map(([label, price, color], index) => (
                <div key={label}>
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className={cn('font-medium', color as string)}>
                    {/* TC và giá khớp/dự kiến bằng tham chiếu: chip vàng ở theme sáng. */}
                    <span
                      className={cn(
                        'rounded px-1',
                        (index === 1 || index === 3) && priceChipClass(index === 1 ? 'ref' : getPriceLevel(price as number, quote)),
                      )}
                    >
                      {formatNumber(price as number)}
                    </span>
                    {/* Giá khớp/dự kiến: kèm ký hiệu so tham chiếu, không chỉ dựa vào màu. */}
                    {index === 3 && <PriceMark level={getPriceLevel(price as number, quote)} />}
                  </dd>
                </div>
              ))}
              {quoteRules && (
                <p className="text-muted-foreground col-span-5 text-[11px]" data-demo-id="price-band">
                  {SEC_TYPE_LABELS[quoteRules.secType]} · biên ±{quoteRules.rules.priceBand.normal}%
                  {quote.sec_type === 'CW' ? ' (theo mã cơ sở), giá đặt từ ' + formatNumber(quoteRules.rules.minPrice) + 'đ' : ''}
                  {quote.board === null ? ' · Ngừng giao dịch hôm nay' : ` · ${SESSION_LABELS[symbolSession]}`}
                </p>
              )}
              <CallCountdown symbol={quote.symbol} className="text-muted-foreground col-span-5 text-[11px]" />
            </dl>
          )}

          <Controller
            control={control}
            name="account_no"
            render={({ field, fieldState }) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="account_no">Tài khoản</Label>
                {accounts.length > 1 ? (
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="account_no" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {accounts.map((account) => (
                        <SelectItem key={account} value={account}>
                          {account}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <Input id="account_no" value={field.value} readOnly />
                )}
                <FieldError message={fieldState.error?.message} />
              </div>
            )}
          />

          <Controller
            control={control}
            name="total_qty"
            render={({ field, fieldState }) => (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor="total_qty">
                  <Term id="lot">Khối lượng</Term>
                </Label>
                <NumberInput
                  id="total_qty"
                  value={field.value}
                  unit="CP"
                  invalid={fieldState.invalid}
                  onBlur={field.onBlur}
                  onChange={field.onChange}
                />
                <FieldError message={fieldState.error?.message} />
              </div>
            )}
          />

          <StrategyFields control={control} fields={strategy.fields} />

          <div className="grid grid-cols-2 gap-3">
            <Controller
              control={control}
              name="persistence_mode"
              render={({ field }) => (
                <div
                  className={cn(
                    'flex flex-col gap-1.5',
                    persistenceMode === 'DAY' && 'col-span-2',
                  )}
                >
                  <Label htmlFor="persistence_mode">
                    <Term id="persistence-mode">Hiệu lực</Term>
                  </Label>
                  <Select value={field.value} onValueChange={field.onChange}>
                    <SelectTrigger id="persistence_mode" className="w-full">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {PERSISTENCE_MODES.map((mode) => (
                        <SelectItem key={mode} value={mode}>
                          {PERSISTENCE_LABELS[mode]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            />
            {persistenceMode !== 'DAY' && (
              <Controller
                control={control}
                name="valid_to"
                render={({ field, fieldState }) => (
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor="valid_to">Hết hạn</Label>
                    <Input
                      id="valid_to"
                      type="date"
                      value={field.value ?? ''}
                      aria-invalid={fieldState.invalid}
                      onBlur={field.onBlur}
                      onChange={field.onChange}
                    />
                    <FieldError message={fieldState.error?.message} />
                  </div>
                )}
              />
            )}
          </div>

          {strategyType === 'PRO' && (
            <p role="status" data-testid="pro-notice" className="rounded-md bg-status-info-bg p-2 text-xs text-status-info">
              Lệnh PRO (ưu tiên): LO tại giá trần khi mua, giá sàn khi bán, lô chẵn, chỉ đặt trong ATO và ATC. Hiện tại:{' '}
              {SESSION_LABELS[symbolSession]}.
              {quote && ` Giá ưu tiên: ${formatNumber(values.side === 'SELL' ? quote.floor_price : quote.ceiling_price)}.`}
            </p>
          )}

          {strategy.usesMtl && !isMtlAllowed(symbolSession, quoteRules?.rules) && (
            <p role="status" className="rounded-md bg-status-warning-bg p-2 text-xs text-status-warning">
              Hiện tại: {SESSION_LABELS[symbolSession]}. Lệnh {strategy.label} có thể sinh lệnh con MTL, mà MTL
              chỉ hợp lệ trong phiên liên tục. Trong ATO, ATC lệnh con đó được gửi dưới dạng lệnh ATO, ATC.
            </p>
          )}

          {riskReport && <RiskNotice id="risk-failures" failures={riskReport.failures} warnings={riskReport.warnings} />}
          <Button type="submit" disabled={riskBlocked} aria-describedby={riskBlocked ? 'risk-failures' : undefined}>
            Đặt lệnh
          </Button>
          {riskUsage && <RiskUsagePanel results={riskUsage} scope={values.symbol ? `${values.symbol} · ${values.account_no}` : undefined} />}
        </form>

        <ConfirmDialog
          values={pendingValues}
          createdOrder={createOrder.data?.parent_order}
          isPending={createOrder.isPending}
          errorMessage={createOrder.error?.message}
          onConfirm={confirmOrder}
          onClose={closeDialog}
          onOpenOrder={scope.openOrder}
        />
      </CardContent>
    </Card>
  )
}
