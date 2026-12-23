// Vị thế nắm giữ của một tài khoản (Đợt 12.5). `avg_cost` là giá vốn trung bình, gốc tính TP/SL.

export interface Position {
  account_no: string
  symbol: string
  /** Khối lượng đang nắm giữ, cổ phiếu. */
  qty: number
  /** Giá vốn trung bình, đồng/CP. Có thể là số lẻ (bình quân nhiều lần mua). */
  avg_cost: number
}
