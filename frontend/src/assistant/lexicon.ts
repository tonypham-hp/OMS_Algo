// Từ điển từ khóa tiếng Việt của trợ lý. Mọi chuỗi ở đây đã BỎ DẤU và viết thường, khớp với đầu ra của normalize().
import type { Condition } from '@/conditions/types'
import type { PriceType } from './types'

/** Từ chỉ lệnh mua. */
export const BUY_WORDS = ['mua', 'gom', 'nhat'] as const
/** Từ chỉ lệnh bán. */
export const SELL_WORDS = ['ban', 'xa', 'ban ra', 'thanh ly'] as const

/** Từ chỉ hủy lệnh. */
export const CANCEL_WORDS = ['huy', 'cancel', 'thu hoi'] as const
/** Cụm chỉ "lệnh vừa đặt". */
export const LAST_ORDER_PHRASES = ['vua dat', 'vua roi', 'moi dat', 'gan nhat', 'cuoi cung', 'vua gui'] as const

/** Từ chỉ bán toàn bộ. */
export const ALL_WORDS = ['het', 'toan bo', 'tat ca', 'sach'] as const

/** Từ chỉ loại giá. Cụm dài đặt trước để khớp trước. */
export const PRICE_TYPE_WORDS: ReadonlyArray<readonly [string, PriceType]> = [
  ['gia thi truong', 'MP'],
  ['thi truong', 'MP'],
  ['ato', 'ATO'],
  ['atc', 'ATC'],
  ['mtl', 'MP'],
  ['mp', 'MP'],
  ['lo', 'LO'],
]

/** Từ đứng trước giá. */
export const PRICE_MARKERS = ['gia', 'tai', 'o muc', 'muc', '@'] as const

/** Từ chỉ đơn vị cổ phiếu, bỏ qua khi tìm khối lượng. */
export const QTY_UNITS = ['cp', 'co phieu', 'co', 'c', 'cophieu'] as const

/** Từ mở đầu một điều kiện. */
export const CONDITION_STARTERS = ['neu', 'khi', 'luc', 'ma', 'if'] as const

/**
 * Cụm so sánh giá → toán tử của mô hình điều kiện dùng chung. Cụm dài đặt trước.
 * "xuống tới/còn" tính là LTE (chạm mức đó là đủ); "dưới" là LT (phải thấp hơn hẳn).
 */
export const COMPARATORS: ReadonlyArray<readonly [string, Condition['operator']]> = [
  ['thap hon hoac bang', 'LTE'],
  ['nho hon hoac bang', 'LTE'],
  ['cao hon hoac bang', 'GTE'],
  ['lon hon hoac bang', 'GTE'],
  ['xuong duoi', 'LT'],
  ['giam xuong duoi', 'LT'],
  ['xuong toi', 'LTE'],
  ['xuong con', 'LTE'],
  ['giam xuong', 'LTE'],
  ['giam toi', 'LTE'],
  ['len tren', 'GT'],
  ['len toi', 'GTE'],
  ['tang len', 'GTE'],
  ['tang toi', 'GTE'],
  ['thap hon', 'LT'],
  ['nho hon', 'LT'],
  ['cao hon', 'GT'],
  ['lon hon', 'GT'],
  ['duoi', 'LT'],
  ['vuot', 'GT'],
  ['tren', 'GT'],
  ['<=', 'LTE'],
  ['>=', 'GTE'],
  ['<', 'LT'],
  ['>', 'GT'],
]

/** Cụm chỉ mức giá nhưng chưa nói lên hay xuống. */
export const AMBIGUOUS_COMPARATORS = ['cham', 'bang', 'dat', 'toi', 've'] as const

/** Cụm chỉ phạm vi "trong ngày": hiểu là lệnh có hiệu lực trong phiên. */
export const DAY_SCOPE_PHRASES = ['trong phien hom nay', 'trong phien', 'trong ngay', 'hom nay', 'phien nay'] as const

/** Từ thường gặp, không phải mã chứng khoán, khi tìm mã chưa có trong danh mục. */
export const NON_SYMBOL_WORDS = new Set([
  'mua', 'ban', 'dat', 'lenh', 'gia', 'neu', 'khi', 'het', 'huy', 'cho', 'toi', 'minh', 'xin', 'vui', 'long', 'cp', 'co', 'phieu',
  'trong', 'phien', 'hom', 'nay', 'ngay', 'xuong', 'len', 'duoi', 'tren', 'cham', 'vua', 'cai', 'thi', 'voi', 'tai', 'muc', 'va',
  'ato', 'atc', 'mp', 'lo', 'mtl', 'gium', 'giup', 'hay', 'nhe', 'nha', 'la', 'cua', 'mot', 'hai', 'ba', 'bon', 'nam', 'thoi',
  'tiet', 'troi', 'the', 'nao', 'xin', 'chao', 'cam', 'on', 'ban', 'oi', 'giam', 'tang', 'vuot', 'nho', 'lon', 'cao', 'thap', 'hon',
  'bang', 'toan', 'bo', 'tat', 'ca', 'sach', 'dang', 'thanh', 'ly', 'gom', 'xa', 'ra', 'moi', 'gan', 'nhat', 'cuoi', 'cung', 'gui',
  'thu', 'hoi', 'cancel', 'if', 'luc', 'ma', 'con', 'thi', 'truong',
])

/** Câu mẫu hiển thị khi chưa hiểu. */
export const EXAMPLE_SENTENCES = [
  'mua 1000 FPT giá 118',
  'bán 500 HPG giá 26.5',
  'đặt lệnh mua 500 HPG ATO',
  'bán hết MWG giá 62',
  'mua 2000 VNM nếu giá xuống dưới 80 trong phiên hôm nay',
  'hủy lệnh vừa đặt',
] as const
