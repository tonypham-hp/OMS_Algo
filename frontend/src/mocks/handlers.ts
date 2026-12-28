import type { JsonBodyType } from 'msw'
import { http, HttpResponse } from 'msw/http'
import { formatClock } from '@/lib/format'
import { getPauseReason } from '@/pages/OrderDetail/pauseReason'
import type {
  ChangeRequestFilter,
  ChangeRequestStatus,
  CreateChangeRequest,
  CreateOrderRequest,
  CreatePutThroughRequest,
  DashboardData,
  DecideChangeRequest,
  DemoUser,
  FaultTargetRequest,
  KillSwitchRequest,
  Notification,
  OrderDetailData,
  OrderPriceField,
  ParentOrder,
  ReopenOrderRequest,
  RepriceOrderRequest,
  SystemParameterCode,
  UpdateOrderRequest,
} from '@/types'
import { apiGroupOf, getE2eFlags } from '@/testing/e2eHooks'
import { isAlgoKind, type AlgoOverviewItem } from '@/algo/types'
import { canSeeAccount, canSeeOrder } from './access'
import { DEMO_USERS } from './data'
import { positionsForUser } from './seedPositions'
import { EngineError } from './engine'
import { buildHistory, createReconApi, parseRange, type ReconDecisionBody } from './historyApi'
import { buildExecutionReport, getOrderMarketStats, type ReportSource } from './report'
import { configStore, marketTape, orderEngine, persistConfig } from './runtime'
import { marketSimulator } from './simulator'
import { getExperimentalPack, listPacks, resolveRules, setExperimentalPack } from '@/rules/registry'
import type { Board } from '@/rules/types'
import type { RulePacksResponse } from '@/services/rules.service'

/** Gói luật cho trang Luật giao dịch: mọi pack, pack đang áp dụng theo ngày mô phỏng, pack thử nghiệm đang nạp. */
function rulePacksResponse(): RulePacksResponse {
  const date = marketSimulator.getState().trading_date
  const active: Partial<Record<Board, string>> = {}
  for (const board of ['STO', 'STX', 'UPX'] as const) {
    const pack = resolveRules(board, date)
    if (pack) active[board] = pack.id
  }
  return { trading_date: date, packs: listPacks(), active, experimental_id: getExperimentalPack()?.id ?? null }
}

function getUser(request: Request): DemoUser | undefined {
  const username = request.headers.get('X-User-Id')
  return DEMO_USERS.find((user) => user.username === username)
}


/** Số event gần nhất trả về cho Trung tâm lệnh và chuông thông báo. */
const DASHBOARD_EVENT_LIMIT = 200

/** Đối soát trên engine dùng chung, theo đồng hồ giả lập. */
const reconApi = createReconApi(orderEngine, () => simNow(), () => marketSimulator.getState().trading_date)

function buildDashboard(user: DemoUser): DashboardData {
  const orders = orderEngine.listOrders().filter((order) => canSeeOrder(user, order))
  const visible = new Set(orders.map((order) => order.parent_order_id))
  const snapshots: DashboardData['snapshots'] = {}
  const pauseReasons: DashboardData['pause_reasons'] = {}
  for (const order of orders) {
    const id = order.parent_order_id
    const snapshot = orderEngine.getSnapshot(id)
    if (snapshot) snapshots[id] = snapshot
    const reason = order.status === 'PAUSED_SYSTEM' ? getPauseReason(orderEngine.getNotifications(id)) : null
    if (reason) pauseReasons[id] = reason
  }
  return {
    trading_date: marketSimulator.getState().trading_date,
    orders,
    children: orderEngine.listChildren().filter((child) => visible.has(child.parent_order_id)),
    executions: orderEngine.listExecutions().filter((item) => visible.has(item.parent_order_id)),
    snapshots,
    pause_reasons: pauseReasons,
    events: orderEngine
      .listEvents()
      .filter((event) => visible.has(event.parent_order_id))
      .slice(-DASHBOARD_EVENT_LIMIT),
    open_recon_count: reconApi.openCount(user),
  }
}

/** Thời điểm hiện tại theo đồng hồ giả lập, cùng dạng với OrderEvent.event_time. */
function simNow() {
  const state = marketSimulator.getState()
  return `${state.trading_date}T${formatClock(state.sim_seconds)}`
}

