# Giấy phép thư viện bên thứ ba

Ghi giấy phép của các gói được thêm vào frontend từ Đợt 9. Gói có từ trước (React, Vite, Tailwind, shadcn/ui, Radix,
React Query, Zustand, Recharts, zod, MSW, Playwright, Vitest…) đều là MIT hoặc Apache-2.0, xem `frontend/package.json`.
Mỗi gói mới đều được kiểm giấy phép từ tarball trên npm **trước khi cài**, và cài đúng phiên bản đã kiểm (không dùng `^`).

## Đợt 14 – Giám sát lệnh thuật toán nâng cao (v0.8.4-dev)

| Gói | Phiên bản | Giấy phép | Loại | Ghi chú |
|---|---|---|---|---|
| `@tanstack/react-table` | 8.21.3 | MIT | dependency | Blotter lệnh cha-con: dữ liệu dạng cây, dòng mở rộng, chọn nhiều dòng |
| `@tanstack/react-virtual` | 3.15.4 | MIT | dependency | Ảo hóa dòng của blotter cha-con (chỉ vẽ dòng đang nhìn thấy) |
| `@tanstack/table-core` | 8.21.3 | MIT | kéo theo | Lõi không phụ thuộc framework của `react-table` |
| `@tanstack/virtual-core` | 3.22.2 | MIT | kéo theo | Lõi không phụ thuộc framework của `react-virtual` |

Đã đọc `LICENSE` trong tarball npm (`npm pack`) của cả 4 gói trước khi cài: "MIT License, Copyright (c) Tanner
Linsley". Cài đúng phiên bản (`--save-exact`, không dùng `^`). `react-table` chọn dòng 8.21.3 (bản ổn định của API
đã dùng rộng rãi) thay vì dòng 9.x mới; cả hai đều MIT và hỗ trợ React 19. Không có bản trả phí, không cần key.

## Đợt 11B – Biểu đồ nến (v0.5.1)

| Gói | Phiên bản | Giấy phép | Loại | Ghi chú |
|---|---|---|---|---|
| `lightweight-charts` | 5.3.0 | Apache-2.0 | dependency | Biểu đồ nến OHLCV và lệnh trên biểu đồ (TradingView Lightweight Charts™) |
| `fancy-canvas` | 2.1.0 | MIT | kéo theo | Phụ thuộc duy nhất của `lightweight-charts` |

Đã đọc `LICENSE` trong tarball npm của `lightweight-charts@5.3.0`: "Apache License, Version 2.0 … Copyright 2023
TradingView, Inc." Tarball **không kèm** tệp `NOTICE`; nội dung ghi công lấy từ tệp `NOTICE` của kho mã TradingView.

**Ghi công bắt buộc** (theo giấy phép, README của gói mục "License" và Apache-2.0 §4(d)): phải ghi TradingView là
đơn vị tạo sản phẩm, kèm liên kết tới <https://www.tradingview.com/>. App đáp ứng ở ba chỗ:
- tệp `NOTICE` ở gốc kho mã (sao lại "attribution notice" của TradingView);
- liên kết <https://www.tradingview.com/> trên trang Giới thiệu (`src/pages/Login/index.tsx`);
- tùy chọn `layout.attributionLogo` bật trên mọi biểu đồ (`src/chart/theme.ts`), hiện logo dẫn tới TradingView
  ngay trên biểu đồ.

Test `src/chart/license.test.ts` kiểm phiên bản khóa đúng (không `^`); `e2e/chart-trading.spec.ts` kiểm tệp `NOTICE`
tồn tại, có liên kết TradingView, và liên kết TradingView hiện trên trang Giới thiệu. Lightweight Charts™ **không có
bản trả phí**, không cần key, không watermark riêng.

## Đợt 11A – Bảng giá (v0.5.0)

| Gói | Phiên bản | Giấy phép | Loại | Ghi chú |
|---|---|---|---|---|
| `ag-grid-community` | 36.3.0 | MIT | dependency | Lưới Bảng giá: ảo hóa dòng/cột, nhóm cột, ghim, kéo/đổi rộng cột, giao dịch theo dòng, mẫu Grid ARIA |
| `ag-grid-react` | 36.3.0 | MIT | dependency | Component React của AG Grid |
| `ag-stack` | 36.3.0 | MIT | kéo theo | Phụ thuộc của `ag-grid-community` |
| `ag-charts-types` | 14.3.0 | MIT | kéo theo | Chỉ là kiểu TypeScript, phụ thuộc của `ag-grid-community`; app không dùng biểu đồ của AG |
| `prop-types` | 15.8.1 | MIT | kéo theo | Phụ thuộc của `ag-grid-react` |

Đã đọc `LICENSE.txt` trong tarball npm của `ag-grid-community`, `ag-grid-react`, `ag-stack`: "The MIT License,
Copyright (c) 2015-2026 AG GRID LTD".

