// Ngành của mã cho bộ lọc Bảng giá (Đợt 11A). Phân ngành MÔ PHỎNG, gọn cho demo (không theo chuẩn ICB đầy đủ).
// Mã không có trong bảng (mã giả của benchmark, mã mới): "Khác".
export const SECTORS = ['Ngân hàng', 'Chứng khoán', 'Công nghệ', 'Thép', 'Bán lẻ', 'Bất động sản', 'Thực phẩm', 'Quỹ ETF', 'Chứng quyền', 'Khác'] as const
export type Sector = (typeof SECTORS)[number]

const SECTOR_OF: Readonly<Record<string, Sector>> = {
  ACB: 'Ngân hàng',
  MBB: 'Ngân hàng',
  TCB: 'Ngân hàng',
  VCB: 'Ngân hàng',
  SSI: 'Chứng khoán',
  FPT: 'Công nghệ',
  HPG: 'Thép',
  MWG: 'Bán lẻ',
  VHM: 'Bất động sản',
  VNM: 'Thực phẩm',
  XHA: 'Bất động sản',
  XHB: 'Thép',
  XHC: 'Thực phẩm',
  XUA: 'Bán lẻ',
  XUB: 'Chứng khoán',
  XETF30: 'Quỹ ETF',
  CFPT2699: 'Chứng quyền',
  XRS: 'Bất động sản',
}

export const sectorOf = (symbol: string): Sector => SECTOR_OF[symbol] ?? 'Khác'
