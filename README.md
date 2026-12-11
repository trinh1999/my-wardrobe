# My Wardrobe · Tủ đồ cá nhân

Ứng dụng Vue 3 tiếng Việt, mobile-first, lưu quần áo và ảnh trên thiết bị. Offline dùng độc lập; AI Gemini là tùy chọn, mặc định tắt, dùng proxy serverless có xác thực hoặc BYOK chỉ trong bộ nhớ phiên. Tủ đồ mới hoàn toàn trống; hình minh họa trang chủ không phải dữ liệu người dùng.

## Chạy bằng Docker

Giữ nguyên `compose.yml`, image `node:24-bookworm-slim` và dịch vụ `web` hiện có. Không cần Node/npm trên Ubuntu.

```bash
docker compose run --rm web npm ci
docker compose up -d
```

Mở [http://localhost:5173/](http://localhost:5173/). Sau khi thay dependency, dùng `docker compose restart web` để Vite nhận phiên bản mới.

```bash
docker compose run --rm web npm run typecheck
docker compose run --rm web npm test
docker compose run --rm web npm run build
```

Xem bản production và thử PWA tại [http://localhost:4173/](http://localhost:4173/):

```bash
docker compose run --rm -p 4173:4173 web npm run preview -- --host 0.0.0.0 --port 4173
```

Service worker được bật trong production; dev không cài service worker. Chờ thông báo “Tủ đồ đã sẵn sàng sử dụng offline”, sau đó thử tải lại khi mất mạng. Không dùng preview cho lưu trữ production lâu dài.

Kiểm thử Chromium bằng image riêng; thư viện hệ thống chỉ cài trong image kiểm thử và dịch vụ web được giữ nguyên:

```bash
docker build -f Dockerfile.e2e -t my-wardrobe-e2e .
docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp -v "$PWD:/app" my-wardrobe-e2e npm run test:e2e
```

Build trước khi chạy E2E. Playwright tự mở preview nội bộ cổng 4173, mỗi test dùng browser context riêng. Test mặc định nhập ảnh tổng hợp trong `tests/fixtures`; có thể mount ZIP mẫu ngoài repository bằng `WARDROBE_BACKUP_PATH` theo [báo cáo restore](docs/RESTORE-BACKUP-FIX.md). Các bài cần ZIP ngoài sẽ skip rõ lý do khi không cung cấp file. Không ghi dữ liệu mẫu vào tủ đồ của người dùng. Kết quả nằm trong `test-results/` (được gitignore).

## Chức năng

- 5 màn hình: Trang chủ, Tủ đồ, Phối đồ, Yêu thích, Cài đặt; điều hướng dưới trên mobile, sidebar trên desktop.
- Chọn nhiều ảnh hoặc dùng camera, xem trước từng ảnh và chỉnh thông tin trước khi lưu đồng loạt. Tối đa 20 ảnh/lần và 20 MB/ảnh. Trình duyệt phải giải mã được ảnh; SVG bị từ chối. Canvas resize tối đa 1200px, nén WebP (hoặc định dạng fallback của trình duyệt), phân tích màu chủ đạo.
- CRUD đủ thông tin quần áo, màu phụ, độ trang trọng; tìm kiếm, bộ lọc danh mục/màu gần nhất/mùa/phong cách và sắp xếp theo ngày hoặc số lần mặc.
- Gợi ý offline dựa trên màu trung tính/tương đồng/bổ túc, phong cách, hoàn cảnh, mùa, họa tiết và độ trang trọng. Chọn món chủ đạo, tạo lại, đổi món cùng danh mục; lưu outfit, sửa tên/ghi chú/thành phần, xóa và ghi nhận đã mặc.
- Engine offline trả 0–5 tổ hợp đủ phần chính, đạt ngưỡng chất lượng và đa dạng; không cố lấp đầy số lượng. Món còn thiếu chỉ hiển thị dưới dạng gợi ý bổ sung; không tạo ID quần áo giả. Collage dùng ảnh thật đã lưu.
- ZIP chứa metadata, cả ảnh gốc đã nén và ảnh xử lý nếu có. Kiểm tra schema, kiểu dữ liệu, ID, tham chiếu, đường dẫn, ảnh và giới hạn dung lượng trước khi ghi. Gộp giữ nguyên dữ liệu hiện tại nếu trùng ID; thay thế thực hiện trong một transaction có xác nhận.
- PWA manifest, 192/512 PNG, maskable icon, Apple touch icon, precache các route, thông báo offline và thông báo bản cập nhật có nút áp dụng. IndexedDB không bị xóa khi service worker cập nhật.

## AI Stylist và Smart Refinement (Phase 5.3)

Trong Cài đặt, chọn proxy có đăng nhập (khuyến nghị) hoặc BYOK thử nghiệm. Chỉ nhập key/token vào ứng dụng, không gửi qua chat. Đồng ý chia sẻ ảnh trước khi bật; tải lại trang sẽ quên thông tin phiên. Trong editor, chọn vùng cắt, kiểm tra ảnh rồi dùng “AI phân tích ảnh”, duyệt kết quả và lưu. Trong Phối đồ chỉ có hai tab AI Stylist và Phối nhanh — Offline. AI Stylist gửi compact JSON của toàn bộ tủ khi vừa context, không gửi ảnh. Trên từng outfit, chọn “Phân tích nâng cao”, xem tối đa 6 ảnh đúng vùng cắt và xác nhận để hoàn thiện chính outfit đó; không phối lại từ đầu. Có năm mục tiêu nâng cao (giữ nguyên, phụ kiện, thời trang, cá tính, yêu cầu riêng), tùy chọn giữ anchor và các bước mặc cụ thể có điều kiện. Bản gốc / Nâng cao cho phép so sánh thay đổi và lưu phiên bản mình thích. Cài đặt có AI phân tích tủ đồ với checkpoint/pause/resume, profile lưu lâu dài. Phối nhanh offline không gọi Gemini. Xem [báo cáo Phase 5.3](docs/SMART-OUTFIT-REFINEMENT.md) cho goals, styling actions, cache, kiểm thử và hướng dẫn localhost; [Phase 5.1](docs/AI-STYLIST-OPTIMIZATION.md) ghi số đo tối ưu hồ sơ và batch/quota.

## Dữ liệu và migration

Dexie giữ nguyên version 1 (`clothes`, `outfits`, `wearHistory`, `settings`) và nâng cộng thêm version 2 (`aiAnalysis`, `feedback`), version 3 (`analysisJobs`, `recommendationCache`). Ảnh là Blob trong IndexedDB, Object URL chỉ dùng tạm để hiển thị và được revoke khi thay ảnh/unmount. Không dùng localStorage cho ảnh. Các thao tác nhiều bảng dùng transaction: ghi nhận mặc, xóa món đồ và khôi phục backup.

Khi nâng schema: giữ nguyên khai báo version cũ, thêm `.version(2).stores(...).upgrade(transaction => ...)`, kiểm thử từ database version 1 trước khi phát hành. Không gọi `db.delete()` trong migration hoặc cập nhật PWA. Backup xuất schema 3, nhập được schema 1, 2 và 3; phiên bản khác bị từ chối. AI metadata, Smart Profile và feedback được backup; cache có thể tái tạo và lượt phân tích đang dở không xuất. Key/token không được lưu trong DB hoặc backup.

Dữ liệu thuộc **origin của trình duyệt**. Đổi cổng, domain hoặc trình duyệt tạo vùng lưu trữ khác. Không tự đồng bộ thiết bị. Trình duyệt có thể thu hồi dữ liệu nếu thiếu bộ nhớ; chức năng yêu cầu lưu trữ bền vững không bảo đảm được cấp. Hãy xuất ZIP định kỳ, đặc biệt trước khi xóa dữ liệu hoặc đổi thiết bị. Giới hạn nhập backup: ZIP 100 MB, tổng giải nén 250 MB, mỗi file 20 MB, metadata 5 MB, tối đa 5000 entry. ZIP chưa mã hóa; giữ file riêng tư.

Xem [báo cáo Phase 5, cấu hình Gemini và proxy](docs/PHASE-5-AI-STYLIST.md). [Đánh giá AI trên thiết bị](docs/AI-EVALUATION.md) là ghi chép lịch sử trước Phase 5. Camera phần cứng, cài PWA và tương thích Safari/Android cần kiểm tra trên điện thoại thật; E2E Chromium không thay thế các kiểm tra đó.

## Deploy GitHub Pages

Lần làm việc Phase 5 không commit, push hoặc deploy. Khi bạn muốn phát hành:

1. Tự tạo repository GitHub và push source cùng `package-lock.json` lên nhánh `main`.
2. Trong **Settings → Pages → Build and deployment**, chọn **GitHub Actions**.
3. Workflow `.github/workflows/deploy.yml` chạy `npm ci`, typecheck, unit test và build trong container Node 24, rồi deploy `dist` bằng Pages Actions.
4. Workflow tự lấy tên repo từ `GITHUB_REPOSITORY`, dùng base `/<repo>/`; repo `*.github.io` dùng `/`. Không hardcode username. Router dùng hash nên reload route không cần server rewrite.
5. Nếu dùng custom domain ở root, đổi `VITE_BASE_PATH` thành `/` trong bước build và cấu hình domain trong Pages. Manifest, assets và SW dùng cùng base.

Kiểm tra thủ công repository base path bằng Docker:

```bash
docker compose run --rm -e VITE_BASE_PATH=/my-wardrobe/ web npm run build
docker compose run --rm -p 4173:4173 -e VITE_BASE_PATH=/my-wardrobe/ web npm run preview -- --host 0.0.0.0 --port 4173
```

Mở `http://localhost:4173/my-wardrobe/#/wardrobe`. Chạy build không có biến môi trường để trở lại base `/`.

GitHub Pages phục vụ ứng dụng tĩnh. Tủ đồ lưu trên máy; khi chủ động dùng AI sau đồng ý, ứng dụng gửi ảnh đã cắt/thu nhỏ và metadata cần thiết tới Google. Không commit ảnh cá nhân, ZIP, dữ liệu người dùng hoặc API key. Các ảnh trong `tests/fixtures` là ảnh tổng hợp dành riêng cho kiểm thử.

## Cấu trúc chính

| Đường dẫn                                                      | Chức năng                                   |
| -------------------------------------------------------------- | ------------------------------------------- |
| `src/types.ts`                                                 | Domain model, AI metadata và feedback       |
| `src/services/database.ts`                                     | Schema, transaction và lỗi lưu trữ          |
| `src/services/images.ts`                                       | Kiểm tra, nén ảnh, nhận diện màu            |
| `src/services/ai/`, `infra/worker/`                            | Gemini, validation, cache, JWT proxy        |
| `src/services/recommendation.ts`                               | Engine phối đồ offline độc lập              |
| `src/services/backup.ts`                                       | ZIP export, validation và restore           |
| `src/stores/`                                                  | Pinia dữ liệu và editor                     |
| `src/views/`                                                   | 5 trang ứng dụng                            |
| `src/components/`                                              | Editor, collage, cards, dialog, empty state |
| `src/composables/useBlobUrl.ts`                                | Vòng đời Object URL                         |
| `src/router.ts`, `src/App.vue`, `src/main.ts`, `src/style.css` | Điều hướng và giao diện                     |
| `vite.config.ts`, `public/icons/`, `index.html`                | Build và PWA                                |
| `tests/`, `playwright.config.ts`                               | Unit test, IndexedDB và E2E Chromium        |
| `.github/workflows/deploy.yml`                                 | GitHub Pages CI/CD                          |

Xem [báo cáo triển khai ban đầu](docs/IMPLEMENTATION.md) và [báo cáo Phase 5.3 hiện tại](docs/SMART-OUTFIT-REFINEMENT.md) cho dependencies, kiểm thử và các giới hạn.
