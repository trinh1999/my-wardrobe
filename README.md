# My Wardrobe · Tủ đồ cá nhân

Ứng dụng Vue 3 tiếng Việt, mobile-first, lưu quần áo và ảnh trên thiết bị. Không backend, không tài khoản và không API trả phí. Tủ đồ mới hoàn toàn trống; hình minh họa trang chủ không phải dữ liệu người dùng.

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

Build trước khi chạy E2E. Playwright tự mở preview nội bộ cổng 4173, mỗi test dùng browser context riêng, chỉ nhập ảnh tổng hợp trong `tests/fixtures`. Không ghi dữ liệu mẫu vào tủ đồ của người dùng. Kết quả nằm trong `test-results/` (được gitignore).

## Chức năng

- 5 màn hình: Trang chủ, Tủ đồ, Phối đồ, Yêu thích, Cài đặt; điều hướng dưới trên mobile, sidebar trên desktop.
- Chọn nhiều ảnh hoặc dùng camera, xem trước từng ảnh và chỉnh thông tin trước khi lưu đồng loạt. Tối đa 20 ảnh/lần và 20 MB/ảnh. Trình duyệt phải giải mã được ảnh; SVG bị từ chối. Canvas resize tối đa 1200px, nén WebP (hoặc định dạng fallback của trình duyệt), phân tích màu chủ đạo.
- CRUD đủ thông tin quần áo, màu phụ, độ trang trọng; tìm kiếm, bộ lọc danh mục/màu gần nhất/mùa/phong cách và sắp xếp theo ngày hoặc số lần mặc.
- Gợi ý offline dựa trên màu trung tính/tương đồng/bổ túc, phong cách, hoàn cảnh, mùa, họa tiết và độ trang trọng. Chọn món chủ đạo, tạo lại, đổi món cùng danh mục; lưu outfit, sửa tên/ghi chú/thành phần, xóa và ghi nhận đã mặc.
- Engine trả tối đa 5 tổ hợp khác nhau; có thể ít hơn 3 khi số tổ hợp thực tế không đủ. Món còn thiếu chỉ hiển thị dưới dạng gợi ý bổ sung; không tạo ID quần áo giả. Collage dùng ảnh thật đã lưu.
- ZIP chứa metadata, cả ảnh gốc đã nén và ảnh xử lý nếu có. Kiểm tra schema, kiểu dữ liệu, ID, tham chiếu, đường dẫn, ảnh và giới hạn dung lượng trước khi ghi. Gộp giữ nguyên dữ liệu hiện tại nếu trùng ID; thay thế thực hiện trong một transaction có xác nhận.
- PWA manifest, 192/512 PNG, maskable icon, Apple touch icon, precache các route, thông báo offline và thông báo bản cập nhật có nút áp dụng. IndexedDB không bị xóa khi service worker cập nhật.

## Dữ liệu và migration

Dexie schema version 1 có `clothes`, `outfits`, `wearHistory`, `settings`. Ảnh là Blob trong IndexedDB, Object URL chỉ dùng tạm để hiển thị và được revoke khi thay ảnh/unmount. Không dùng localStorage cho ảnh. Các thao tác nhiều bảng dùng transaction: ghi nhận mặc, xóa món đồ và khôi phục backup.

Khi nâng schema: giữ nguyên khai báo version cũ, thêm `.version(2).stores(...).upgrade(transaction => ...)`, kiểm thử từ database version 1 trước khi phát hành. Không gọi `db.delete()` trong migration hoặc cập nhật PWA. Backup hiện hỗ trợ schema 1; phiên bản khác bị từ chối rõ ràng để tránh mất dữ liệu. Khi thêm schema mới, cần bổ sung bộ chuyển đổi backup cùng migration.

Dữ liệu thuộc **origin của trình duyệt**. Đổi cổng, domain hoặc trình duyệt tạo vùng lưu trữ khác. Không tự đồng bộ thiết bị. Trình duyệt có thể thu hồi dữ liệu nếu thiếu bộ nhớ; chức năng yêu cầu lưu trữ bền vững không bảo đảm được cấp. Hãy xuất ZIP định kỳ, đặc biệt trước khi xóa dữ liệu hoặc đổi thiết bị. Giới hạn nhập backup: ZIP 100 MB, tổng giải nén 250 MB, mỗi file 20 MB, metadata 5 MB, tối đa 5000 entry. ZIP chưa mã hóa; giữ file riêng tư.

Xem [đánh giá AI và quyết định chưa tích hợp](docs/AI-EVALUATION.md). Camera phần cứng, cài PWA và tương thích Safari/Android cần kiểm tra trên điện thoại thật; E2E Chromium không thay thế các kiểm tra đó.

## Deploy GitHub Pages

Chưa tạo remote, push hoặc deploy từ môi trường hiện tại. Khi bạn muốn phát hành:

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

GitHub Pages phục vụ ứng dụng tĩnh, còn ảnh/tủ đồ vẫn chỉ trên máy người dùng. Không commit ảnh cá nhân, ZIP, dữ liệu người dùng hoặc API key. Các ảnh trong `tests/fixtures` là ảnh tổng hợp dành riêng cho kiểm thử.

## Cấu trúc chính

| Đường dẫn                                                      | Chức năng                                   |
| -------------------------------------------------------------- | ------------------------------------------- |
| `src/types.ts`                                                 | Domain model và interface AI tương lai      |
| `src/services/database.ts`                                     | Schema, transaction và lỗi lưu trữ          |
| `src/services/images.ts`                                       | Kiểm tra, nén ảnh, nhận diện màu            |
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

Phiên bản cài chính xác và kết quả kiểm tra được ghi trong [báo cáo triển khai](docs/IMPLEMENTATION.md).
