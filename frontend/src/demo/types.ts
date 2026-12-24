import type { ExecutionReport, OrderEngine } from '@/mocks/engine'
import type { MarketTape } from '@/mocks/marketTape'
import type { MarketSimulator } from '@/mocks/simulator'
import type { BasketLeg, BasketSubmission } from '@/baskets/basket'
import type {
  ChildOrder,
  Execution,
  OrderCondition,
  OrderEvent,
  ParentOrder,
  Side,
  StrategyType,
} from '@/types'

// Chế độ Demo: kịch bản là DỮ LIỆU (src/demo/scenarios), bộ chạy (runner.ts) đọc và thực hiện.
// Không file nào trong src/demo (trừ phần gắn vào app) phụ thuộc React, để chạy được trong Vitest.

/** Những gì một kịch bản được điều khiển: engine, bộ giả lập giá, băng tick, tài khoản đặt lệnh. */
export interface DemoEnv {
  engine: OrderEngine
  simulator: MarketSimulator
  tape: MarketTape
  /** Tài khoản đặt lệnh của kịch bản (tài khoản đầu tiên của người đang đăng nhập). */
  account: string
  /** user_id ghi vào OrderEvent khi kịch bản thao tác thay người dùng. */
  userId: string
}

/** Chỉ tới một lệnh con: lệnh cha theo tên đã lưu, và lệnh con thứ n (từ 1), mới nhất, hoặc đang chờ khớp. */
export interface ChildRef {
  order: string
  child: number | 'last' | 'open'
}

export interface PlaceOrderParams {
  /** Tên để các bước sau chỉ tới lệnh này, ví dụ "order". */
  ref: string
  symbol: string
  side: Side
  strategy_type: StrategyType
  total_qty: number
  limit_price: number | null
  /** Tham số chiến lược. Chuỗi dạng hh:mm là TIME, còn lại là INTEGER. */
  parameters: Record<string, number | string>
  /** Lô lẻ (1–99 CP, chỉ LO). */
  lot_type?: 'ROUND' | 'ODD'
  /** Lệnh GTD (Đợt 12.4): hiệu lực tới ngày giao dịch thứ `tradingDays` kể từ ngày mô phỏng hiện tại. Không có là lệnh trong ngày. */
  persistence?: { mode: 'GTD'; tradingDays: number }
  /** Lệnh này phải bị từ chối: lưu câu lỗi vào ctx.lastError thay vì dừng kịch bản. */
  expectError?: boolean
}

/**
 * Thao tác trên Bàn làm việc (Đợt 10A, kịch bản 13). Phần giao diện đi qua cầu nối của trang (src/workspace/demoBridge.ts);
 * phần dữ liệu (đặt lệnh) vẫn qua engine như mọi kịch bản. Phím tắt không bao giờ gửi lệnh: `submitTicket` là bước
 * "bấm Đặt lệnh rồi Xác nhận".
 */
export type WorkspaceDemoOp =
  | { op: 'preset'; preset: 'basic' | 'pro'; symbol: string }
  | { op: 'selectSymbol'; symbol: string }
  | { op: 'openTicket'; side: Side }
  | { op: 'fillTicket'; strategy_type: StrategyType; total_qty: number; limit_price: number }
  | { op: 'submitTicket'; order: PlaceOrderParams }
  | { op: 'openOrder'; order: string }