**AG Grid có bản trả phí riêng** (`ag-grid-enterprise`, giấy phép thương mại). App **không cài, không import** gói đó
(test `src/board/agGrid.test.ts` quét mã nguồn và `package.json`). Không có watermark, không cần key.

Module đăng ký (`src/board/agGrid.ts`, chỉ module Community, không dùng `AllCommunityModule`):
- `ClientSideRowModelModule`, `ClientSideRowModelApiModule`, `RowApiModule`, `ColumnApiModule`, `ScrollApiModule`,
  `RenderApiModule`, `EventApiModule`;
- `CellStyleModule`, `RowStyleModule`, `TooltipModule`, `RowDragModule` (kéo dòng đổi thứ tự danh mục);
- bản dev thêm `ValidationModule` (báo cấu hình sai).

Nhóm cột, ghim cột, kéo/đổi rộng cột, `getColumnState`/`applyColumnState`, điều hướng bàn phím và thuộc tính ARIA là
phần lõi của bản Community.

Tính năng thuộc Enterprise **không dùng**, phần thay thế tự làm:

| Tính năng Enterprise | Thay bằng |
|---|---|
| Row grouping, pivot | Tab sàn / VN30 / ETF / Chứng quyền và lọc ngành (`src/board/boardFilter.ts`) |
| Side bar / tool panel cột | Hộp "Cột" (`src/board/ColumnSettingsDialog.tsx`) |
| Context menu | Thao tác trực tiếp: bấm giá, bấm đúp, phím B/S/Enter/W |
| Master/detail | Hộp Sổ lệnh 3 mức (Enter) |
| Xuất Excel | Không làm |

So với TanStack Table 9.3.1 + TanStack Virtual 3.14.29 (đều MIT, nhẹ hơn nhiều): chọn AG Grid vì cần sẵn ảo hóa cả dòng
và cột có cột ghim, nhóm cột, kéo/đổi rộng cột, cập nhật theo giao dịch và mẫu Grid ARIA cho 2.000 mã × 10 cập
nhật/giây; với TanStack phải tự viết các phần đó. Gói AG Grid lớn (~22 MB khi giải nén), nhưng chỉ đăng ký module cần
dùng và nằm trong chunk tải lười.

## Đợt 10A – Bàn làm việc (v0.4.0)

| Gói | Phiên bản | Giấy phép | Loại | Ghi chú |
|---|---|---|---|---|
| `dockview-react` | 8.10.0 | MIT | dependency | Khung dock của Bàn làm việc: tab, dock, đổi kích thước, nhóm nổi, lưu/khôi phục JSON |
| `dockview` | 8.10.0 | MIT | kéo theo | Phụ thuộc của `dockview-react` |
| `dockview-core` | 8.10.0 | MIT | kéo theo | Phụ thuộc của `dockview`, không có phụ thuộc nào khác |
| `react-hotkeys-hook` | 5.4.0 | MIT | dependency | Phím tắt có scope; không có phụ thuộc |

**dockview có bản trả phí riêng** (`dockview-enterprise`). App **không dùng** gói đó, cũng không bật option nào cần
module của nó. Danh sách module trả phí (theo `ENTERPRISE_MODULE_NAMES` trong `dockview-core` 8.10.0):
- KeyboardNavigation, KeyboardDocking, LayoutHistory;
- PinnedTabs, MultiRowTabs, SmartGuides;
- AutoHideEdgeGroup, AutoEdgeGroup, AdvancedOverflow, DndCompass, License.

Những tính năng Bàn làm việc dùng đều là module có sẵn của bản MIT (danh sách `AllModules`, tự đăng ký):

| Tính năng | Module miễn phí |
|---|---|
| Dock, tab, đổi kích thước | lõi |
| Nhóm nổi | FloatingGroup |
| Lưu / khôi phục JSON | lõi (`toJSON` / `fromJSON`) |
| Tách cửa sổ (Đợt 10B) | PopoutWindow (`api.addPopoutGroup`) |
| Menu, nút trên thanh tab, thông báo cho trình đọc màn hình | ContextMenu, HeaderActions, LiveRegion |

Điều hướng bàn phím giữa các panel (Alt+1…9, bảng theo mẫu Grid) do app tự viết (`src/hotkeys`,
`src/hooks/useGridKeyboard.ts`), không dùng module KeyboardNavigation trả phí. Không có watermark, không cần key.

## Đợt 9 – Theme (v0.3.0)

| Gói | Phiên bản | Giấy phép | Loại | Ghi chú |
|---|---|---|---|---|
| `@axe-core/playwright` | 4.14.1 | MPL-2.0 | devDependency | Kiểm tương phản màu trong test Playwright; không vào bản build |
| `axe-core` | 4.14.1 | MPL-2.0 | kéo theo | Phụ thuộc của `@axe-core/playwright` |

MPL-2.0 là giấy phép copyleft theo từng file: chỉ ràng buộc khi sửa chính các file của axe-core và phân phối lại. App chỉ
dùng ở bước kiểm thử, không sửa, không đóng gói vào bản chạy.
