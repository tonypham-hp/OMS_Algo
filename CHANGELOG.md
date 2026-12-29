# Changelog

Ghi các thay đổi đáng chú ý của frontend OMS Algo theo từng đợt phát triển. Định dạng theo
[Keep a Changelog](https://keepachangelog.com/vi/1.1.0/), đánh số phiên bản theo [SemVer](https://semver.org/lang/vi/).
Bản 0.x là bản demo chạy với dữ liệu giả lập, chưa có backend.

## [0.9.0-dev] - 2026-12-29 · Đợt 15: Trợ lý nháp lệnh tiếng Việt (offline)

Thêm ô chat nhỏ ở trang Đặt lệnh: gõ một câu tiếng Việt, trợ lý soạn **bản nháp lệnh** để kiểm tra rồi mới Xác nhận gửi. Bộ phân tích tất định, chạy offline,
không gọi mạng, không thêm thư viện nào. Trợ lý không bao giờ tự gửi lệnh. Chi tiết: `docs/frontend-spec.md` mục 32.

### Thêm
- **Bộ phân tích** (`src/assistant/`, toàn hàm thuần): từ điển từ khóa tiếng Việt, đọc số kiểu Việt Nam, câu mua/bán có giá, ATO/ATC/MP, bán hết theo vị thế, tên gọi mã, điều kiện giá
  (dùng mô hình `Condition` của `src/conditions`), hủy lệnh vừa đặt.
- **Câu hỏi làm rõ** bằng tiếng Việt khi thiếu hoặc mâu thuẫn (khối lượng, giá, mã, chiều, ATO kèm giá, điều kiện chưa rõ hướng...), trả lời ngắn nhiều lượt rồi ghép vào bản nháp.
  Không hiểu thì trả "chưa hiểu, vui lòng thử theo mẫu" kèm câu mẫu.
- **Bản nháp → lệnh thật qua luật có sẵn**: đổi sang dữ liệu Phiếu lệnh (LIMIT; điều kiện thành Stop Limit hoặc Take Profit), kiểm bằng `validateOrderValues` và bộ kiểm tra rủi ro Đợt 13.
- **Điểm mở rộng LLM, tắt mặc định**: `IOrderAssistantAdapter`, `NullAdapter`, cờ `ENABLE_LLM_ASSISTANT = false`. Chưa implement adapter thật.
- **UI**: `OrderAssistant` (ô nhập, bản nháp, nút Xác nhận gửi / Sửa lại / Hủy, câu hỏi làm rõ, câu mẫu).
- **Test**: bảng 30 câu mẫu, luồng làm rõ, adapter, chuyển sang Phiếu lệnh, an toàn (không tự gửi, không gọi mạng, nguồn không import UI/service); 1 Playwright `e2e/order-assistant.spec.ts`.

### Giới hạn
- ATO, ATC, MP hiểu và kiểm theo luật phiên nhưng **chưa gửi được** vì hệ thống chưa có loại lệnh cha tương ứng; nút Xác nhận bị khóa kèm giải thích.
- Một câu một lệnh; hiệu lực chỉ trong ngày; chưa hiểu lệnh thuật toán, rổ lệnh, GTD.

## [0.8.4-dev] - 2026-12-28 · Đợt 14 (14.1-14.5): Giám sát lệnh thuật toán nâng cao

Thêm màn Giám sát lệnh thuật toán cho TWAP, VWAP, POV. Engine đã có ba loại lệnh này nên đợt này không đổi cách sinh lệnh con; toàn bộ phần tính toán là hàm thuần trong `src/algo/`.
Thêm đúng 2 thư viện (MIT, đã ghi `docs/licenses.md`): `@tanstack/react-table` 8.21.3 và `@tanstack/react-virtual` 3.15.4. Biểu đồ dùng Recharts có sẵn.

### Thêm
- **14.1 Lịch kỳ vọng và tiến độ**: `src/algo/schedule.ts` (KL lũy kế kỳ vọng của TWAP, VWAP theo công thức của engine, POV theo KL thị trường), `src/algo/progress.ts`
  (% thực tế so với % kỳ vọng: vượt lịch, đúng lịch, chậm lịch, chưa bắt đầu, không có lịch, đã xong; ngưỡng là tham số).
- **14.2 Blotter cha-con**: trang `/giam-sat-thuat-toan` (mục "Giám sát thuật toán", quyền `order_book`). TanStack Table (dòng cha mở ra các lệnh con sinh theo lịch, chọn nhiều lệnh cha)
  và TanStack Virtual (chỉ vẽ dòng đang nhìn thấy). API giả lập `GET /api/algo/overview`.
- **14.3 Tiến độ trực quan**: cột tiến độ trong ô (thanh + vạch kỳ vọng; xanh = đúng/vượt lịch, vàng/đỏ = chậm lịch) và biểu đồ Recharts so đường khớp thực tế với đường kỳ vọng của lệnh đang chọn.
- **14.4 Hàng đợi ngoại lệ và điều khiển**: `src/algo/exceptions.ts` (chậm lịch quá ngưỡng, hệ thống tạm dừng, lệnh con lỗi), `src/algo/controls.ts` (bảng luật Tạm dừng / Tiếp tục / Kết thúc sớm).
  Tạm dừng không sinh lệnh con mới; tiếp tục bù phần lịch đã trôi; kết thúc sớm giữ phần đã khớp.
- **14.5 Sửa hàng loạt và Demo**: `src/algo/bulk.ts` (lập kế hoạch chỉ áp lên lệnh được chọn, lệnh không áp được bị bỏ qua kèm lý do; thực thi không dừng khi một lệnh lỗi). Đổi tỷ lệ POV hàng loạt qua
  `engine.updateAlgoParameters` (`PATCH /api/orders/:id/algo-parameters`). Kịch bản Demo 16: TWAP chậm lịch → ngoại lệ → tạm dừng/tiếp tục → kết thúc sớm.

### Thay đổi
- Đồng bộ danh sách mục điều hướng và số kịch bản Demo (16) trong test.

### Giới hạn đã biết
- Ngưỡng giám sát cố định tạm thời ở `src/algo/thresholds.ts`, chưa có màn cấu hình.
- Trang Giám sát chưa truyền KL đã khớp từ các ngày trước (`baseQty`), nên TWAP/VWAP nhiều phiên đã khớp hôm trước hiện "vượt lịch". POV chưa loại KL thị trường trong lúc lệnh bị tạm dừng.
- Ngoại lệ chỉ hiện ở trang Giám sát, chưa đẩy vào Trung tâm thông báo. Sửa hàng loạt không nguyên tử (từng lệnh một).
- Vẫn giữ hậu tố `-dev`: `test:all` và Playwright toàn bộ chưa chạy trong đợt này (chỉ chạy các test của đợt).

## [0.7.1-dev] - 2026-12-25 · Đợt 13.1+13.2: Bộ kiểm tra rủi ro (hàm thuần) và gắn vào UI

Thêm lớp kiểm tra rủi ro chạy sau các kiểm tra hợp lệ sẵn có và trước khi gửi lệnh. Không thay thế validate hiện có. Không thêm thư viện.

### Thêm
- `src/risk/` (hàm thuần, hạn mức là tham số): 5 luật (giá trị lệnh tối đa; KL tối đa theo mã cộng dồn lệnh đang mở; tập trung vị thế theo % danh mục;
  số lệnh đang mở theo mã và theo tài khoản; sức mua có trừ lệnh mua đang treo) và hàm tổng hợp `runRiskChecks` (chạy hết các luật, gom mọi lý do).
  `runBasketRiskChecks` kiểm tra cả rổ, các chân cộng dồn vào nhau.
- 6 mã lý do `RISK_*` trong `RuleCode` và câu tiếng Việt trong `RULE_REASONS` (src/explain): dùng chung hệ mã lý do, không có hệ mã riêng.
- Form Đặt lệnh và Rổ lệnh: không đạt thì hiện lý do và chặn gửi; dùng quá 80% hạn mức thì cảnh báo vàng nhưng vẫn gửi được.
  Khu "Tình trạng hạn mức" ở gần form hiện % đã dùng của từng hạn mức.
- Hạn mức mặc định cố định tạm thời ở `src/risk/defaultLimits.ts` (màn cấu hình và phân quyền làm ở Đợt 13.4).

### Giới hạn đã biết
- Chưa có dịch vụ số dư: tiền khả dụng là số mẫu chung cho mọi tài khoản demo, không giảm khi lệnh khớp. Sức mua chỉ trừ lệnh mua đang treo, chưa tính phí và tiền chờ về.
- Kiểm tra nằm ở giao diện (form, rổ); engine giả lập chưa chặn theo hạn mức. Demo (runner) đặt lệnh thẳng vào engine nên không đi qua lớp này.
- Vẫn giữ hậu tố `-dev`: `test:all` và Playwright toàn bộ chưa chạy trong đợt này.

## [0.6.5-dev] - 2026-12-24 · Đợt 12.6: Rổ lệnh, demo tổng kết Đợt 12

Thêm rổ lệnh (gửi nhiều lệnh cùng lúc, theo dõi từng lệnh, hủy cả rổ, lưu rổ mẫu) và kịch bản Demo 15 tổng kết Đợt 12.
Đến đây Đợt 12 (12.1 → 12.6) đã đủ phạm vi. Vẫn giữ hậu tố `-dev`: bộ test đầy đủ (`test:all`, Playwright toàn bộ) chưa chạy trong đợt này,
sẽ bỏ hậu tố khi chạy xong và đạt. Rổ lệnh tái dùng lệnh LO, GTD, PRO, lệnh có điều kiện sẵn có, không thêm loại lệnh mới. Không thêm thư viện.

### Thêm
- **`src/baskets/basket.ts`** (hàm thuần, không import UI): `createBasket`, `addLeg`/`removeLeg`/`updateLeg`, `validateBasket`,
  `submitBasket` (và `submitBasketAsync` qua API), `summarizeBasket` (giá trị dự kiến, % khớp theo giá trị, đếm theo trạng thái),
  `cancelBasket`/`cancelBasketAsync`, `toTemplate`/`basketFromTemplate`. Engine, API, đồng hồ đều được truyền vào.
- **`src/baskets/basketStore.ts`**: mẫu rổ theo người dùng (localStorage `oms-basket-templates`); rổ đã gửi chỉ giữ trong phiên.
- **`basket_id`** (tùy chọn) ở `ParentOrder` và `CreateOrderRequest`; engine ghi vào lệnh khi tạo.
- **Trang `/ro-lenh`** (menu "Rổ lệnh"): soạn rổ (lệnh thường, PRO, GTD, Stop Limit, Take Profit), tổng giá trị dự kiến, lưu/tải/xóa mẫu,
  gửi cả rổ, thẻ theo dõi từng lệnh (chờ, khớp một phần, khớp hết, bị từ chối, đã hủy) kèm lý do từ chối, nút "Hủy cả rổ".
- **Sổ lệnh**: lệnh thuộc rổ có nhãn "Rổ <mã rổ>" (`data-testid="basket-badge"`) dẫn tới trang Rổ lệnh.
- **Demo kịch bản 15** "Tổng kết Đợt 12" (13 bước): điều kiện dùng chung, cảnh báo giá, thông báo, lệnh GTD, PRO bị từ chối ngoài ATO/ATC,
  TP/SL theo giá vốn, gửi rổ 4 lệnh (1 bị từ chối), khớp hết / một phần, hủy cả rổ, kết quả trên Vị thế và Sổ lệnh.
  Thao tác mới của runner: `alert`, `fireAlerts`, `tpsl`, `basketSubmit`, `basketCancel`; `placeOrder` nhận `persistence` (GTD).

### Sửa
- **`src/demo/controller.ts`**: phiên Demo lưu và khôi phục thêm store cảnh báo, TP/SL, rổ lệnh (thoát Demo trả dữ liệu như cũ).
- **`src/pages/Alerts/index.tsx`**: dòng cảnh báo có `data-demo-id` để Demo tô sáng.
- **`src/config/navigation.test.ts`**, **`src/demo/scenarios.test.ts`**: thêm "Rổ lệnh", kịch bản 15.

### Lưu ý
- Lệnh trong rổ được gửi lần lượt, độc lập: lệnh bị từ chối (sai luật, sai phiên) không chặn lệnh khác; rổ sai hình thức (thiếu tên, KL không hợp lệ,
  GTD thiếu ngày, quá 20 lệnh) thì không gửi gì.
- Hủy rổ chỉ hủy lệnh còn hiệu lực; lệnh đã khớp hết hoặc đã kết thúc giữ nguyên, phần đã khớp của lệnh bị hủy được giữ.
- % đã khớp của rổ tính theo giá trị ước tính (KL × giá của lệnh), không dùng giá khớp thực tế.
- Mã rổ chỉ duy nhất trong một phiên làm việc (dữ liệu lệnh giả lập mất khi tải lại trang).

### Tests
- `src/baskets/basket.test.ts`: bảng gửi rổ N lệnh → trạng thái từng lệnh (hợp lệ, PRO sai phiên, sai bước giá, GTD, có điều kiện, khớp hết/một phần),
  tổng quan rổ, hủy rổ (chỉ lệnh còn hiệu lực, lệnh đã khớp giữ nguyên, hủy lần hai, hủy lỗi một phần), bản bất đồng bộ, lưu/tải/ghi đè/xóa rổ mẫu.
- `src/demo/scenarios.test.ts`: kịch bản 15 chạy headless, mọi điều kiện ĐẠT, hai lần chạy cho kết quả giống nhau.
- `e2e/basket-demo.spec.ts`: 1 Playwright test: chạy kịch bản 15 từ đầu đến cuối, tới bước cuối thấy 3 lệnh mang nhãn Rổ trên Sổ lệnh.

## [0.6.4-dev] - 2026-12-23 · Đợt 12.5: Lệnh PRO, TP/SL theo giá vốn

Thêm lệnh PRO (ưu tiên) theo gói luật và trang Vị thế với giá vốn trung bình, mức TP/SL tính từ giá vốn.
Tái dùng model điều kiện chung (`src/conditions/`), không có bộ tính điều kiện riêng. Không thêm thư viện.

### Thêm
- **`src/rules/pro.ts`**: `validateProOrder` (hàm thuần) và `priorityPrice`; mã lý do `PRO_SESSION_NOT_ALLOWED`,
  `PRO_ROUND_LOT_ONLY`, `PRO_PRICE_NOT_PRIORITY`; pack có `proOrder.sessions` (ATO, ATC) và cờ `PRO_ORDER` (giả định, chưa kiểm chứng).
- **`StrategyType 'PRO'`**: loại lệnh "Lệnh ưu tiên (PRO)" trên form đặt lệnh (kèm ghi chú giá ưu tiên và phiên), nhãn PRO ở Sổ lệnh,
  thuật ngữ PRO; engine xử lý như LO tại giá ưu tiên.
- **`src/types/position.ts`, `src/mocks/seedPositions.ts`**: `Position` có `avg_cost` (giá vốn trung bình, trước đây codebase chưa có),
  dữ liệu mẫu theo tài khoản, `GET /api/positions`, `positions.service`, `usePositions`.
- **`src/portfolio/tpsl.ts`**: `computeTpSlPrices` (theo % hoặc giá tuyệt đối, làm tròn LÊN theo bước giá), `validateTpSlConfig`,
  `buildTpSlGroups` (ConditionGroup PRICE GTE/LTE), `evaluateTpSl` (lãi/lỗ, khoảng còn lại, đã chạm ngưỡng qua `evaluateSingle`).
- **`src/portfolio/tpslStore.ts`**: cấu hình TP/SL theo người dùng và vị thế, lưu localStorage (`oms-tpsl`).
- **Trang `/vi-the`** (menu "Vị thế"): bảng vị thế, dialog cấu hình TP/SL.

### Sửa
- **`src/pages/PlaceOrder/orderSchema.ts`**: kiểm lệnh PRO qua `validateProOrder`; lô lẻ của PRO báo lỗi riêng.
- **`src/config/navigation.test.ts`**: danh sách menu có thêm "Vị thế".

### Lưu ý
- Phiên (ATO, ATC) và giá ưu tiên (trần khi mua, sàn khi bán) của lệnh PRO là giả định của bản demo, hiện nhãn "Giả định" ở trang Luật giao dịch.
- Mức TP/SL chỉ để theo dõi: hành động của nhóm điều kiện là `NOTIFY`, chưa tự gửi lệnh bán.

### Tests
- `src/rules/pro.test.ts`: bảng phiên × lô × giá ưu tiên, đúng mã lý do khi sai (STO, STX không nhận PRO, cờ tắt).
- `src/pages/PlaceOrder/orderSchema.test.ts`: PRO qua form (đúng/sai phiên, giá, lô lẻ).
- `src/portfolio/tpsl.test.ts`: bảng giá vốn × % → mức TP/SL (số lẻ, làm tròn bước giá, qua mốc 10.000/50.000), validate, nhóm điều kiện, khoảng còn lại.
- `e2e/tpsl-positions.spec.ts`: 1 Playwright test — cấu hình TP 15% cho MWG → bảng vị thế hiện 67.600.

## [0.6.3-dev] – 2026-12-15 · Đợt 12.4: Lệnh đến ngày, lệnh phát sinh

Thêm loại hiệu lực GTD (Good Till Date) và cơ chế tự động sinh lệnh con khi lệnh cha khớp xong.
Hiển thị thông tin hiệu lực và quan hệ cha–con trực tiếp trên sổ lệnh.

### Thêm
- **`src/orders/gtdDate.ts`**: `validateGtdDate` (kiểm tra ngày giao dịch hợp lệ, không cuối tuần/ngày lễ),
  `daysUntilExpiry` (số ngày còn lại đến ngày hết hạn).
- **`src/orders/derivedOrder.ts`**: `isDerivedOrder`, `checkDerivedDepth` (giới hạn 1 cấp phát sinh),
  `buildDerivedOrderRequest` (tính giá/khối lượng lệnh con từ % cấu hình và giá khớp trung bình).
- **`src/types/order.ts`**: `DerivedOrderConfig` interface; thêm `derived_from_id` vào `ParentOrder`;
  thêm `derived_config` vào `CreateOrderRequest`.

### Sửa
- **`src/pages/PlaceOrder/orderSchema.ts`**: gọi `validateGtdDate` khi `persistence_mode !== 'DAY'`.
- **`src/pages/OrderBook/OrderTable.tsx`**: cột "Hiệu lực" hiển thị badge GTD + ngày + số ngày còn;
  ô Symbol hiển thị `↳ [id lệnh cha]` khi `derived_from_id` có giá trị.
- **`src/mocks/engine.ts`**: `triggerDerivedOrder` tự sinh lệnh con khi lệnh cha COMPLETED;
  `derivedConfigs` Map lưu cấu hình phát sinh; kiểm tra độ sâu 1 cấp khi tạo lệnh.

### Tests
- `src/orders/gtdDate.test.ts`: 16 Vitest cases — ngày hợp lệ, quá khứ, cuối tuần, ngày lễ, daysUntilExpiry.
- `src/orders/derivedOrder.test.ts`: 11 Vitest cases — isDerivedOrder, checkDerivedDepth, buildDerivedOrderRequest.
- `e2e/gtd-orders.spec.ts`: 1 Playwright test — đặt lệnh GTD → sổ lệnh hiển thị badge GTD và ngày hết hạn.
## [0.6.2-dev] – 2026-12-10 · Đợt 12.3: Trung tâm thông báo gộp

Gộp tất cả loại thông báo (đơn hàng, điều kiện, cảnh báo giá, hệ thống) vào một trung tâm
thông báo gắn vào chuông. Hỗ trợ lọc theo loại, đánh dấu đã đọc, xóa từng mục và xóa tất cả,
giới hạn 200 mục theo FIFO. Không thêm thư viện.

### Thêm
- **`src/utils/notifications.ts`**: `NotificationKind`, `KIND_MAP`, `notificationKind`, `filterByKind`,
  `removeNotification`, `clearAllNotifications`, `addNotification`, `NOTIFICATION_LIMIT=200`.
- **`src/store/notification.store.ts`**: thêm `push`, `remove`, `clearAll` actions; persist key `oms-notifications`.
- **`src/components/layout/NotificationBell.tsx`**: rewrite — tab lọc theo loại, xóa từng mục, xóa tất cả,
  điều hướng đúng context khi click (alert → `/canh-bao`, order → `/so-lenh/:id`, khác → `/trung-tam`).

### Sửa
- **`src/components/AppLayout.tsx`**: gọi `useAlertRunner()` để alert engine hoạt động trong app.
- **`src/hooks/useAlertRunner.ts`**: thay inline `() => []` bằng selector ổn định, tránh React infinite loop.
- **`src/conditions/alertStore.ts`**: `selectAlerts` trả `NO_ALERTS` ổn định thay vì `?? []`.

### Tests
- `notifications.test.ts`: 27 Vitest cases — đếm unread, lọc theo loại, markRead, remove, limit FIFO.
- `e2e/notify-center.spec.ts`: 1 Playwright test — cảnh báo giá FPT fire → thông báo trong chuông → click → `/canh-bao`.

## [0.6.1-dev] – 2026-12-09 · Đợt 12.2: Trình soạn điều kiện & Cảnh báo giá

Thêm chip condition editor, trang cảnh báo giá `/canh-bao`, quick-create từ Bảng giá,
đường kẻ ngang trên biểu đồ, thông báo chuông khi alert kích hoạt. Không thêm thư viện.

### Thêm
- **`src/conditions/alertDescribe.ts`**: sinh mô tả tiếng Việt cho điều kiện/nhóm điều kiện (pure function).
- **`src/conditions/alertStore.ts`**: Zustand store lưu danh sách `PriceAlert` theo tài khoản (localStorage).
- **`src/conditions/alertEngine.ts`**: `checkAlert/checkAlerts/alertsForSymbol` — pure evaluation, tích hợp `evaluateGroup`.
- **`src/conditions/ui/ConditionChipEditor.tsx`**: chip editor tối đa 5 điều kiện AND, snap tick size cho PRICE.
- **`src/conditions/ui/CreateAlertDialog.tsx`**: dialog quick-create cảnh báo từ Bảng giá / biểu đồ.
- **`src/hooks/useAlertRunner.ts`**: hook chạy alert engine sau mỗi tick thị trường; đẩy thông báo chuông khi fire.
- **`src/pages/Alerts/index.tsx`** (`/canh-bao`): trang danh sách cảnh báo — bật/tắt, xóa.
- **`src/chart/theme.ts`**: `alertLineColor` — màu amber cho đường cảnh báo.
- **`src/chart/useChart.ts`**: prop `alertLines` — đường nét đứt trên biểu đồ cho mỗi cảnh báo đang hoạt động.
- **`src/types/event.ts`**: `NotificationType` thêm `'PRICE_ALERT'`.

### Tests
- `alertDescribe.test.ts`: 13 cases mô tả tiếng Việt cho tất cả `ConditionKind`.
- `alertEngine.test.ts`: 9 cases — fire/không fire đúng symbol, watchlist, session gate, one-shot.
- `e2e/canh-bao.spec.ts`: 1 Playwright test — tạo alert từ Bảng giá → xác nhận lưu tại `/canh-bao`.

## [0.6.0-dev] – 2026-12-08 · Đợt 12.1: Mô hình điều kiện dùng chung

Tạo `src/conditions/` – lớp điều kiện dùng chung cho Stop, Stop Limit, Take Profit, Trailing Stop,
OCO, Bracket, Hunt và tính năng tương lai (cảnh báo giá, rổ lệnh). Không thêm thư viện.
Chi tiết: frontend-spec mục Data Model → Mô hình Điều kiện dùng chung.

### Thêm
- **`src/conditions/types.ts`**: `ConditionKind` (PRICE, PRICE_CHANGE_PCT, VOLUME, TIME_WINDOW, TRAILING),
  `ConditionGroup` (tối đa 5 điều kiện AND, `fired` one-shot lock), `ConditionSnapshot`, `EvalResult`.
- **`src/conditions/evaluate.ts`**: hàm thuần `evaluateSingle` và `evaluateGroup`; session guard
  (`CONTINUOUS | PERIODIC | PERIODIC_LOCK`); TIME_WINDOW dùng `parseTimeToSeconds` từ `src/rules/session`.
- **`src/conditions/adapter.ts`**: `checkOrderCondition` ánh xạ `OrderCondition` → `ConditionGroup`,
  giữ đúng hành vi `isConditionHit` cho tất cả loại lệnh điều kiện hiện có.
- **`src/conditions/evaluate.test.ts`**: 22 test bảng Vitest – biên GTE/LTE, AND, TIME_WINDOW,
  one-shot, session gate, OCO (fired).

### Sửa
- **`src/mocks/engine.ts`**: `checkConditions` gọi `checkOrderCondition` qua adapter;
  `isConditionHit` giữ nguyên export (backward compat). Mọi test cũ vẫn đạt.

## [0.5.1] – 2026-12-04 · Đợt 11B: Biểu đồ nến và lệnh trên biểu đồ

Thêm `lightweight-charts` 5.3.0 (Apache-2.0, TradingView Lightweight Charts™; ghi công bắt buộc — xem `NOTICE`,
trang Giới thiệu và logo trên biểu đồ). Không viết lại engine. Chi tiết: frontend-spec mục 26, licenses.md,
backend-gaps mục 17.

### Thêm
- **Biểu đồ nến OHLCV** cho một mã: khung 1 phút / 5 phút / 15 phút / 1 ngày, cột khối lượng, đường tham chiếu/trần/sàn,
  crosshair hiện OHLCV tiếng Việt, đổi màu theo theme (kể cả cửa sổ tách) không tải lại.
  - nến gộp từ tick khớp (hàm thuần); 5 phiên gần nhất sinh seed cố định, bỏ nghỉ trưa và ngoài phiên;
  - nến đang hình thành cập nhật bằng `series.update()` từ tick trực tiếp, không qua props React.
- **Lệnh trên biểu đồ:** đường lệnh LO chờ (nhãn "Mua/Bán KL @ giá"), lệnh điều kiện nét đứt tại giá kích hoạt.
- **Lớp phủ thuật toán** (lệnh cha đang xem): đường arrival, đường VWAP thị trường, chấm khớp từng lệnh con (màu theo
  chiều, rê chuột xem mã/KL/giá), dùng đúng `getExecQuality` (Đợt 2), không tính lại.
- **Kéo đường giá để sửa lệnh:** kéo chuột hoặc mũi tên lên/xuống (mỗi lần 1 bước giá) đổi giá lệnh LO; thả/Enter mở
  hộp Sửa lệnh (chỉ sửa giá, cảnh báo mất ưu tiên, vẫn phải xác nhận); ngoài biên đổi màu cảnh báo và bị chặn kèm lý
  do; Esc hủy. Luật không cho sửa (ATO/ATC, mã hạn chế trong cửa sổ khóa, đã khớp hết) thì không kéo được.
- **Đặt lệnh từ biểu đồ:** chuột phải tại một mức giá → "Mua/Bán LO tại …" điền phiếu (bám bước giá), không gửi trực
  tiếp. Đồng bộ hai chiều: sửa giá trong phiếu thì đường nháp trên biểu đồ di chuyển.
- **Panel "Biểu đồ"** trong Bàn làm việc (phím C, bố cục Chuyên nghiệp); thêm biểu đồ vào màn Chi tiết lệnh.
- **Bàn phím, trình đọc màn hình:** biểu đồ có tóm tắt (mã, khung, giá đóng gần nhất, thay đổi); đường lệnh chọn bằng
  Tab, dịch bằng mũi tên; mọi thao tác kéo có cách tương đương bằng phiếu lệnh.

### Phụ thuộc
- `lightweight-charts` 5.3.0 (Apache-2.0), kéo theo `fancy-canvas` 2.1.0 (MIT). Ghim đúng phiên bản.

## [0.5.0] – 2026-11-30 · Đợt 11A: Bảng giá

Thêm `ag-grid-community` + `ag-grid-react` 36.3.0 (MIT, chỉ module Community; không dùng bản Enterprise). Không viết lại
engine. Chi tiết: frontend-spec mục 25, licenses.md, backend-gaps mục 16.

### Thêm
- **Màn Bảng giá** (`/bang-gia`) kiểu bảng giá chứng khoán VN:
  - nhóm cột Mã | Giá tham chiếu | Bên mua 3 mức | Khớp lệnh | Bên bán 3 mức | Khác (Tổng KL, Cao, Thấp, TB, NN mua,
    NN bán, Room NN);
  - giá mặc định nghìn đồng, 2 số lẻ (đổi được sang đồng), KL theo cổ phiếu hoặc ×10. Phiếu lệnh vẫn dùng đồng.
- **Màu theo tham chiếu/trần/sàn** (không theo chiều tick), luôn kèm ▲ ▼ T S; nhấp nháy ô bằng nền nhạt, tôn trọng giảm
  chuyển động và Cài đặt.
- **ATO/ATC:** giá dự kiến có nhãn "Dự kiến", KL khớp dự kiến, dư mua/bán sau khớp dự kiến. Mã hạn chế: nhãn và đếm
  ngược lượt khớp. Mã tạm ngừng / ngừng do chuyển sàn: hiện trạng thái, ô giá trống.
- **Danh mục và bộ lọc:**
  - tab HOSE/HNX/UPCoM theo ngày mô phỏng (mã HNX sang HOSE từ 28/12/2026), VN30, ETF, Chứng quyền;
  - danh mục theo dõi của tôi: tạo/sửa/xóa, kéo đổi thứ tự, lưu theo tài khoản;
  - tìm mã/tên không dấu; lọc theo ngành (VN30, ngành là danh sách mô phỏng).
- **Tùy biến cột:** ẩn/hiện, ghim cột Mã, đổi thứ tự, độ rộng, "Về mặc định"; lưu theo tài khoản.
- **Thao tác:** bấm giá bên bán → phiếu Mua, giá bên mua → phiếu Bán (qua nhóm liên kết trong Bàn làm việc); bấm đúp
  mở phiếu; B/S mở phiếu Mua/Bán (vẫn phải Xác nhận); Enter mở Sổ lệnh 3 mức.
- **Bàn phím, trình đọc màn hình:** mẫu Grid WAI-ARIA, một điểm dừng Tab, mũi tên/Home/End/PageUp/PageDown,
  `aria-rowcount`/`aria-rowindex`; không aria-live cho bảng; "Theo dõi mã này" (phím W) đọc một mã, tối đa 1 câu/5 giây.
- **Panel "Bảng giá"** trong Bàn làm việc (tab cạnh Danh mục ở bố cục Chuyên nghiệp).
- **Lớp gộp tick:** giá vào UI tối đa một lần mỗi khung hình (giữ giá mới nhất mỗi mã, không gộp mất sự kiện khớp);
  store có chỉ mục theo mã (`useQuote`/`selectQuote`).
- **Simulator:** cao/thấp/TB, NN mua/bán trong ngày (dãy random riêng, giá các mã không đổi).
- **Benchmark** `npm run perf:board`: 2.000 mã giả × 10 cập nhật/giây (Web Worker), 60 giây, long task > 50 ms.
- Ảnh nghiệm thu `docs/screenshots/dot11a/` (`npm run screenshots:dot11a`).

### Đổi
- Bảng VN30 thu gọn ở Đặt lệnh và panel Danh mục theo dõi: thay bằng chế độ thu gọn của cùng component (thêm Mua 1,
  Bán 1; bấm giá điền phiếu).
- Bố cục Chuyên nghiệp có thêm panel Bảng giá (8 tab).
- Cài đặt giao diện thêm mục Bảng giá (đơn vị giá, KL ×10).

### Sửa
- Nút tài khoản trên thanh trên: tên đọc chứa đúng chữ đang hiện (axe `label-content-name-mismatch`).

### Còn tồn
- **Benchmark chưa đạt ổn định:** 2/3 lần 0 long task; 1/3 lần có 1 long task 53 ms ngay sau cú cuộn xa 20.000 px.
  Khi giá chạy đều thì không có long task. Số đo: quality-report mục 6.

## [0.4.1] – 2026-11-27 · Đợt 10B: Đa cửa sổ, màn hình thứ hai, phiếu lệnh mini nổi

Không thêm gói, không đổi engine: vẫn một engine mô phỏng ở cửa sổ chính. Chi tiết: frontend-spec mục 24.

### Thêm
- **Tách panel ra cửa sổ riêng:** menu "⋯" → "Tách ra cửa sổ riêng" (popout miễn phí của dockview, trang
  `public/popout.html`).
  - "Đưa về bàn làm việc" hoặc đóng cửa sổ thì panel về đúng chỗ cũ.
  - Panel tách vẫn chạy trong cây React của cửa sổ chính, nên dữ liệu và nhóm liên kết cập nhật ngay (< 500 ms) và lệnh
    đặt từ cửa sổ tách vẫn qua kiểm tra luật và Xác nhận.
- **Phản chiếu theme và style:** theme, bảng màu, mật độ, cỡ chữ, nhấp nháy và style thêm sau được phản chiếu sang cửa
  sổ tách; đổi ở cửa sổ chính thì cửa sổ tách đổi theo.
- **Phím tắt trong cửa sổ tách:** B/S/O/D/N, Alt+1…9, "?" chạy theo panel của cửa sổ đó.
- **Tải lại cửa sổ chính:** panel đang tách về bàn làm việc, kèm nút "Mở lại cửa sổ tách". Trình duyệt chặn mở cửa sổ
  khi không có thao tác, nên mỗi cú bấm mở một cửa sổ.
- **Màn hình thứ hai:** "Mở trên màn hình khác…" (Window Management API, Chrome/Edge) hỏi quyền, chọn màn hình, nhớ lựa
  chọn trong bố cục. Không hỗ trợ thì mở cửa sổ thường.
- **Popup bị chặn:** hộp hướng dẫn cho phép popup bằng tiếng Việt.
- **Phiếu lệnh mini nổi trên cùng** (Document Picture-in-Picture):
  - cùng `OrderTicket`, kiểm tra luật, Xác nhận, nhóm liên kết, giữ bản nháp;
  - trình duyệt không hỗ trợ thì ẩn nút.
- **An toàn:**
  - đăng xuất, bắt đầu Demo hoặc rời Bàn làm việc thì đóng mọi cửa sổ phụ;
  - đang Demo thì khóa tách cửa sổ;
  - không mở cửa sổ nào khi không có thao tác.
- **Test:**
  - Vitest: phản chiếu theme (DOM giả), sổ đăng ký cửa sổ, màn hình và khi không có API, `splitPopouts`, guard theo
    `ownerDocument`.
  - Playwright `multiwindow.spec` (18 test): trang tách, đồng bộ < 500 ms, Dialog/Select/menu đúng trang, theme, phím
    tắt, đóng / tải lại / đăng xuất, Demo khóa, màn hình giả lập, không có API, chặn popup, phiếu mini.
- **Ảnh:** [docs/screenshots/dot10b/](docs/screenshots/dot10b/).

### Sửa
- **Overlay đúng cửa sổ:** Dialog, DropdownMenu, Select, Tooltip gắn portal vào cửa sổ chứa phần tử. Trước đây hộp
  thoại của panel ở cửa sổ khác hiện ở cửa sổ chính.

## [0.4.0] – 2026-11-26 · Đợt 10A: Bàn làm việc, nhóm liên kết màu, phím tắt

Màn mới cho dealer và vận hành, ghép từ component có sẵn. Không đổi nghiệp vụ, không đổi engine. Tách cửa sổ / màn hình
thứ hai để sang Đợt 10B.

### Thêm
- **Bàn làm việc `/ban-lam-viec`** (mọi vai trò):
  - Panel dock được (dockview-react 8.10.0, MIT): kéo tab để dock trái / phải / trên / dưới hoặc gộp tab, kéo viền đổi
    kích thước, thả nổi.
  - 7 loại panel: Danh mục theo dõi, Phiếu lệnh, Sổ lệnh 3 mức, Sổ lệnh, Chi tiết lệnh, Thuật toán đang chạy, Thông báo.
    Một loại mở được nhiều lần.
  - Tab có chấm màu nhóm kèm nhãn, menu "⋯" (đổi nhóm, thả nổi, "Tách cửa sổ" khóa đến 10B), nút đóng; nút "+" thêm panel.
  - Theme dockview lấy từ token Đợt 9 (4 theme và mù màu).
- **Bố cục:**
  - Mẫu Cơ bản (mặc định cho khách hàng) và Chuyên nghiệp (dealer, vận hành); "Về mặc định".
  - Nhiều bố cục có tên lưu theo tài khoản (localStorage, `schemaVersion: 2`, có migrate từ v1); xuất / nhập JSON.
  - Dữ liệu hỏng thì dùng bố cục mặc định kèm báo nhẹ.
- **Nhóm liên kết 4 màu + "Không nhóm":**
  - Chọn mã ở Danh mục thì Phiếu lệnh, Sổ lệnh 3 mức, Sổ lệnh cùng nhóm đổi theo; bấm mức giá thì điền vào phiếu cùng
    nhóm; bấm một lệnh thì Chi tiết lệnh cùng nhóm mở lệnh đó.
  - Token `link-1..4` đạt tương phản ở mọi theme.
- **Giữ bản nháp:** phiếu đang nhập dở mà nhóm đổi mã thì hỏi "Giữ bản nháp cho mã cũ / Chuyển sang mã mới", không xóa
  trắng; "Khóa mã" trên phiếu.
- **Phím tắt** (react-hotkeys-hook 5.4.0, MIT, có scope):
  - B / S mở phiếu Mua / Bán (không bao giờ gửi lệnh); O, D, N tới panel; Alt+1…9 chuyển panel.
  - "?" hoặc "/" mở bảng phím tắt; phím hiện trong Ctrl+K và tooltip.
  - Không chạy khi đang gõ, khi có hộp thoại mở, khi đang Demo; tắt được ở Cài đặt. Không dùng F1, không chặn Ctrl+W/T/R.
- **Bàn phím:** bảng trong panel theo mẫu Grid WAI-ARIA (một điểm dừng Tab; mũi tên, Home/End, PageUp/PageDown, Enter);
  panel có `aria-label`.
- **Demo và tour:**
  - Kịch bản 13 "Dealer dùng bàn làm việc": đổi mã theo nhóm, bấm B, điền và xác nhận lệnh, mở chi tiết.
  - Tour 1 bước giới thiệu Bàn làm việc lần đầu mở màn.
- **Test:**
  - Vitest: lưu / khôi phục, migrate v1 → v2, JSON hỏng, nhóm liên kết, giữ bản nháp, phím tắt không chạy trong ô nhập,
    điều hướng lưới.
  - Playwright: kéo panel rồi tải lại; nhóm đổi mã; "B" trong ô nhập; B rồi Xác nhận; duyệt bằng bàn phím; kịch bản 13
    trên giao diện.
  - axe color-contrast = 0 ở 4 theme và mù màu.
- **`npm run perf:workspace`:** đo khung hình trên bản build production; số đo ở
  [quality-report.md](docs/quality-report.md).
- **Tài liệu và ảnh:** [docs/licenses.md](docs/licenses.md); ảnh [docs/screenshots/dot10a/](docs/screenshots/dot10a/).

### Đổi
- **Màn cũ dùng chung phần lõi với Bàn làm việc**, hành vi trên màn cũ không đổi:
  - Bảng giá tách `PriceBoardTable`.
  - Sổ lệnh tách `OrderBlotter`.
  - Chi tiết lệnh tách `OrderDetailView({ id })`; tìm dòng nhật ký trong khung của chính nó.
  - Thông báo tách `NotificationList`.
- **Phiếu lệnh đọc mã qua `useSymbolScope()`** (mặc định vẫn là mã toàn cục) và chỉ theo dõi giá của mã đang chọn, không
  vẽ lại cả phiếu mỗi tick của mọi mã. Hàng bảng giá `memo` theo mã.
- **Cài đặt giao diện** có thêm mục "Phím tắt".

## [0.3.0] – 2026-11-25 · Đợt 9: Theme Sáng / Tối / Tương phản cao, màu giá VN, mù màu, trang Cài đặt giao diện

Mọi màu giao diện đi qua token ngữ nghĩa. Không đổi nghiệp vụ, không đổi engine. Chi tiết: [docs/theme.md](docs/theme.md).

### Thêm
- **4 theme:** Tối (mặc định, nền giữ như cũ), Sáng (nền `#F8FAFC`, thẻ `#FFFFFF`), Tương phản cao tối, Tương phản cao
  sáng.
- **Bảng màu mù màu xanh–cam:** tăng xanh lam, giảm cam; áp cả nút Mua/Bán và nhãn thành công/lỗi.
- **Màu giá theo thông lệ thị trường VN** (không phải quy định của Sở): mỗi theme có bộ giá trị riêng, đạt ≥ 4,5:1
  (≥ 7:1 ở tương phản cao) trên mọi nền xuất hiện. Theme sáng: giá tham chiếu chữ đậm trên chip vàng nhạt.
- **Không chỉ dựa vào màu:** giá có ▲/▼ so tham chiếu, trần "T" và sàn "S" có tên đọc "Giá trần"/"Giá sàn". Nhấp nháy giá
  = nền nhạt cộng mũi tên ↑/↓ trong 600ms, tắt khi hệ điều hành giảm chuyển động hoặc người dùng tắt.
- **Script khởi động trong `<head>`:** đặt theme trước lần vẽ đầu, nên tải lại không nháy khung tối. Đọc lựa chọn đã lưu
  (lỗi lưu trữ thì dùng Tối) và `prefers-color-scheme` / `prefers-contrast`.
- **ThemeProvider (Zustand):**
  - Sáng / Tối / Theo hệ thống; tự nhận `prefers-contrast: more` và `forced-colors`;
  - nút Sáng/Tối trên thanh trên; Ctrl+K "Đổi giao diện sáng/tối" và "Mở Cài đặt giao diện".
- **Trang Cài đặt giao diện `/cai-dat`** (mọi vai trò, mục "Cài đặt" trong menu tài khoản):
  - giao diện, tương phản cao, bảng màu, mật độ Thoáng/Gọn, cỡ chữ 90/100/110%, nhấp nháy giá;
  - ẩn bps/slippage (`•••`) và số tài khoản (`058C•••456`) khi trình chiếu;
  - mỗi lựa chọn có hàng xem trước đủ 5 màu giá; lưu riêng theo tài khoản demo.
- **`npm run tokens`:** sinh `src/styles/tokens.css` từ `src/config/theme.ts`, nơi duy nhất có mã màu.
- **`npm run lint` chặn mã màu viết cứng:** ESLint và `scripts/check-colors.mjs`, kiểm cả `tokens.css` khớp `theme.ts`.
- **Test:**
  - Vitest: tương phản WCAG của mọi cặp token ở 4 theme × 2 bảng màu; chọn theme; script khởi động; lưu theo tài khoản;
    lỗi localStorage.
  - Playwright + axe (`@axe-core/playwright`, gói dev duy nhất thêm vào): color-contrast = 0 vi phạm trên Trung tâm lệnh,
    Đặt lệnh, Sổ lệnh, Chi tiết, Báo cáo, Lịch sử, Đối soát, Cài đặt, Demo, ở 4 theme và mù màu.
  - Playwright: không nháy khung tối, đổi theme bằng nút và Ctrl+K, Recharts đổi màu không tải lại, trang Cài đặt.
  - 20 ảnh chuẩn `toHaveScreenshot` (Trung tâm lệnh, Đặt lệnh × 5 biến thể × 1440/1366).
  - Ảnh nghiệm thu [docs/screenshots/dot9/](docs/screenshots/dot9/).

### Đổi
- **Màu nhấn:** từ xanh lam `#38BDF8` (trùng màu sàn) sang chàm `#818CF8` (tối) / `#4338CA` (sáng).
- **Biểu đồ Recharts:** đọc màu qua biến CSS, đổi theo theme ngay.
- **Khoảng 105 lớp màu bảng Tailwind và mã hex/rgb** ở khoảng 25 file thay bằng lớp token (`text-status-danger`,
  `bg-buy`, `bg-surface-hover`…).
- **Hàng bảng đang rê/chọn:** dùng nền `--surface-hover` riêng (đỏ giảm trên nền mục menu cũ chỉ đạt 4,40:1).
- **Sổ lệnh 3 mức:** mức giá tham khảo trong phiên định kỳ hiển thị chữ nghiêng thay vì làm mờ.
- **HUNT xem lại:** bước chưa tới là khung trống thay vì làm mờ (làm mờ làm chữ tụt dưới ngưỡng tương phản).

## [0.2.1] – 2026-11-23 · Đợt 8B: Phiên giao dịch đặc biệt theo KRX

Bổ sung vào gói luật của Đợt 8A ba nhóm luật: mã bị hạn chế giao dịch, phiên sau tạm ngừng, lệnh thỏa thuận cơ bản.

### Thêm
- **Mã bị hạn chế giao dịch** (HOSE): chỉ khớp định kỳ, chỉ lô chẵn: ATO, các lượt 15 phút trong giờ khớp liên tục (chỉ LO),
  ATC; khóa sửa/hủy 5 phút cuối lượt. Tham số nằm ở `restricted` của pack STO. Mã mô phỏng `XRS`. Nhãn "Hạn chế GD" trên
  phiếu lệnh, OrderBook3, Sổ lệnh; đồng hồ đếm ngược tới lần khớp kế tiếp; nút Sửa/Hủy bị khóa kèm lý do. Lô lẻ, MTL (kể
  cả lệnh thuật toán sinh MTL), HUNT bị chặn với mã lý do riêng; lệnh thuật toán không sinh lệnh con lúc nghỉ trưa.
- **Phiên sau tạm ngừng**: màn Vận hành có "Tạm ngừng mã" / "Giao dịch lại" (mô phỏng). Tạm ngừng thì lệnh cha đang chạy
  chuyển "Hệ thống tạm dừng" (mã lý do `SYMBOL_HALTED`, có câu giải thích), lệnh mới bị từ chối. Giao dịch lại thì một phiên
  khớp định kỳ 15 phút chỉ nhận LO, cấm sửa/hủy; lệnh tự chạy lại (`SYMBOL_RESUMED`), hết phiên khớp một lần rồi về bình
  thường. Trạng thái mã: Tạm ngừng → Khớp định kỳ sau tạm ngừng → Bình thường.
- **Lệnh thỏa thuận cơ bản**: tab "Thỏa thuận" trong Sổ lệnh, phiếu lệnh thỏa thuận (mã, chiều, KL, giá, tài khoản đối ứng
  mô phỏng). Tối thiểu 20.000 CP trên HOSE (5.000 trên HNX/UPCoM), bước giá 1 đ, trong biên của mã, trong giờ giao dịch và
  phiên 14:45–15:00; chưa khớp hết hiệu lực lúc 15:00. Gửi → đối ứng xác nhận hoặc từ chối → khớp; chỉ hủy được khi chưa
  khớp. Không đổi sổ lệnh 3 mức, không tính vào VWAP khớp lệnh của báo cáo.
- Demo: kịch bản 10 "Mã hạn chế khớp định kỳ 15 phút", 11 "Tạm ngừng và giao dịch lại", 12 "Thỏa thuận sau giờ 14:45–15:00".
- Test: lượt khớp đúng mốc 15 phút, khóa đúng 5 phút cuối, chặn lô lẻ/MTL/HUNT; phiên sau tạm ngừng; kiểm tra và luồng thỏa
  thuận, VWAP không đổi; ma trận `validateOrder` thêm phiên mới; Playwright `krx-special.spec`. Ảnh
  [docs/screenshots/dot8b/](docs/screenshots/dot8b/).

### Sửa
- Lệnh của mã hạn chế không còn bị khớp sớm khi vào 5 phút cuối lượt; chỉ khớp lúc hết lượt.

### Đổi
- Dữ liệu đã lưu trong trình duyệt của bản cũ bị bỏ (phiên bản trạng thái 10).

## [0.2.0] – 2026-11-19 · Đợt 8A: Luật giao dịch theo KRX

HOSE chạy hệ thống KRX từ 05/05/2025; cổ phiếu niêm yết HNX giao dịch trên HOSE từ 28/12/2026 (TT 139/2025/TT-BTC).
Luật giao dịch thành dữ liệu cấu hình theo bảng giao dịch × ngày hiệu lực.

### Thêm
- Gói luật `src/rules/`: pack STO, STX (hết hiệu lực 23/12/2026), UPX theo KRX, pack thử nghiệm bỏ nghỉ trưa;
  `resolveRules(board, ngày)`, `symbolBoard(mã, ngày)`, lịch ngày giao dịch có ngày nghỉ. Điểm chưa rõ là cờ có nhãn
  "Chưa kiểm chứng" / "Giả định" (MOK/MAK tắt, khóa sửa/hủy ATO/ATC, luật mã HNX sau khi sang HOSE).
- Bộ kiểm tra `validateOrder` (hàm thuần) phủ ma trận bảng × phiên × loại lệnh × lô × loại chứng khoán, câu lỗi có số
  cụ thể (`RULE_REASONS`). Form Đặt lệnh, Sửa lệnh, Sửa giá, mẫu chiến lược, HUNT, Demo và engine dùng chung.
- Phiếu lệnh: công tắc Lô chẵn / Lô lẻ (lô lẻ 1–99 CP, chỉ lệnh "Lệnh giới hạn (LO)" mới), nhãn sàn HOSE/HNX/UPCoM cạnh
  mã, bước giá theo loại chứng khoán (ETF, chứng quyền 10 đ), biên độ theo bảng.
- Sửa lệnh: mỗi lần chỉ giá hoặc khối lượng, ô còn lại bị khóa, cảnh báo mất/giữ ưu tiên thời gian; lệnh con LO sửa tại
  chỗ, MODIFY ghi `amend_kind`.
- MTL khớp một phần: phần còn lại chuyển LO giá khớp gần nhất ± 1 bước. Lệnh trong ngày hết hiệu lực lúc 14:45, Sổ lệnh
  hiện "Hết hiệu lực 14:45". Phiên thỏa thuận sau giờ 14:45–15:00 trên đồng hồ. Sổ lệnh có bộ lọc Lô.
- Room ngoại theo mã (dòng "Room NN còn lại" ở OrderBook3), tài khoản 058C345678 là nhà đầu tư nước ngoài; lệnh mua giữ
  room ngay khi đặt, vượt room bị từ chối (`FOREIGN_ROOM_EXCEEDED`).
- Ngày mô phỏng cạnh đồng hồ phiên, nút "Đến 28/12/2026": mã HNX đổi nhãn sàn, áp luật mới, không tải lại trang.
- Trang `/cau-hinh/luat` "Luật giao dịch" (OPS, chỉ đọc), nút "Thử cấu hình bỏ nghỉ trưa".
- Mã mô phỏng: XHA, XHB, XHC (HNX), XUA, XUB (UPCoM), XETF30 (ETF), CFPT2699 (chứng quyền).
- Demo: kịch bản 7 "Sửa lệnh: mất / giữ ưu tiên", 8 "Lô lẻ khớp trong ATC", 9 "Ngày 28/12/2026: mã HNX sang HOSE".
- Test: ma trận `validateOrder` (1.008 ô), test thuộc tính trần/sàn, ví dụ tính tay, `resolveRules`/`symbolBoard` tại
  23–28/12/2026, pack bỏ nghỉ trưa; Playwright `krx.spec`. Ảnh [docs/screenshots/dot8a/](docs/screenshots/dot8a/).

### Đổi
- 14:45–15:00 là `PUT_THROUGH` (thỏa thuận sau giờ), không còn `CLOSED`; đóng cửa hẳn từ 15:00. Nút "Sang ngày mới" hiện
  từ 14:45.
- Sửa lệnh không còn hủy lệnh con rồi sinh lại; đổi cả giá lẫn KL một lần bị từ chối.
- Lỗi 422 của API giả lập có thêm `errors[].code`. Engine kiểm lệnh mới theo gói luật (một đường kiểm tra), API không
  kiểm lại lần hai.
- Dưới 1600px nút "Về đầu ngày" trên thanh trên chỉ còn biểu tượng (chỗ cho đồng hồ ngày).
- Dữ liệu đã lưu trong trình duyệt của bản cũ bị bỏ (phiên bản trạng thái 9).


## [0.1.1] – 2026-11-18 · Đợt 7: Lịch sử và đối soát

### Thêm
- Màn `/bao-cao/lich-su` (mục "Lịch sử và đối soát" trên thanh bên đã mở khóa, mọi vai trò), 3 tab nhớ trên URL:
  - **Lịch sử lệnh**: lệnh đã kết thúc và lệnh nhiều phiên đang chạy theo ngày; lọc Hôm nay / 5 phiên / tùy chọn, mã,
    chiến lược, chiều, trạng thái, tài khoản; sắp xếp, 50 dòng mỗi trang, dòng tổng, xuất CSV đúng bộ lọc.
  - **Nhật ký kiểm toán**: mọi OrderEvent, chỉ đọc, lọc theo hành động, người, mã lệnh, thời gian, tìm không dấu, xuất CSV.
    Khách hàng thấy "Người dùng khác" thay cho user_id của người khác.
  - **Đối soát** (DEALER, OPS): so OMS với Core theo từng lệnh con (STATUS_MISMATCH, QTY_MISMATCH, UNKNOWN_OPEN,
    UNKNOWN_RESOLVED, DUP_FILL_IGNORED, PARENT_SUM_MISMATCH, OVERFILL), 4 thẻ, "Đối soát ngay"; vận hành đánh dấu đã xử lý
    có ghi chú và duyệt theo maker-checker.
- Engine giả lập có sổ phía Core; lệnh mẫu đủ 5 phiên gần nhất, có sẵn ít nhất một chênh lệch mỗi loại (trừ OVERFILL).
- Trung tâm lệnh: liên kết "Xem đối soát" khi có chênh lệch đang mở. Ctrl+K: "Mở nhật ký kiểm toán", "Đối soát ngay".
- Thuật ngữ: STATUS_MISMATCH, QTY_MISMATCH, DUP_FILL_IGNORED, PARENT_SUM_MISMATCH, OVERFILL, Nhật ký kiểm toán.
- Test: `reconcile` (mỗi loại, khớp hoàn toàn = 0, khớp trùng bỏ qua đúng 1 lần, OVERFILL = 0 với 6 kịch bản Demo),
  lịch sử, nhật ký, phân quyền; Playwright `lich-su.spec`. Ảnh [docs/screenshots/dot7/](docs/screenshots/dot7/).

### Sửa
- Lệnh mẫu "hôm qua" lấy phiên giao dịch liền trước thay vì ngày lịch (trước đây mở app thứ Hai thì có phiên Chủ nhật).

## [0.1.0] – 2026-11-17 · Đợt 6: Chất lượng và hoàn thiện

Không thêm tính năng nghiệp vụ. Chi tiết số liệu ở [docs/quality-report.md](docs/quality-report.md).

### Thêm
- Kiểm thử giao diện tự động bằng Playwright (`npm run test:e2e`, `test:e2e:ui`, `test:all`), chạy trên Chrome/Edge có
  sẵn ở 2 khung 1440×900 và 1366×768; đồng hồ giả lập và seed cố định để kết quả lặp lại.
- Spec cho đăng nhập và phân quyền, Trung tâm lệnh, Đặt lệnh, Sổ lệnh, Chi tiết lệnh, HUNT, Báo cáo + CSV, Vận hành,
  Chế độ Demo, Tìm nhanh và tour, thao tác chỉ bằng bàn phím, bố cục, trạng thái tải/trống/lỗi, quét lỗi console mọi route.
- Cờ chỉ dùng khi test (`?e2e=1&seed=…&fail=…&delay=…`), không có trong bản build.
- [docs/quality-report.md](docs/quality-report.md), [docs/demo-checklist.md](docs/demo-checklist.md), bộ ảnh
  [docs/screenshots/v0.1.0/](docs/screenshots/v0.1.0/).

### Sửa
- Thanh bên tự thu gọn ở màn ≤1280px; breadcrumb không còn bị cắt ở 1366–1440px.
- Mọi màn có dữ liệu đều có nút "Thử lại" khi lỗi; trạng thái trống có câu hướng dẫn và nút hành động
  (vd "Chưa có lệnh nào · Đặt lệnh mới", "Bỏ lọc").
- Truy cập: viền focus rõ cho dòng bảng và mức giá sổ lệnh; màn Đặt lệnh có tiêu đề h1; chữ phụ mờ 60% (≈3,7:1) nâng
  lên 80% (≈5,5:1); nút X của hộp thoại đọc là "Đóng hộp thoại".
- Bỏ chữ tiếng Anh còn sót ("Cấu hình strategy", "Child/Parent", "Close"); giờ thông báo theo dạng dd/MM HH:mm:ss.
- Sổ lệnh không còn vẽ lại toàn bộ bảng mỗi nhịp giá (33,8 → 13,0 lần vẽ dòng mỗi nhịp, đo ở chế độ dev).

## [0.0.5] – 2026-11-16 · Đợt 5: Giải thích, thuật ngữ, tìm nhanh, tour

### Thêm
- Thẻ "Vì sao lệnh này…" ở Chi tiết lệnh, giải thích theo quy tắc cho lệnh dừng, bị từ chối, chưa rõ, chờ kích hoạt…;
  câu rút gọn khi rê chuột vào badge trạng thái ở Sổ lệnh và Trung tâm lệnh.
- Tooltip thuật ngữ có công thức và ví dụ bằng số; trang `/thuat-ngu`.
- Tìm nhanh Ctrl+K (lệnh, mã, màn hình, thao tác, thuật ngữ; gõ không dấu).
- Tour 5 bước lần đầu cho từng vai trò.

## [0.0.4] – 2026-11-13 · Đợt 4: Sổ lệnh 3 mức, HUNT quét, mẫu chiến lược

### Thêm
- Sổ lệnh 3 mức mua/bán ở Đặt lệnh (bấm để điền giá) và Chi tiết lệnh.
- HUNT quét từng mức giá, không vượt giá tối đa; khung quét từng bước và "Xem lại".
- 6 mẫu chiến lược một chạm, trang `/mau-chien-luoc`.

## [0.0.3] – 2026-11-12 · Đợt 3: Chế độ Demo

### Thêm
- 6 kịch bản E2E tự chạy có chú thích, tô sáng, điều kiện kiểm tra và hộp kết quả; dữ liệu riêng, thoát thì khôi phục.

## [0.0.2] – 2026-11-11 · Đợt 2: Báo cáo hiệu quả thực hiện

### Thêm
- Báo cáo `/bao-cao/hieu-qua`: so giá bình quân với arrival và VWAP, tỷ lệ tham gia, biểu đồ theo chiến lược, xuất CSV.
- Thẻ "Hiệu quả" ở Chi tiết lệnh.

## [0.0.1] – 2026-11-10 · Đợt 1: Khung ứng dụng và Trung tâm lệnh

### Thêm
- Trang giới thiệu + đăng nhập gộp; khung ứng dụng có thanh bên theo vai trò và thanh trên.
- Trung tâm lệnh: 4 KPI, lệnh cần chú ý, hoạt động gần nhất.
- Trung tâm thông báo có số chưa đọc.

## [0.0.0] – 2026-11-06 → 2026-11-09 · Nền tảng (trước Đợt 1)

### Thêm
- 5 màn nghiệp vụ: Đặt lệnh nâng cao (kiểm luật HOSE), Sổ lệnh, Chi tiết lệnh, Giám sát hệ thống (bơm lỗi, kill switch),
  Cấu hình chiến lược (maker-checker).
- Engine giả lập sinh lệnh con, khớp, ATO/ATC, đối soát; API giả lập bằng MSW.
- Bộ test case E2E và bảng phủ test.

[0.1.0]: https://github.com/tonypham-hp/OMS_Algo/compare/main...test/fe-e2e-polish