function reportSource(): ReportSource {
  return {
    tradingDate: marketSimulator.getState().trading_date,
    now: simNow(),
    orders: orderEngine.listOrders(),
    children: orderEngine.listChildren(),
    executions: orderEngine.listExecutions(),
    getSnapshot: orderEngine.getSnapshot,
    listTicks: marketTape.list,
  }
}

function errorResponse(message: string, status: number, errors?: EngineError['errors']) {
  return HttpResponse.json(errors ? { message, errors } : { message }, { status })
}

/** Khung chung của các thao tác trên một lệnh: kiểm tra quyền, đổi lỗi nghiệp vụ thành phản hồi HTTP. */
function handleOrderAction(
  request: Request,
  parentOrderId: string,
  action: (username: string) => ParentOrder | OrderPriceField[] | Notification[] | OrderDetailData,
) {
  const user = getUser(request)
  if (!user) return errorResponse('Chưa đăng nhập', 401)
  try {
    if (!canSeeOrder(user, orderEngine.getOrder(parentOrderId))) {
      return errorResponse('Không tìm thấy lệnh', 404)
    }
    return HttpResponse.json(action(user.username))
  } catch (error) {
    if (error instanceof EngineError) return errorResponse(error.message, error.status, error.errors)
    throw error
  }
}

/** Khung chung của API lịch sử và đối soát: đổi lỗi nghiệp vụ (kể cả thiếu quyền) thành phản hồi HTTP. */
function handleUser(request: Request, action: (user: DemoUser) => unknown) {
  const user = getUser(request)
  if (!user) return errorResponse('Chưa đăng nhập', 401)
  try {
    return HttpResponse.json(action(user) as JsonBodyType)
  } catch (error) {
    if (error instanceof EngineError) return errorResponse(error.message, error.status, error.errors)
    throw error
  }
}

/** Khung chung của API vận hành: chỉ role OPS được gọi. */
function handleOps(request: Request, action: (username: string) => unknown) {
  const user = getUser(request)
  if (!user) return errorResponse('Chưa đăng nhập', 401)
  if (user.role !== 'OPS') return errorResponse('Không có quyền vận hành', 403)
  try {
    return HttpResponse.json(action(user.username) as JsonBodyType)
  } catch (error) {
    if (error instanceof EngineError) return errorResponse(error.message, error.status, error.errors)
    throw error
  }
}

/** Thao tác đổi cấu hình: lưu ngay sau khi thành công. */
function handleConfigChange(request: Request, action: (username: string) => unknown) {
  const response = handleOps(request, action)
  if (response.ok) persistConfig()
  return response
}

/** Chỉ khi test e2e: làm chậm hoặc làm lỗi một nhóm API để kiểm LoadingState, ErrorState. Không trả gì thì đi tiếp. */
function createE2eFaultHandlers() {
  const flags = getE2eFlags()
  if (!flags || (flags.fail.length === 0 && flags.delay === 0)) return []
  return [
    http.all('*/api/*', async ({ request }) => {
      if (flags.delay > 0) await new Promise((resolve) => setTimeout(resolve, flags.delay))
      const group = apiGroupOf(request.url)
      if (group && flags.fail.includes(group)) return errorResponse('Lỗi giả lập khi test', 500)
      return undefined
    }),
  ]
}

/** Bản build không có nhánh này: import.meta.env.DEV là hằng false nên bundler bỏ cả hàm. */
const e2eFaultHandlers = import.meta.env.DEV ? createE2eFaultHandlers() : []

