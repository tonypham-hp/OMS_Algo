const costFormatter = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 })

/** Giá vốn có thể lẻ (bình quân nhiều lần mua): hiện tối đa 2 số thập phân, kiểu Việt Nam. */
export const formatCost = (value: number) => costFormatter.format(value)