export type DemoAction =
  | { type: 'note' }
  | { type: 'workspace'; params: WorkspaceDemoOp }
  | { type: 'placeOrder'; params: PlaceOrderParams }
  /** Một hoặc nhiều lần khớp của thị trường; giữa các lần tua `everySeconds` giây. */
  | { type: 'trade'; params: { symbol: string; price: number; qty: number; repeat?: number; everySeconds?: number } }
  | { type: 'setDepth'; params: { symbol: string; asks: Array<[number, number]>; bids: Array<[number, number]> } }
  | { type: 'advance'; params: { seconds: number } }
  | { type: 'jumpTo'; params: { time: string } }
  | { type: 'injectTimeout'; params: { order: string; afterCore: boolean } }
  | { type: 'injectReject'; params: { order: string } }
  | { type: 'duplicateFill'; params: { order: string } }
  | { type: 'staleFeed'; params: { on: boolean } }
  | { type: 'reconcileNow'; params: ChildRef }
  /** Core báo khớp lệnh con: mặc định khớp hết phần còn lại, tại giá của lệnh con. */
  | { type: 'coreFill'; params: ChildRef & { qty?: number; price?: number } }
  | { type: 'coreCancelChild'; params: ChildRef }
  /** Core khớp lần lượt từng lệnh con đang chờ cho tới khi lệnh cha đủ KL. */
  | { type: 'fillUntilDone'; params: { order: string } }
  /** Core khớp hết mọi lệnh con đang chờ của lệnh (một lượt, không chờ sinh lệnh con mới). */
  | { type: 'fillOpen'; params: { order: string } }
  | { type: 'pause' | 'resume' | 'cancel'; params: { order: string } }
  /** Ghi lại số lệnh con hiện có của lệnh, để check so sánh về sau. */
  | { type: 'mark'; params: { key: string; order: string } }
  /** OMS sập: ghi trạng thái ra "đĩa" rồi xóa sạch bộ nhớ engine. */
  | { type: 'crash' }
  /** Core khớp trong lúc OMS đang tắt: báo khớp được giữ lại, chưa tới OMS. */
  | { type: 'coreFillWhileDown'; params: ChildRef & { qty: number; price: number } }
  /** OMS bật lại: nạp trạng thái từ "đĩa". */
  | { type: 'restore' }
  /** Đối soát với Core sau khi bật lại: nhận các báo khớp bị lỡ. */
  | { type: 'replayMissedFills' }
  /** Đổi ngày mô phỏng (YYYY-MM-DD): chốt ngày cũ, bảng giá dựng theo luật của ngày mới. */
  | { type: 'setDate'; params: { date: string } }
  /** Sửa lệnh (một lần một trường theo KRX). expectError: phải bị từ chối, lưu câu lỗi vào ctx.lastError. */
  | { type: 'amend'; params: { order: string; total_qty?: number; limit_price?: number; expectError?: boolean } }
  /** Vận hành tạm ngừng / cho giao dịch lại một mã (Đợt 8B). */
  | { type: 'haltSymbol' | 'resumeSymbol'; params: { symbol: string } }
  /** Gửi lệnh thỏa thuận; `ref` để các bước sau chỉ tới deal. expectError: phải bị từ chối. */
  | {
      type: 'putThrough'
      params: { ref: string; symbol: string; side: Side; qty: number; price: number; counterparty?: string; expectError?: boolean }
    }
  /** Bên đối ứng (mô phỏng) xác nhận / từ chối, hoặc hủy lệnh thỏa thuận. */
  | { type: 'confirmPutThrough' | 'rejectPutThrough' | 'cancelPutThrough'; params: { ref: string; expectError?: boolean } }
  /** Đợt 12.2: tạo cảnh báo giá cho mã (`ref` là tên để các bước sau chỉ tới cảnh báo). */
  | { type: 'alert'; params: { ref: string; symbol: string; operator: 'GTE' | 'LTE'; value: number } }
  /** Đợt 12.2–12.3: xét cảnh báo với giá hiện tại như bộ chạy cảnh báo của app, kích hoạt thì đẩy thông báo. */
  | { type: 'fireAlerts' }
  /** Đợt 12.5: đặt TP/SL theo % giá vốn cho vị thế mẫu đầu tiên của tài khoản; `ref` trỏ tới vị thế (tài khoản-mã). */
  | { type: 'tpsl'; params: { ref: string; tp_pct: number; sl_pct: number } }
  /** Đợt 12.6: gửi một rổ lệnh. `ref` là mã rổ; mã lệnh từng lệnh trong rổ lưu ở `<ref>_L1`, `<ref>_L2`… */
  | { type: 'basketSubmit'; params: { ref: string; name: string; legs: Array<Omit<BasketLeg, 'id'>> } }
  /** Đợt 12.6: hủy cả rổ (chỉ lệnh còn hiệu lực). */
  | { type: 'basketCancel'; params: { ref: string } }

/** Dữ liệu riêng của một lần chạy kịch bản. */
export interface DemoContext {
  /** Tên → mã lệnh cha thật. */
  refs: Record<string, string>
  /** Số liệu ghi lại bằng action `mark`. */
  marks: Record<string, number>
  /** Trạng thái engine đã ghi ra "đĩa" lúc sập (JSON). */
  disk: string | null
  /** Ảnh dữ liệu lệnh ngay trước khi sập, để so với sau khi khôi phục. */
  beforeCrash: string | null
  /** Báo khớp Core gửi trong lúc OMS tắt. */
  missedReports: ExecutionReport[]
  /** Đếm để sinh mã khớp duy nhất cho báo khớp do kịch bản tạo. */
  matchSequence: number
  /** Rổ lệnh đã gửi theo tên (Đợt 12.6). */
  baskets: Record<string, BasketSubmission>
  /** Câu lỗi của thao tác gần nhất được chờ là bị từ chối (expectError). */
  lastError?: string | null
}

/** Dữ liệu đưa vào check: đọc thẳng từ engine sau khi bước chạy xong. */
export interface DemoState {
  env: DemoEnv
  ctx: DemoContext
  orders: ParentOrder[]
  children: ChildOrder[]
  executions: Execution[]
  events: OrderEvent[]
  conditions: OrderCondition[]
  simSeconds: number
}

export interface Check {
  label: string
  fn: (state: DemoState) => boolean
}

export interface Step {
  id: string
  /** 1–2 câu tiếng Việt, giải thích VÌ SAO hệ thống làm vậy. */
  caption: string
  action: DemoAction
  /** Màn cần mở, có thể chứa {order}, {child:order:2}… */
  route?: string
  /** data-demo-id của phần tử cần tô sáng, cùng cú pháp như route. */
  highlight?: string
  /** Thời gian chờ cho người xem đọc trước khi sang bước sau (ms thật, ở tốc độ x1). */
  waitMs?: number
  /** Số nhịp giả lập tối đa chờ engine ổn định sau action. 0: không chờ. Mặc định 120. */
  settle?: number
  checks?: Check[]
}

export interface Scenario {
  id: string
  /** Số thứ tự hiển thị: Scenario 1…6. */
  number: number
  title: string
  summary: string
  tcRefs: string[]
  /** Seed của random trong engine, để mỗi lần chạy cho cùng kết quả. */
  seed: number
  /** Chuẩn bị thị trường trước bước đầu tiên (giờ, giá). */
  setup: (env: DemoEnv) => void
  steps: Step[]
}