export const handlers = [
  ...e2eFaultHandlers,
  http.get('*/api/config/parameters', ({ request }) => handleOps(request, () => configStore.listParameters())),

  // Trang Luật giao dịch (chỉ OPS, chỉ đọc). Nạp pack thử nghiệm để chứng minh đổi lịch phiên không cần sửa code.
  http.get('*/api/rules', ({ request }) => handleOps(request, () => rulePacksResponse())),
  http.post('*/api/rules/experimental', async ({ request }) => {
    const body = (await request.json()) as { pack_id: string | null }
    return handleOps(request, () => {
      try {
        setExperimentalPack(body.pack_id)
      } catch (error) {
        throw new EngineError(error instanceof Error ? error.message : 'Không nạp được pack', 422)
      }
      // Phát lại trạng thái để đồng hồ phiên tính lại theo pack mới ngay.
      marketSimulator.refresh()
      return rulePacksResponse()
    })
  }),

  http.get('*/api/config/requests', ({ request }) => {
    const params = new URL(request.url).searchParams
    const filter: ChangeRequestFilter = {
      parameter_code: (params.get('parameter_code') as SystemParameterCode | null) ?? undefined,
      user: params.get('user') ?? undefined,
      status: (params.get('status') as ChangeRequestStatus | null) ?? undefined,
    }
    return handleOps(request, () => configStore.listRequests(filter))
  }),

  http.post('*/api/config/requests', async ({ request }) => {
    const body = (await request.json()) as CreateChangeRequest
    return handleConfigChange(request, (username) => configStore.createRequest(body, username))
  }),

  http.post('*/api/config/requests/:id/approve', async ({ request, params }) => {
    const { note } = (await request.json()) as DecideChangeRequest
    return handleConfigChange(request, (username) => configStore.approveRequest(String(params.id), note ?? '', username))
  }),

  http.post('*/api/config/requests/:id/reject', async ({ request, params }) => {
    const { note } = (await request.json()) as DecideChangeRequest
    return handleConfigChange(request, (username) => configStore.rejectRequest(String(params.id), note ?? '', username))
  }),

  /** Form đặt lệnh cần luật đặt lệnh, nên mọi người dùng đã đăng nhập đều đọc được. */
  http.get('*/api/config/order-rules', ({ request }) => {
    if (!getUser(request)) return errorResponse('Chưa đăng nhập', 401)
    return HttpResponse.json(configStore.getOrderRules())
  }),

  http.get('*/api/ops/overview', ({ request }) =>
    handleOps(request, () => ({
      ...orderEngine.getOpsOverview(),
      feed_fault_active: marketSimulator.isFeedStale(),
    })),
  ),

  http.post('*/api/ops/faults/reject', async ({ request }) => {
    const { parent_order_id, reject_code } = (await request.json()) as FaultTargetRequest
    return handleOps(request, () => orderEngine.injectRejectNext(parent_order_id, reject_code))
  }),

  http.post('*/api/ops/faults/timeout-before-core', async ({ request }) => {
    const { parent_order_id } = (await request.json()) as FaultTargetRequest
    return handleOps(request, () => orderEngine.injectTimeout(parent_order_id, 'TIMEOUT_BEFORE_CORE'))
  }),

  http.post('*/api/ops/faults/timeout-after-core', async ({ request }) => {
    const { parent_order_id } = (await request.json()) as FaultTargetRequest
    return handleOps(request, () => orderEngine.injectTimeout(parent_order_id, 'TIMEOUT_AFTER_CORE'))
  }),

  http.post('*/api/ops/orders/:id/reopen', async ({ request, params }) => {
    const { reason } = (await request.json()) as ReopenOrderRequest
    return handleOps(request, (username) => orderEngine.reopenOrder(String(params.id), reason, username))
  }),

  http.post('*/api/ops/children/:id/reconcile', ({ request, params }) =>
    handleOps(request, (username) => orderEngine.reconcileChildNow(String(params.id), username)),
  ),

  http.post('*/api/ops/faults/duplicate-fill', async ({ request }) => {
    const { parent_order_id } = (await request.json()) as FaultTargetRequest
    return handleOps(request, () => orderEngine.injectDuplicateFill(parent_order_id))
  }),

  // Tạm ngừng / giao dịch lại một mã (mô phỏng, chỉ OPS). Engine tự tạm dừng, chạy lại lệnh cha của mã ở nhịp kế tiếp.
  http.post('*/api/ops/symbols/:symbol/:action', ({ request, params }) =>
    handleOps(request, () => {
      const symbol = String(params.symbol)
      try {
        if (params.action === 'halt') marketSimulator.haltSymbol(symbol)
        else if (params.action === 'resume') marketSimulator.resumeSymbol(symbol)
        else throw new Error('Thao tác không hợp lệ')
      } catch (error) {
        throw new EngineError(error instanceof Error ? error.message : 'Không đổi được trạng thái mã', 409)
      }
      return marketSimulator.getState().quotes.find((quote) => quote.symbol === symbol)
    }),
  ),

  http.post('*/api/ops/faults/market-data', async ({ request }) => {
    const { stale } = (await request.json()) as { stale: boolean }
    return handleOps(request, () => {
      marketSimulator.setFeedStale(stale)
      return { stale }
    })
  }),

  http.post('*/api/ops/kill-switch', async ({ request }) => {
    const body = (await request.json()) as KillSwitchRequest
    return handleOps(request, (username) => orderEngine.activateKillSwitch(body, username))
  }),

  http.post('*/api/ops/kill-switch/release', async ({ request }) => {
    const body = (await request.json()) as KillSwitchRequest
    return handleOps(request, () => orderEngine.releaseKillSwitch(body))
  }),

  http.get('*/api/auth/demo-users', () => HttpResponse.json(DEMO_USERS)),

  http.post('*/api/auth/login', async ({ request }) => {
    const { username } = (await request.json()) as { username: string }
    const user = DEMO_USERS.find((item) => item.username === username)
    if (!user) return errorResponse('Tài khoản không tồn tại', 401)
    return HttpResponse.json(user)
  }),

  http.get('*/api/dashboard', ({ request }) => {
    const user = getUser(request)
    if (!user) return errorResponse('Chưa đăng nhập', 401)
    return HttpResponse.json(buildDashboard(user))
  }),

  http.get('*/api/reports/execution-quality', ({ request }) => {
    const user = getUser(request)
    if (!user) return errorResponse('Chưa đăng nhập', 401)
    return HttpResponse.json(buildExecutionReport(user, reportSource()))
  }),

  http.get('*/api/history', ({ request }) =>
    handleUser(request, (user) => buildHistory(orderEngine, user, marketSimulator.getState().trading_date)),
  ),

  http.get('*/api/reconciliation', ({ request }) => {
    const params = new URL(request.url).searchParams
    const range = parseRange(params.get('from'), params.get('to'), marketSimulator.getState().trading_date)
    return handleUser(request, (user) => reconApi.get(user, range))
  }),

  http.post('*/api/reconciliation/run', async ({ request }) => {
    const body = (await request.json()) as { from?: string; to?: string }
    const range = parseRange(body.from, body.to, marketSimulator.getState().trading_date)
    return handleUser(request, (user) => reconApi.run(user, range))
  }),

  http.post('*/api/reconciliation/decisions', async ({ request }) => {
    const body = (await request.json()) as ReconDecisionBody
    return handleUser(request, (user) => reconApi.decide(user, body))
  }),

  http.get('*/api/orders', ({ request }) => {
    const user = getUser(request)
    if (!user) return errorResponse('Chưa đăng nhập', 401)
    const orders = orderEngine
      .listOrders()
      .filter((order) => canSeeOrder(user, order))
      .sort((a, b) => b.created_at.localeCompare(a.created_at))
    return HttpResponse.json(orders)
  }),

  // ===== Vị thế và giá vốn (Đợt 12.5) =====
  http.get('*/api/positions', ({ request }) => handleUser(request, (user) => positionsForUser(user))),

  // ===== Lệnh thỏa thuận (Đợt 8B) =====
  http.get('*/api/put-through', ({ request }) =>
    handleUser(request, (user) => {
      const deals = orderEngine.listPutThroughs().filter((deal) => canSeeAccount(user, deal.account_no))
      const ids = new Set(deals.map((deal) => deal.deal_id))
      return { deals, events: orderEngine.listPutThroughEvents().filter((event) => ids.has(event.parent_order_id)) }
    }),
  ),
  http.post('*/api/put-through', async ({ request }) => {
    const body = (await request.json()) as CreatePutThroughRequest
    return handleUser(request, (user) => {
      if (!canSeeAccount(user, body.account_no)) throw new EngineError('Không có quyền đặt lệnh trên tài khoản này', 403)
      return orderEngine.createPutThrough(body, user.username)
    })
  }),
  http.post('*/api/put-through/:id/:action', ({ request, params }) =>
    handleUser(request, (user) => {
      const id = String(params.id)
      const deal = orderEngine.listPutThroughs().find((item) => item.deal_id === id)
      if (!deal || !canSeeAccount(user, deal.account_no)) throw new EngineError('Không tìm thấy lệnh thỏa thuận', 404)
      switch (params.action) {
        // Bên đối ứng là mô phỏng: người xem được lệnh bấm thay bên đối ứng.
        case 'confirm':
          return orderEngine.confirmPutThrough(id, 'DOI_UNG')
        case 'reject':
          return orderEngine.rejectPutThrough(id, 'DOI_UNG')
        case 'cancel':
          return orderEngine.cancelPutThrough(id, user.username)
        default:
          throw new EngineError('Thao tác không hợp lệ', 400)
      }
    }),
  ),

  http.post('*/api/orders', async ({ request }) => {
    const user = getUser(request)
    if (!user) return errorResponse('Chưa đăng nhập', 401)
    const body = (await request.json()) as CreateOrderRequest
    // Engine kiểm tra lại bằng đúng luật của form (src/rules/validate.ts): giá có thể đã đổi từ lúc người dùng nhập.
    try {
      return HttpResponse.json({ parent_order: orderEngine.createOrder(body, user.username) }, { status: 201 })
    } catch (error) {
      if (error instanceof EngineError) return errorResponse(error.message, error.status, error.errors)
      throw error
    }
  }),

  http.patch('*/api/orders/:id', async ({ request, params }) => {
    const body = (await request.json()) as UpdateOrderRequest
    return handleOrderAction(request, String(params.id), (username) =>
      orderEngine.updateOrder(String(params.id), body, username),
    )
  }),

  http.get('*/api/orders/:id', ({ request, params }) =>
    handleOrderAction(request, String(params.id), () => orderEngine.getOrder(String(params.id))),
  ),

  http.get('*/api/orders/:id/detail', ({ request, params }) =>
    handleOrderAction(request, String(params.id), () => {
      const id = String(params.id)
      const snapshot = orderEngine.getSnapshot(id) ?? null
      return {
        parameters: orderEngine.getParameters(id),
        children: orderEngine.getChildren(id),
        executions: orderEngine.getExecutions(id),
        snapshot,
        events: orderEngine.getEvents(id),
        market: getOrderMarketStats(orderEngine.getOrder(id), snapshot, simNow(), marketTape.list),
      }
    }),
  ),

  http.get('*/api/orders/:id/notifications', ({ request, params }) =>
    handleOrderAction(request, String(params.id), () => orderEngine.getNotifications(String(params.id))),
  ),

  http.get('*/api/orders/:id/price-fields', ({ request, params }) =>
    handleOrderAction(request, String(params.id), () => orderEngine.getRepriceFields(String(params.id))),
  ),

  http.post('*/api/orders/:id/reprice', async ({ request, params }) => {
    const body = (await request.json()) as RepriceOrderRequest
    return handleOrderAction(request, String(params.id), (username) =>
      orderEngine.repriceOrder(String(params.id), body, username),
    )
  }),

  // ===== Giám sát lệnh thuật toán (Đợt 14) =====
  // Mọi lệnh TWAP/VWAP/POV người dùng được xem, kèm tham số, lệnh con và KL thị trường (POV) để tính tiến độ ở client.
  http.get('*/api/algo/overview', ({ request }) =>
    handleUser(request, (user): AlgoOverviewItem[] =>
      orderEngine
        .listOrders()
        .filter((order) => isAlgoKind(order.strategy_type) && order.status !== 'DRAFT' && canSeeOrder(user, order))
        .sort((a, b) => b.created_at.localeCompare(a.created_at))
        .map((order) => {
          const id = order.parent_order_id
          const stats = order.strategy_type === 'POV' ? getOrderMarketStats(order, orderEngine.getSnapshot(id) ?? null, simNow(), marketTape.list) : null
          return { order, parameters: orderEngine.getParameters(id), children: orderEngine.getChildren(id), market_volume: stats?.volume ?? null }
        }),
    ),
  ),

  http.patch('*/api/orders/:id/algo-parameters', async ({ request, params }) => {
    const body = (await request.json()) as { participation_pct: number; max_pct?: number }
    return handleOrderAction(request, String(params.id), (username) =>
      orderEngine.updateAlgoParameters(String(params.id), { participationPct: body.participation_pct, maxPct: body.max_pct }, username),
    )
  }),

  http.post('*/api/orders/:id/pause', ({ request, params }) =>
    handleOrderAction(request, String(params.id), (username) =>
      orderEngine.pauseOrder(String(params.id), username),
    ),
  ),

  http.post('*/api/orders/:id/resume', ({ request, params }) =>
    handleOrderAction(request, String(params.id), (username) =>
      orderEngine.resumeOrder(String(params.id), username),
    ),
  ),

  http.post('*/api/orders/:id/cancel', ({ request, params }) =>
    handleOrderAction(request, String(params.id), (username) =>
      orderEngine.cancelOrder(String(params.id), username),
    ),
  ),
]
