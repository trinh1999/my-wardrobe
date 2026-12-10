# Báo cáo triển khai My Wardrobe — 10/12/2026

## Kết quả theo phase

| Phase | Kết quả                                                                                                                                                                                                                |
| ----- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1     | Hoàn thành layout responsive, 5 tab tiếng Việt, Pinia/Router, IndexedDB/Dexie schema 1, CRUD, nhiều ảnh/camera input, preview, resize/nén và màu chủ đạo Canvas.                                                       |
| 2     | Hoàn thành engine offline tách riêng, chọn món chủ đạo, hoàn cảnh/phong cách/mùa, tối đa 5 outfit khác nhau, ảnh thật/collage, điểm/lý do/cách mặc/món thiếu, đổi món, lưu và chỉnh sửa outfit, lịch sử và số lần mặc. |
| 3     | Hoàn thành ZIP backup/restore với validation và transaction; PWA/icons/offline/update prompt; workflow Pages có base path động và hash router. Đã kiểm thử local, chưa deploy GitHub.                                  |
| 4     | Hoàn thành đánh giá sơ bộ và interface mở rộng. Chưa tích hợp model AI vì chưa benchmark điện thoại, dung lượng và giấy phép cần được chốt. Nhập thủ công đang hoạt động.                                              |

Docker Compose và service `web` không thay đổi; không cài Node/npm trên Ubuntu. Vue và các công cụ được nâng patch tương thích theo lockfile, không downgrade Vue hoặc Node. Các lệnh npm, build, unit test và E2E đều chạy trong Docker. Không tạo remote, commit, push hoặc deploy.

## Kiểm tra thực tế

- `docker compose run --rm web npm run typecheck`: đạt, không lỗi TypeScript.
- `docker compose run --rm web npm test`: **28/28** unit test, **4/4** file test đạt.
- `docker compose run --rm web npm run build`: đạt bằng user Compose mặc định; sinh manifest, service worker và precache các route.
- Chromium E2E trên production preview: **6/6** bài đạt, bao gồm luồng CRUD đầy đủ, nén ảnh thực, lưu qua reload, yêu thích, đổi món, ghi nhận mặc, chỉnh outfit, ZIP roundtrip, upload nhiều ảnh/ảnh lỗi, responsive, offline và cập nhật service worker không mất dữ liệu.
- Build với `VITE_BASE_PATH=/my-wardrobe/` và E2E deployment riêng: **1/1** đạt; xác nhận manifest/scope/icon, hash reload, lazy route offline trong repository subpath.
- Responsive: 390px với 5 route và cả tủ đồ có dữ liệu, 320px trang chủ; không tràn ngang trong các trường hợp đã chạy. Desktop screenshot 1440px; đã mở bản dev tại `http://localhost:5173/` bằng trình duyệt trong ứng dụng.
- Luồng CRUD E2E thu thập cả uncaught exception và console error; không có lỗi. Bản dev sau khi restart Vite cũng không có console error khi kiểm tra.
- `npm audit`: không có vulnerability được npm báo sau khi cập nhật dependency. Có override `glob` và `minimatch` cho dependency gián tiếp của Workbox; build/PWA đã chạy qua với override này.
- Một lần build sau E2E root vướng quyền ghi `dist/sw.js`; đã sửa quyền file sinh ra và xác nhận build lại thành công. Image E2E riêng được chạy bằng user thường trong hướng dẫn hiện tại.

Ảnh E2E chỉ là các ảnh tổng hợp trong `tests/fixtures/`, không phải dữ liệu mặc định và không đi vào bundle production. Screenshot và trace nằm trong `test-results/`, không được Git theo dõi.

## Dependencies đã cài

Phiên bản thực tế từ `package-lock.json` (lockfile được dùng bởi `npm ci`):

| Nhóm           | Package              | Phiên bản |
| -------------- | -------------------- | --------- |
| Runtime        | `@lucide/vue`        | 1.89.0    |
| Runtime        | `dexie`              | 4.4.7     |
| Runtime        | `jszip`              | 3.10.2    |
| Runtime        | `pinia`              | 4.1.0     |
| Runtime        | `vue`                | 3.5.47    |
| Runtime        | `vue-router`         | 5.6.1     |
| Dev/test/build | `@playwright/test`   | 1.65.2    |
| Dev/test/build | `@tailwindcss/vite`  | 4.3.5     |
| Dev/test/build | `@types/node`        | 26.6.11   |
| Dev/test/build | `@vitejs/plugin-vue` | 6.1.1     |
| Dev/test/build | `@vue/tsconfig`      | 0.9.1     |
| Dev/test/build | `fake-indexeddb`     | 6.2.9     |
| Dev/test/build | `prettier`           | 3.10.2    |
| Dev/test/build | `tailwindcss`        | 4.3.5     |
| Dev/test/build | `typescript`         | 6.0.3     |
| Dev/test/build | `vite`               | 8.4.2     |
| Dev/test/build | `vite-plugin-pwa`    | 2.0.0     |
| Dev/test/build | `vitest`             | 5.1.2     |
| Dev/test/build | `vue-tsc`            | 3.4.1     |

