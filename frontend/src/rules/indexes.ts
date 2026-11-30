// Rổ chỉ số cho tab Bảng giá (Đợt 11A). DANH SÁCH MÔ PHỎNG: chỉ gồm các mã có trong bộ giả lập, KHÔNG phải rổ VN30 thật
// do Sở công bố (rổ thật 30 mã, xét lại định kỳ). Khi có backend: lấy rổ theo ngày từ API.
export const VN30_MEMBERS: readonly string[] = ['ACB', 'FPT', 'HPG', 'MBB', 'MWG', 'SSI', 'TCB', 'VCB', 'VHM', 'VNM']

export const isVn30 = (symbol: string) => VN30_MEMBERS.includes(symbol)
