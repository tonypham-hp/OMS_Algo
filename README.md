# OMS Algo

**Hệ thống quản lý lệnh nâng cao (Advanced Order Management System) cho thị trường chứng khoán Việt Nam, bản demo frontend.**
Khách hàng và dealer đặt các loại lệnh nâng cao (Stop, Stop Limit, Take Profit, Trailing Stop, OCO, Bracket, Iceberg, TWAP, VWAP, POV, HUNT, PRO...); OMS chia lệnh con, theo dõi khớp, xử lý lỗi và đối soát. Frontend chạy độc lập bằng dữ liệu giả lập (MSW), chưa có backend.

![Phiên bản](https://img.shields.io/badge/phi%C3%AAn%20b%E1%BA%A3n-0.9.0--dev-blue)
![Trạng thái](https://img.shields.io/badge/tr%E1%BA%A1ng%20th%C3%A1i-demo%20frontend-orange)
![License](https://img.shields.io/badge/license-ch%C6%B0a%20c%C3%B4ng%20b%E1%BB%91-lightgrey)

![Trung tâm lệnh, 1440×900](docs/screenshots/v0.1.0/02-trung-tam.png)

## Mục lục

1. [Tính năng chính](#tính-năng-chính)
2. [Công nghệ sử dụng](#công-nghệ-sử-dụng)
3. [Kiến trúc thư mục](#kiến-trúc-thư-mục)
4. [Bắt đầu nhanh](#bắt-đầu-nhanh)
5. [Chế độ Demo và tài khoản](#chế-độ-demo-và-tài-khoản)
6. [Màn hình](#màn-hình)
7. [Lộ trình phát triển](#lộ-trình-phát-triển)
8. [Tài liệu](#tài-liệu)
9. [Giấy phép và ghi công](#giấy-phép-và-ghi-công)
10. [Liên hệ](#liên-hệ)

## Tính năng chính

Đặc tả đầy đủ: [docs/frontend-spec.md](docs/frontend-spec.md). Thay đổi theo phiên bản: [CHANGELOG.md](CHANGELOG.md).

### Sổ lệnh và khớp lệnh

- **Đặt lệnh nâng cao** (`/dat-lenh`): ticket cho 13 loại lệnh (gồm LO thường và PRO), lô chẵn và lô lẻ, kiểm tra luật ngay khi nhập, bảng giá thu gọn.
- **Sổ lệnh 3 mức**: 3 mức mua, 3 mức bán theo luật HOSE; bấm một mức để điền giá vào lệnh; trong ATO/ATC hiện giá dự kiến khớp.
- **HUNT quét từng mức**: quét lần lượt từng mức giá, không vượt giá tối đa (mua) hoặc thấp hơn giá tối thiểu (bán); Chi tiết lệnh hiện từng bước quét và cho phát lại.
- **Mẫu chiến lược** (`/mau-chien-luoc`): 6 mẫu một chạm điền sẵn form, vẫn sửa được mọi ô.
- **Luật giao dịch theo KRX**: luật là dữ liệu cấu hình theo bảng giao dịch × ngày hiệu lực (HOSE, HNX, UPCoM; mã HNX sang HOSE từ 28/12/2026); phiên ATO, liên tục, ATC; lô lẻ; sửa lệnh mất/giữ ưu tiên; room ngoại.
  Phiên đặc biệt: mã hạn chế giao dịch (khớp định kỳ 15 phút), tạm ngừng và giao dịch lại, lệnh thỏa thuận.

![Đặt lệnh nâng cao với dải mẫu và sổ lệnh 3 mức](docs/screenshots/dot4/dat-lenh-1440.png)

![Chi tiết lệnh HUNT quét từng mức](docs/screenshots/dot4/chi-tiet-hunt-1440.png)

### Lệnh nâng cao

- **GTD / TCO** (lệnh đến ngày) và **lệnh phát sinh**: khi lệnh gốc hoàn tất, hệ thống tự đặt lệnh mới theo cấu hình (tối đa 1 cấp).
- **Lệnh PRO**: LO tại giá trần (mua) hoặc giá sàn (bán), chỉ trong ATO và ATC.
- **TP/SL theo giá vốn** ở trang Vị thế (`/vi-the`).
- **Rổ lệnh** (`/ro-lenh`): gửi nhiều lệnh một lúc; mỗi chân đi qua đúng đường kiểm tra luật như lệnh đơn.

### Điều kiện và cảnh báo

- **Mô hình điều kiện dùng chung** (`src/conditions/`): hàm thuần, tối đa 5 điều kiện nối AND, khóa một lần, cổng theo phiên.
- **Cảnh báo giá** (`/canh-bao`): trình soạn điều kiện dạng chip, tạo nhanh từ Bảng giá và biểu đồ, đường cảnh báo trên biểu đồ.
- **Trung tâm thông báo** gộp: thông báo từ nhật ký lệnh, cảnh báo giá và các sự kiện lệnh; chuông có số chưa đọc, bấm để mở lệnh tương ứng.

### Quản lý rủi ro

- **Kiểm tra rủi ro trước khi gửi lệnh** (`src/risk/`, hàm thuần, hạn mức là tham số): giá trị lệnh tối đa, KL tối đa theo mã, tập trung vị thế, số lệnh đang mở theo mã và theo tài khoản, sức mua.
  Không đạt thì hiện lý do bằng tiếng Việt và chặn gửi; dùng quá 80% hạn mức thì cảnh báo nhưng vẫn gửi được. Áp cho form Đặt lệnh và Rổ lệnh, kèm khu "Tình trạng hạn mức".
- **Phân quyền theo vai trò** (Khách hàng, Dealer, Vận hành), kill switch và maker-checker ở màn Vận hành và Cấu hình.
- Giới hạn hiện tại: hạn mức là giá trị mặc định cố định, chưa có màn cấu hình; tiền khả dụng là số mẫu; kiểm tra nằm ở giao diện.

### Giám sát lệnh thuật toán

- **Lịch kỳ vọng và tiến độ** cho TWAP, VWAP, POV (hàm thuần): vượt lịch, đúng lịch, chậm lịch.
- **Blotter lệnh cha-con** (`/giam-sat-thuat-toan`): bảng dạng cây (TanStack Table) có ảo hóa dòng (TanStack Virtual), cột tiến độ và biểu đồ thực tế so với kỳ vọng.
- **Hàng đợi ngoại lệ**: chậm lịch quá ngưỡng, hệ thống tạm dừng, lệnh con lỗi; thao tác Tạm dừng, Tiếp tục, Kết thúc sớm; sửa hàng loạt (tạm dừng cả nhóm, đổi tỷ lệ POV).

### Trợ lý nháp lệnh tiếng Việt

- Gõ một câu như "mua 1000 FPT giá 118" hoặc "mua 2000 VNM nếu giá xuống dưới 80 trong phiên hôm nay"; trợ lý soạn **bản nháp** để kiểm tra, rồi mới Xác nhận gửi.
- Bộ phân tích **tất định, chạy offline**, không gọi mạng, không cần LLM; thiếu thông tin thì hỏi lại bằng tiếng Việt, không đoán bừa; không bao giờ tự gửi lệnh.
- Điểm mở rộng LLM (`IOrderAssistantAdapter`) có sẵn nhưng **tắt mặc định** và chưa có bản cài đặt thật.
- ATO, ATC, MP hiểu và kiểm theo luật phiên nhưng chưa gửi được, vì hệ thống chưa có loại lệnh cha tương ứng.

### Biểu đồ và phân tích

- **Biểu đồ nến** OHLCV 1m/5m/15m/1D bằng Lightweight Charts; **lệnh trên biểu đồ**: đường lệnh chờ, lớp phủ arrival/VWAP/điểm khớp, kéo để sửa giá (có kiểm biên và xác nhận), chuột phải để điền phiếu lệnh (không gửi).
- **Báo cáo hiệu quả thực hiện** (`/bao-cao/hieu-qua`): so giá khớp bình quân với arrival và VWAP, tỷ lệ tham gia, biểu đồ bps theo chiến lược, xuất CSV.
- **Lịch sử và đối soát** (`/bao-cao/lich-su`): lịch sử lệnh nhiều phiên, nhật ký kiểm toán, đối soát OMS với Core.

![Báo cáo hiệu quả thực hiện](docs/screenshots/dot2/bao-cao-1440.png)

![Đối soát OMS với Core](docs/screenshots/dot7/03-doi-soat.png)

### Bảng giá và Bàn làm việc

- **Bảng giá** (`/bang-gia`) trên AG Grid Community: 3 mức mua/bán, khớp lệnh, nước ngoài, room; ATO/ATC dự kiến; tab sàn, VN30, ETF, chứng quyền, danh mục theo dõi; chọn cột; bấm giá điền phiếu lệnh. Benchmark 2.000 mã × 10 cập nhật/giây (`npm run perf:board`).
- **Bàn làm việc** (`/ban-lam-viec`) dạng dock: kéo thả, gộp tab, thả nổi, bố cục có tên lưu theo tài khoản (xuất/nhập JSON), nhóm liên kết 4 màu.
- **Đa cửa sổ**: tách panel ra cửa sổ trình duyệt riêng, đặt lên màn hình thứ hai, phiếu lệnh mini luôn nổi.

![Bảng giá phiên liên tục](docs/screenshots/dot11a/bang-gia-lien-tuc.png)

![Bàn làm việc bố cục Chuyên nghiệp](docs/screenshots/dot10a/chuyen-nghiep-toi.png)

![Bàn làm việc và cửa sổ tách](docs/screenshots/dot10b/ban-lam-viec-va-cua-so-tach.png)

### Giao diện và trải nghiệm

- **Theme**: Tối (mặc định), Sáng, Tương phản cao tối/sáng, bảng màu mù màu; mật độ, cỡ chữ, nhấp nháy giá. Màu giá theo thông lệ thị trường VN, có ký hiệu ▲ ▼ T S không chỉ dựa vào màu. Chi tiết: [docs/theme.md](docs/theme.md).
- **Phím tắt** (B/S mở phiếu và không bao giờ gửi lệnh, Alt+1…9, "?" mở bảng phím tắt), điều hướng bảng theo mẫu Grid, đặt lệnh trọn vẹn bằng bàn phím.
- **Tìm nhanh Ctrl+K**: lệnh, mã, màn hình, thao tác, thuật ngữ; gõ không dấu cũng được.
- **Vì sao lệnh này…**: thẻ giải thích bằng tiếng Việt sinh theo quy tắc từ dữ liệu lệnh (không gọi AI), cùng **thuật ngữ** có tooltip và trang `/thuat-ngu`.
- **Hướng dẫn lần đầu**: tour 5 bước cho mỗi vai trò.

![Giao diện sáng](docs/screenshots/dot9/dat-lenh-sang.png)

![Giao diện tương phản cao tối](docs/screenshots/dot9/dat-lenh-tuong-phan-cao-toi.png)

![Chi tiết lệnh có thẻ giải thích](docs/screenshots/dot5/chi-tiet-paused-system.png)

![Tìm nhanh Ctrl+K](docs/screenshots/dot5/tim-nhanh-ctrl-k.png)

### Chế độ Demo

App tự chạy **16 kịch bản** có chú thích, tô sáng phần tử liên quan và tự chấm điều kiện kiểm tra: lệnh Iceberg, Stop → Iceberg, POV, HUNT, Core mất ACK, OMS sập, luật KRX, phiên đặc biệt, Bàn làm việc, tổng kết Đợt 12, giám sát TWAP chậm lịch... Demo chạy trên dữ liệu riêng; thoát thì dữ liệu về nguyên vẹn. Xem [Chế độ Demo và tài khoản](#chế-độ-demo-và-tài-khoản).

![Chế độ Demo đang chạy](docs/screenshots/v0.1.0/13-demo-dang-chay.png)

## Công nghệ sử dụng

| Nhóm | Công nghệ |
|---|---|
| Nền tảng | Vite 8, React 19, TypeScript 5.9, React Router 7 |
| Giao diện | Tailwind CSS 4, shadcn/ui (Radix UI), lucide-react, Geist (font) |
| Trạng thái và dữ liệu | Zustand, TanStack Query, React Hook Form, Zod |
| Bảng | TanStack Table 8, TanStack Virtual 3 (blotter lệnh cha-con), AG Grid Community 36 (Bảng giá) |
| Biểu đồ | Lightweight Charts 5 (nến, lệnh trên biểu đồ), Recharts 3 (biểu đồ báo cáo, tiến độ thuật toán) |
| Bàn làm việc | dockview-react 8, react-hotkeys-hook 5 |
| Dữ liệu giả lập | MSW 3, engine giả lập lệnh con/khớp/bơm lỗi trong `src/mocks/` |
| Kiểm thử | Vitest 5, Playwright, axe-core (`@axe-core/playwright`) |

Giấy phép từng gói thêm từ Đợt 9: xem [docs/licenses.md](docs/licenses.md). Tóm tắt: TanStack, AG Grid Community, dockview, react-hotkeys-hook là **MIT**; Lightweight Charts là **Apache-2.0** (có yêu cầu ghi công, xem [Giấy phép và ghi công](#giấy-phép-và-ghi-công)); `@axe-core/playwright` là MPL-2.0 và chỉ dùng khi kiểm thử.
AG Grid và dockview đều có bản trả phí riêng (Enterprise); dự án không cài và không dùng.

## Kiến trúc thư mục

```text
OMS_Algo/
├── frontend/                # Giao diện web (Vite + React + TypeScript), chạy với dữ liệu giả lập
│   ├── e2e/                 # Test Playwright (*.spec.ts) và fixture chung
│   └── src/
│       ├── pages/           # Mỗi màn hình một thư mục
│       ├── components/      # Thành phần dùng chung (gồm shadcn/ui, khối rủi ro, trạng thái)
│       ├── mocks/           # API giả lập (MSW), bộ giả lập giá, engine sinh lệnh con/khớp/bơm lỗi
│       ├── services/        # Hàm gọi API: nối backend thật chỉ cần đổi ở đây
│       ├── hooks/, store/   # Hook dữ liệu (TanStack Query) và store Zustand
│       ├── rules/           # Luật giao dịch KRX theo bảng × ngày hiệu lực (hàm thuần)
│       ├── conditions/      # Mô hình điều kiện dùng chung, cảnh báo giá
│       ├── risk/            # Kiểm tra rủi ro trước khi gửi lệnh (hàm thuần)
│       ├── algo/            # Lịch kỳ vọng, tiến độ, ngoại lệ, điều khiển, sửa hàng loạt cho lệnh thuật toán
│       ├── assistant/       # Trợ lý nháp lệnh tiếng Việt: bộ phân tích tất định, adapter LLM (tắt)
│       ├── baskets/         # Rổ lệnh
│       ├── portfolio/       # TP/SL theo giá vốn
│       ├── board/, market/  # Bảng giá (AG Grid), gộp tick, dữ liệu thị trường
│       ├── chart/           # Biểu đồ nến và lệnh trên biểu đồ
│       ├── workspace/, hotkeys/  # Bàn làm việc dock, nhóm liên kết, phím tắt, đa cửa sổ
│       ├── explain/, tour/  # Giải thích lệnh theo quy tắc, tour hướng dẫn
│       ├── demo/            # Bộ chạy Chế độ Demo và các kịch bản
│       ├── theme/, styles/  # Theme và token màu
│       ├── config/, types/  # Cấu hình (loại lệnh, thuật ngữ, điều hướng) và kiểu dữ liệu theo ERD
│       └── testing/         # Cờ chỉ dùng khi test e2e; không có trong bản build
├── backend/                 # Dịch vụ OMS chính (Python, FastAPI): chưa có code
├── simulators/              # Giả lập hệ thống bên ngoài (Core, giá): chưa có code
├── docs/                    # Đặc tả, test case, theme, giấy phép, báo cáo chất lượng, ảnh chụp theo đợt
└── NOTICE                   # Ghi công bắt buộc theo Apache-2.0
```

Nguyên tắc: logic nghiệp vụ (luật, điều kiện, rủi ro, thuật toán, trợ lý) là **hàm thuần**, tách khỏi UI và không gọi mạng, để test độc lập.

## Bắt đầu nhanh

Cần Node.js và npm.

```bash
cd frontend
npm ci
npm run dev
```

Mở địa chỉ Vite in ra (mặc định http://localhost:5173), chọn một tài khoản demo rồi bấm "Vào hệ thống". Không cần backend: mặc định app chạy với API giả lập (MSW).
Trạng thái giả lập (lệnh, giá, cấu hình) lưu trong localStorage của trình duyệt; nút "Về đầu ngày" trên header đưa mọi thứ về dữ liệu mẫu ban đầu.

Lệnh trong `frontend/`:

| Lệnh | Việc |
|---|---|
| `npm run dev` | Chạy dev |
| `npm run build` | Kiểm tra kiểu (`tsc -b`) và build |
| `npm run lint` | ESLint và kiểm tra màu chỉ dùng token đã định nghĩa |
| `npm run test` | Vitest. Test lệch tài liệu bị bỏ qua mặc định; chạy `VITE_TC_DEVIATIONS=1 npm run test` để xem chúng |
| `npm run test:e2e` | Playwright, 2 khung 1440×900 và 1366×768 (tự bật `npm run dev` nếu chưa chạy) |
| `npm run test:e2e:ui` | Playwright ở chế độ giao diện |
| `npm run test:all` | lint → Vitest → build → Playwright; dùng trước khi demo hoặc merge |
| `npm run tokens` | Sinh lại `src/styles/tokens.css` từ `src/config/theme.ts` |
| `npm run perf:workspace`, `npm run perf:board` | Đo hiệu năng Bàn làm việc và Bảng giá (không nằm trong `test:all`) |
| `npm run screenshots`, `npm run screenshots:dot7` ... `dot11b` | Chụp lại ảnh vào `docs/screenshots/` |

Chạy một file test: `npx vitest run src/assistant` hoặc `npx playwright test e2e/order-assistant.spec.ts --workers=1`.

**Biến môi trường** (`frontend/.env.example`):

| Biến | Ý nghĩa |
|---|---|
| `VITE_API_BASE_URL` | Địa chỉ backend FastAPI; để trống khi chạy mock |
| `VITE_USE_MOCK` | Mặc định `true`; đặt `false` để gọi backend thật |
| `VITE_DEMO_MODE` | `true`: mọi vai trò đều thấy nút "▶ Demo" (mặc định chỉ Vận hành) |

**Kiểm thử:** Vitest cho logic thuần và engine giả lập; Playwright chạy trên Chrome (hoặc Edge) có sẵn trong máy, không cần `npx playwright install`. Đồng hồ cố định (thứ Hai 16/11/2026, 09:10) và `Math.random` có seed nên kết quả lặp lại; lỗi console hay request lỗi đều làm test trượt; axe kiểm tương phản ở mọi theme. Số liệu: [docs/quality-report.md](docs/quality-report.md).

## Chế độ Demo và tài khoản

**Bật Demo:** đăng nhập `vanhanh`, bấm **▶ Demo** trên thanh trên cùng, chọn kịch bản (hoặc đặt `VITE_DEMO_MODE=true` trong `frontend/.env.local`).
Khung điều khiển ở đáy màn hình có Phát/Tạm dừng, Bước tiếp, Làm lại, tốc độ x1/x2/x4; bảng "Điều kiện kiểm tra" báo ĐẠT / KHÔNG ĐẠT / CHỜ; phím tắt `Space`, `→`, `Esc`. Kịch bản chạy trên sổ lệnh trống với random có seed cố định; thoát Demo thì mọi thứ trở về như trước.
Kịch bản trình bày 10 phút: [docs/demo-script.md](docs/demo-script.md); việc cần làm trước buổi demo: [docs/demo-checklist.md](docs/demo-checklist.md).

Không cần mật khẩu; trang đăng nhập có thẻ cho từng tài khoản:

| Tài khoản | Vai trò | Được dùng |
|---|---|---|
| `khachhang` | Khách hàng | Chỉ thấy lệnh của tài khoản mình; Lịch sử và nhật ký (không có tab Đối soát) |
| `dealer` | Dealer | Xem lệnh của nhiều tài khoản; Đối soát; tài khoản `058C345678` là nhà đầu tư nước ngoài (lệnh mua trừ room ngoại) |
| `vanhanh` | Vận hành | Mọi màn, trang Luật giao dịch, Giám sát hệ thống, Cấu hình |
| `vanhanh2` | Vận hành | Người duyệt thứ hai để demo maker-checker |

## Màn hình

| Đường dẫn | Màn hình |
|---|---|
| `/trung-tam` | Trung tâm lệnh: KPI, lệnh cần chú ý, hoạt động gần nhất (trang mặc định sau đăng nhập) |
| `/dat-lenh` | Đặt lệnh nâng cao, kèm Trợ lý nháp lệnh |
| `/so-lenh`, `/so-lenh/:id` | Sổ lệnh (có tab Thỏa thuận) và Chi tiết lệnh |
| `/giam-sat-thuat-toan` | Giám sát lệnh thuật toán |
| `/ro-lenh` | Rổ lệnh |
| `/vi-the` | Vị thế và TP/SL |
| `/canh-bao` | Cảnh báo giá |
| `/bang-gia` | Bảng giá |
| `/ban-lam-viec` | Bàn làm việc |
| `/mau-chien-luoc` | Mẫu chiến lược |
| `/bao-cao/hieu-qua`, `/bao-cao/lich-su` | Hiệu quả thực hiện; Lịch sử và đối soát |
| `/van-hanh` | Giám sát hệ thống (kill switch, bơm lỗi demo) |
| `/cau-hinh`, `/cau-hinh/luat` | Cấu hình chiến lược; Luật giao dịch |
| `/cai-dat`, `/thuat-ngu` | Cài đặt giao diện; Thuật ngữ |

## Lộ trình phát triển

Phiên bản hiện tại: **0.9.0-dev** (đã chạy test từng phần; `test:all` và Playwright toàn bộ cho các đợt gần đây do người phát triển tự chạy riêng).

| Đợt | Nội dung |
|---|---|
| 1 | Khung ứng dụng, đăng nhập, Trung tâm lệnh |
| 2 | Báo cáo hiệu quả thực hiện |
| 3 | Chế độ Demo |
| 4 | Sổ lệnh 3 mức, HUNT quét từng mức, mẫu chiến lược |
| 5 | Giải thích lệnh, thuật ngữ, tìm nhanh, tour |
| 6 | Chất lượng và hoàn thiện (truy cập bàn phím, bộ test) |
| 7 | Lịch sử, nhật ký kiểm toán, đối soát |
| 8A, 8B | Luật giao dịch theo KRX; phiên đặc biệt (hạn chế giao dịch, tạm ngừng, thỏa thuận) |
| 9 | Theme Sáng/Tối/Tương phản cao, màu giá VN, mù màu |
| 10A, 10B | Bàn làm việc dock, nhóm liên kết, phím tắt; đa cửa sổ và phiếu mini nổi |
| 11A, 11B | Bảng giá (AG Grid); biểu đồ nến và lệnh trên biểu đồ |
| 12 | Điều kiện dùng chung, cảnh báo giá, trung tâm thông báo, GTD/lệnh phát sinh, PRO và TP/SL, rổ lệnh |
| 13 | Bộ kiểm tra rủi ro trước khi gửi lệnh (13.1, 13.2) |
| 14 | Giám sát lệnh thuật toán nâng cao (14.1 → 14.5) |
| 15 | Trợ lý nháp lệnh tiếng Việt (offline) |

Đang lên kế hoạch cho giai đoạn tiếp theo (backend FastAPI thật, cấu hình hạn mức và phân quyền, adapter LLM thật cho trợ lý).

## Tài liệu

- [docs/frontend-spec.md](docs/frontend-spec.md): đặc tả frontend (màn hình, luật KRX, mô hình dữ liệu, quy tắc nghiệp vụ).
- [docs/test-cases/](docs/test-cases/): [bộ test case E2E](docs/test-cases/TC-E2E.md) và [bảng phủ test](docs/test-cases/coverage.md).
- [docs/backend-gaps.md](docs/backend-gaps.md): bảng, trường, API backend cần thêm ngoài ERD.
- [docs/quality-report.md](docs/quality-report.md), [docs/demo-script.md](docs/demo-script.md), [docs/demo-checklist.md](docs/demo-checklist.md).
- [docs/theme.md](docs/theme.md): theme, token màu, tỷ lệ tương phản.
- [docs/licenses.md](docs/licenses.md): giấy phép các gói thêm từ Đợt 9.

## Giấy phép và ghi công

- **Dự án**: nội bộ, chưa công bố license.
- **Ghi công bắt buộc (Apache-2.0)**: ứng dụng hiển thị biểu đồ bằng **TradingView Lightweight Charts™** (© TradingView, Inc., <https://www.tradingview.com/>), cấp phép theo Apache License 2.0.
  Ghi công nằm ở tệp [NOTICE](NOTICE), liên kết TradingView trên trang Giới thiệu và logo trên mỗi biểu đồ. Không xóa các mục này.
- Các thư viện khác: xem [docs/licenses.md](docs/licenses.md) và `frontend/package.json`.

## Liên hệ

- Tác giả / người phụ trách: _(chưa điền)_
- Email: _(chưa điền)_