`@lucide/vue` là gói Lucide Vue hiện được duy trì, thay cho `lucide-vue-next` bị npm đánh dấu deprecated. Image ứng dụng vẫn là `node:24-bookworm-slim`; image E2E cũng dựa trên Node 24.

## Giới hạn và phần chưa kiểm thử

- Chưa chạy trên phần cứng Android/iPhone; chưa xác nhận camera thực, hộp thoại cài PWA hoặc Safari trên thiết bị thật. Đã triển khai camera file input và hướng dẫn cài trong Cài đặt.
- Chưa triển khai AI phân loại/xóa nền, chưa benchmark tốc độ/RAM model; xem [đánh giá có nguồn](AI-EVALUATION.md). Phối đồ hiện là engine quy tắc, không phải AI giả.
- Chưa chạy workflow trên GitHub vì chưa có yêu cầu tạo remote/push/deploy. Base path đã kiểm thử local; quyền Pages và cấu hình repository vẫn cần thiết lập khi phát hành.
- IndexedDB phụ thuộc origin và trình duyệt, không tự đồng bộ. Lưu trữ bền vững cần trình duyệt cấp quyền, không được bảo đảm. Xuất ZIP định kỳ.
- Backup hỗ trợ schema 1, ZIP tối đa 100 MB, tổng giải nén 250 MB, metadata 5 MB, tối đa 5000 entry. ZIP không mã hóa. Dữ liệu quá lớn được báo lỗi rõ ràng; export cũng kiểm tra giới hạn tương ứng.
- Schema được version hóa; chưa có nâng cấp từ schema production cũ vì đây là bản đầu. Khi nâng schema phải thêm version/upgrade và kiểm thử migration; không sửa version 1 hiện có.
- Engine có thể trả ít hơn 3 kết hợp nếu các món hiện có không tạo đủ tổ hợp. Phân tích màu có thể nhận nhầm nền; người dùng có thể chỉnh lại.

## Chạy và deploy

Xem [README](../README.md) để có đầy đủ lệnh chạy, test, production preview, PWA và GitHub Pages. Chạy ngay:

```bash
docker compose up -d
```

Mở [My Wardrobe local](http://localhost:5173/). Để deploy sau này: push source và lockfile lên nhánh `main`, chọn **Settings → Pages → GitHub Actions**. Workflow tự xác định repository base, build `dist` và deploy. Không đưa ảnh cá nhân, backup hoặc API key vào repository.

## Danh sách file

### Chỉnh sửa

- `.gitignore`
- `README.md`
- `index.html`
- `package-lock.json`
- `package.json`
- `public/favicon.svg`
- `src/App.vue`
- `src/main.ts`
- `src/style.css`
- `vite.config.ts`

### Xóa starter không còn dùng

- `public/icons.svg`
- `src/assets/hero.png`
- `src/assets/vite.svg`
- `src/assets/vue.svg`
- `src/components/HelloWorld.vue`

### Tạo mới

- `.dockerignore`
- `.github/workflows/deploy.yml`
- `Dockerfile.e2e`
- `docs/AI-EVALUATION.md`
- `docs/IMPLEMENTATION.md`
- `playwright.config.ts`
- `public/icons/apple-touch-icon.png`
- `public/icons/icon-192.png`
- `public/icons/icon-512.png`
- `public/icons/maskable-512.png`
- `src/components/ClothingCard.vue`
- `src/components/ClothingEditor.vue`
- `src/components/ConfirmDialog.vue`
- `src/components/EmptyState.vue`
- `src/components/ItemImage.vue`
- `src/components/OutfitCard.vue`
- `src/components/WardrobeArt.vue`
- `src/composables/useBlobUrl.ts`
- `src/env.d.ts`
- `src/router.ts`
- `src/services/backup.ts`
- `src/services/database.ts`
- `src/services/images.ts`
- `src/services/recommendation.ts`
- `src/stores/ui.ts`
- `src/stores/wardrobe.ts`
- `src/types.ts`
- `src/views/FavoritesView.vue`
- `src/views/HomeView.vue`
- `src/views/SettingsView.vue`
- `src/views/StyleView.vue`
- `src/views/WardrobeView.vue`
- `tests/data.test.ts`
- `tests/e2e/app.spec.ts`
- `tests/e2e/deployment.spec.ts`
- `tests/fixtures.ts`
- `tests/fixtures/ao-linen.jpg`
- `tests/fixtures/ao-trang.jpg`
- `tests/fixtures/ao-xanh.jpg`
- `tests/fixtures/giay.jpg`
- `tests/fixtures/quan-be.jpg`
- `tests/fixtures/quan-den.jpg`
- `tests/images.test.ts`
- `tests/recommendation.test.ts`
- `tests/setup.ts`
- `tests/store.test.ts`
