# My Wardrobe — Phase 5 AI Stylist

> Báo cáo lịch sử Phase 5. Kiến trúc hiện tại đã chuyển sang Profile-first (0 ảnh mặc định, tối đa 6 ảnh nâng cao), DB/backup 3. Xem [Phase 5.1](AI-STYLIST-OPTIMIZATION.md). Số đo và schema dưới đây thuộc thời điểm Phase 5.

Ngày kiểm tra: 11/12/2026. Source đã triển khai; chưa commit, push, deploy, tạo key hoặc bật billing. Gemini thật và tài khoản Cloudflare thật chưa được cấu hình trong môi trường này. Mọi kết quả AI trong automated test là mock, không phải bằng chứng về chất lượng stylist của model thật.

## Nguyên nhân engine cũ

`recommendation.ts` trước thay đổi chỉ chấm metadata, không nhìn ảnh. Điểm nền 48 và các phần thưởng dễ đạt làm tổ hợp thiếu phần chính vẫn có điểm cao. Khi không có áo + quần/váy hay đầm, engine tạo outfit một món; vòng variant tự thêm giày, túi, phụ kiện, áo khoác theo vị trí xoay trong pool. Mùa chủ yếu ảnh hưởng xếp hạng, không loại tổ hợp sai mùa. Họa tiết và độ trang trọng chỉ bị trừ nhẹ. Khi tái tạo, cửa sổ ứng viên xoay có thể đưa món kém phù hợp vào. Cuối cùng chọn tối đa 5 mà không có ngưỡng tối thiểu hoặc loại gần trùng.

Engine offline mới bắt buộc đầm hoặc áo + quần/váy; giày thiếu được ghi rõ. Lọc mùa, đồ vận động lệch công sở/tiệc, xung đột phần chính, nhiều họa tiết cạnh tranh, quá nhiều màu nổi và chênh lệch trang trọng. Chấm thêm phong cách, form rộng/rộng khi có metadata AI. Đánh giá phụ kiện theo toàn bộ tổ hợp; không bắt buộc thêm mọi loại. Ngưỡng 75/100, Jaccard tối đa 0,8 giữa hai outfit; seed chỉ xoay các tổ hợp đồng điểm. Có thể trả 0 với giải thích. Đây vẫn là thuật toán metadata, không phải AI nhận diện ảnh.

## Kiến trúc

```mermaid
flowchart LR
  UI[Vue: đồng ý + kiểm tra ảnh] --> Crop[Cắt cục bộ + thumbnail]
  Crop --> Provider[AiProvider / GeminiProvider]
  Provider -->|BYOK bộ nhớ phiên| Google[Gemini generateContent]
  Provider -->|JWT người dùng| Worker[Worker: verify JWT + giới hạn]
  Worker -->|Server secret| Google
  Google --> Validation[Zod + ID / anchor / completeness]
  Validation --> Review[Duyệt, chỉnh sửa hoặc lưu outfit]
  Review --> DB[(Dexie / IndexedDB)]
  DB --> Context[Sở thích + feedback + saved + lịch sử mặc]
  Context --> Provider
```

`AiProvider.generate()` độc lập với Gemini REST, có thể thay provider mà giữ validation và UI. Không dùng Google SDK. Yêu cầu JSON schema ngay ở API, sau đó Zod kiểm tra lại. ID phải thuộc shortlist; kiểm tra lại ownership trong DB sau khi chờ mạng. Không trùng ID, giữ anchor, đúng cấu trúc phần chính; swap chỉ đổi 1 món cùng danh mục, giữ mọi món khác và yêu cầu đánh giá lại toàn outfit. Món chủ đạo không thể đổi khi vẫn chọn làm anchor. Không tự lưu món “cần mua”. Kết quả dưới 70 điểm tự đánh giá, trùng hoặc gần trùng bị từ chối; điểm này là ý kiến model, không phải độ chính xác đã đo.

Shortlist tối đa 24, chia lượt qua các danh mục để không bị 24 áo chiếm hết; giữ anchor và các món phải giữ khi swap. Lọc sai mùa và đồ vận động rõ ràng lệch công sở/tiệc; các điều kiện mềm còn lại để model đánh giá ảnh và giải thích. Mỗi JPEG 320px có nhãn ID đi kèm; phân tích một ảnh dùng tối đa 640px. Request tối đa 2,5 MB, phản hồi tối đa 150 KB, timeout 45 giây. Không gửi ảnh gốc độ phân giải cao. Ghi chú cá nhân của quần áo không được đưa vào metadata ảnh. Context chỉ lấy 12 phản hồi, 8 outfit đã lưu, 8 lần mặc và hai sở thích.

Ảnh gửi theo vùng cắt riêng `aiCrop`, không thay Blob gốc. Editor có preview vùng gửi AI và xác nhận; stylist hiển thị đúng ảnh đã cắt. Không có tự nhận diện người/nền hoặc xóa nền tự động: người dùng cần chọn vùng chỉ chứa món đồ, hoặc dùng ảnh khác nếu không cắt riêng được. Chức năng offline không gửi ảnh ra mạng. Batch phân tích tuần tự tối đa 5 món, có tiến độ và AbortController. Kết quả chỉ áp dụng vào form sau xác nhận rồi người dùng mới lưu. Cache theo SHA-256 ảnh + vùng cắt + model + phiên bản prompt; có nút bỏ cache. Không cache response sai hoặc đã hủy.

## Model và chi phí đã kiểm tra

Mặc định `gemini-3.5-flash-lite`: stable, nhận ảnh và hỗ trợ structured output theo [tài liệu model chính thức](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite). Cho phép chọn thủ công `gemini-3.8-flash`; không đổi model tự động. [Danh sách ngôn ngữ Gemini](https://docs.cloud.google.com/gemini/platform/models/google-models?hl=en) có tiếng Việt; prompt và UI dùng tiếng Việt. Chưa đo chất lượng trả lời tiếng Việt bằng API thật.

[Pricing Gemini](https://ai.google.dev/gemini-api/docs/pricing) ghi Free Tier cho input/output của cả hai model tại ngày kiểm tra, và nội dung Free Tier có thể được dùng cải thiện sản phẩm. Không bảo đảm mọi project đều được cùng quota. [Hạn mức](https://ai.google.dev/gemini-api/docs/rate-limits) áp dụng theo project với RPM/TPM/RPD; xem quota thực tế trong AI Studio. App không bật billing và không dò model trả phí khi lỗi. Với key thuộc project có billing do người dùng đã bật bên ngoài, API có thể tính phí theo cấu hình project; app không thể xác minh billing từ key, nên người dùng cần chọn project Free Tier trước khi nhập.

[Workers Free](https://developers.cloudflare.com/workers/platform/limits/) hiện có 100.000 request/ngày, 10ms CPU/request, RAM 128MB; chờ mạng không tính CPU. Đây là lựa chọn khả thi cho tủ đồ cá nhân nhưng chưa benchmark JWT + xử lý payload trên hạ tầng thật để chứng minh nằm trong 10ms. Cần một domain Cloudflare sẵn có cho cấu hình mẫu; không mua domain tự động. Access có gói miễn phí cho nhóm nhỏ, nhưng phải kiểm tra quyền lợi tài khoản hiện tại trước khi triển khai; không đăng ký gói trả phí.

Binding mặc định 6 request/phút/người và 20/phút cho project là hạn mức ứng dụng, không phải quota Google. [Cloudflare Rate Limiting](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/) là gần đúng theo location, không phải trần chi phí toàn cầu. Chọn project Google Free Tier và hạn mức phù hợp; không coi binding này là bảo đảm chống phát sinh phí của project đã bật billing.

## Cấu hình BYOK thử nghiệm

1. Tự tạo key trong Google AI Studio trên project Free Tier, theo [hướng dẫn API key](https://ai.google.dev/gemini-api/docs/api-key). Không gửi key qua chat hoặc đưa vào repository.
2. Cài đặt → AI Stylist → BYOK thử nghiệm. Nhập key vào trường mật khẩu, chọn model đã được project cấp quyền, đọc thông tin chia sẻ và đồng ý.
3. Bật AI cho phiên này. Trường nhập được xóa ngay. Key chỉ nằm trong closure JavaScript, không ở Pinia, IndexedDB, localStorage, sessionStorage, ZIP hay `VITE_*`. Key được gửi bằng header, không query URL. JavaScript/extension có quyền vẫn có thể đọc key phía client.
4. Tắt AI hoặc reload để quên key/token; không tự khôi phục đồng ý sau reload. AI không làm việc nếu chưa cấu hình. Có lỗi thì chọn Phối nhanh — Offline rõ ràng.

## Chuẩn bị proxy serverless

Source nằm ở `infra/worker/index.ts`, cấu hình mẫu `infra/worker/wrangler.jsonc`. Chưa deploy. Proxy xác minh chữ ký RS256 bằng JWKS của team Cloudflare Access, issuer, audience, expiry/nbf và email allowlist. CORS là lớp bổ sung, không thay xác thực. Không dùng shared token tĩnh thay cho danh tính người dùng. Chỉ upstream Google `generateContent` trên allowlist model; không cho nhập URL upstream/tools. Giới hạn stream đầu vào ngay cả khi không có Content-Length. Không ghi request, key, JWT hay lỗi upstream thô; observability tắt trong cấu hình mẫu.

Các bước người quản trị thực hiện khi muốn triển khai:

1. Dùng tài khoản Workers Free và domain sẵn có. Chọn hostname, ví dụ `stylist.example.com`. Bổ sung custom domain route vào file Wrangler:
   ```json
   "routes": [{ "pattern": "stylist.example.com", "custom_domain": true }]
   ```
   Giữ `workers_dev: false`. Không có route mẫu thật được tạo trong lần triển khai source này.
2. Tạo Access Self-hosted application chỉ bảo vệ `stylist.example.com/login` (hoặc `/login*`) bằng email allowlist và thời hạn phiên ngắn. Lấy team domain và Application AUD. **Không đặt Access edge policy phủ toàn `/v1/ai`** trong cấu hình này: trình duyệt gọi cross-origin bằng Bearer; Worker tự xác thực JWT, còn OPTIONS không cần JWT. Nếu có application bao trùm hostname, điều chỉnh path để API đến được Worker; xem [Access application paths](https://developers.cloudflare.com/cloudflare-one/access-controls/policies/app-paths/).
3. Điền các vars không bí mật: `ALLOWED_ORIGIN` là origin Pages (ví dụ `https://username.github.io`, không gồm tên repo/path), `TEAM_DOMAIN=https://team.cloudflareaccess.com`, `ACCESS_AUD` của application login, `ALLOWED_EMAILS`. Đổi namespace rate limiter thành hai số duy nhất trong account và giảm limit nếu quota Google thấp hơn.
4. Nhập Gemini key qua server secret bằng Wrangler trong Docker, không ghi giá trị vào file hoặc command line. Chuẩn bị Cloudflare API token có quyền sửa Worker của đúng account, chỉ đọc vào biến shell phiên: Chỉ thực hiện khi chủ động muốn cấu hình tài khoản; các lệnh dưới chưa chạy:
   ```bash
   read -rs -p "Cloudflare API token: " CLOUDFLARE_API_TOKEN
   export CLOUDFLARE_API_TOKEN
   docker compose run --rm -it -e CLOUDFLARE_API_TOKEN web npx wrangler@4.173.1 secret put GEMINI_API_KEY --config infra/worker/wrangler.jsonc
   docker compose run --rm -e CLOUDFLARE_API_TOKEN web npx wrangler@4.173.1 deploy --dry-run --config infra/worker/wrangler.jsonc
   docker compose run --rm -e CLOUDFLARE_API_TOKEN web npx wrangler@4.173.1 deploy --config infra/worker/wrangler.jsonc
   unset CLOUDFLARE_API_TOKEN
   ```
   Wrangler cần >=4.36.0 cho rate binding. Khi chọn phiên bản cụ thể, kiểm tra bản 4 hiện hành; không cần cài Node trên Ubuntu. Các lệnh truyền tên biến môi trường, không chứa token literal trong lịch sử shell. Không commit token hoặc `.env`.
5. Mở `https://stylist.example.com/login`, đăng nhập Access. Trang chỉ dẫn lấy cookie `CF_Authorization` trong DevTools → Application → Cookies của host này. Dán JWT vào trường token của app và URL `https://stylist.example.com/v1/ai`. Đây là bước thủ công trong phiên, không gửi token qua chat. Token hết hạn cần đăng nhập lại. Trang login không phản chiếu token vào HTML/URL.
6. Kiểm tra trên tài khoản thật: sai/thiếu/hết hạn JWT bị từ chối; đúng email mới gọi được; 429 không auto retry; CPU/request trong Free Tier; đăng nhập cross-origin từ Pages; ảnh thật đã cắt; không có key trong bundle hoặc request frontend→proxy. Đây là những bước chưa kiểm thử live ở môi trường hiện tại.

## Database, backup và DataCloneError

Giữ nguyên khai báo Dexie version 1; version 2 chỉ thêm `aiAnalysis` và `feedback`. Clothing/outfit thêm AI metadata tùy chọn, không sửa record cũ. Preferences trong settings; feedback gồm rating, lý do, style, màu, ID và thời điểm. Phản hồi/histories chỉ làm context; không fine-tune hay huấn luyện model.

Backup xuất schema 2 và tiếp tục đọc schema 1. Giữ ảnh Blob, metadata AI, crop và feedback; cache suy ra được không xuất. Chặn settings tên chứa apiKey/token/secret/credential/proxy/aiEnabled khi export/import. Credentials thực tế không có đường ghi vào DB. Merge giữ bản hiện tại khi trùng ID; Replace chỉ clear các bảng trong cùng transaction. Nếu ghi lỗi, rollback mọi bảng, kể cả feedback/cache. `toPlainData` vẫn unwrap Proxy lồng nhau trước mọi đường lưu Pinia/restore/AI; không JSON stringify Blob để clone. Editor dùng bản nháp deep clone, sửa metadata AI rồi hủy không làm đổi Pinia hay DB.

Xem [điều tra DataCloneError](RESTORE-BACKUP-FIX.md) cho object gây lỗi, trace và regression Chromium qua Restore UI. Không xóa database hiện tại trong quá trình triển khai; test dùng origin/context hoặc database giả lập riêng.

## So sánh trước/sau

Chạy engine cũ lấy trực tiếp từ Git HEAD và engine mới trên cùng `tests/ai/quality-fixtures.ts`, trong Docker/Vitest. “Vi phạm” đo bằng completeness, mùa, pattern, formality và sports/occasion của bộ quy tắc mới; không phải nhãn thẩm mỹ do người đánh giá. File harness/baseline tạm đã được bỏ sau khi thu kết quả, 10 scenario regression vẫn giữ.

| Tình huống            | Outfit cũ / vi phạm | Outfit mới / vi phạm |
| --------------------- | ------------------: | -------------------: |
| Sơ mi trắng + quần âu |               2 / 1 |                2 / 0 |
| Áo thun + jeans       |               2 / 1 |                3 / 0 |
| Chân váy công sở      |               2 / 1 |                2 / 0 |
| Đầm dự tiệc           |               2 / 1 |                1 / 0 |
| Mùa đông              |               2 / 2 |                2 / 0 |
| Mùa hè                |               2 / 0 |                2 / 0 |
| Nhiều họa tiết        |               2 / 2 |                1 / 0 |
| Thể thao              |               2 / 0 |                2 / 0 |
| Tối giản              |               2 / 1 |                3 / 0 |
| Hàn Quốc              |               2 / 1 |                3 / 0 |

Ví dụ mùa đông: cũ xếp áo len + quần + giày + áo khoác được gắn Mùa nóng lên đầu, do vòng variant vẫn tự thêm áo khoác duy nhất trong tủ. Mới chọn áo len + quần + giày trước và loại áo khoác sai mùa. Với bộ công sở, kết hợp sơ mi trắng + quần âu + giày trung tính đứng trước các biến thể thêm phụ kiện; túi thể thao lệch hoàn cảnh bị loại. Ví dụ nhiều họa tiết: mới giữ áo hoa làm một điểm nhấn cùng váy/giày trơn, loại các tổ hợp cạnh tranh họa tiết. Đầm tiệc chỉ còn một lựa chọn phù hợp, không thêm túi thể thao cho đủ số lượng.

Backup mẫu `/home/trinhdt/Downloads/my-wardrobe-demo-100-backup.zip` chỉ mount read-only vào Docker, không đưa file/ảnh vào repository. Có 100 món, 100 ID duy nhất, ảnh WebP; 0 outfit, 0 history. Phân bố: 25 áo, 15 quần và 10 món cho mỗi danh mục còn lại; tất cả có style Tối giản, mùa Quanh năm và hoàn cảnh Hằng ngày. Regression kiểm tra import hợp lệ, Merge/Replace và reload. SHA-256 `d8ef9372d7bb4e63254818f0eca14432fa827fbc3c2983ae3a767cef04169915`. Ảnh minh họa và metadata mẫu không đủ để kết luận chất lượng thời trang ngoài đời.

## File và dependencies

- AI service mới: `src/services/ai/{types,gemini,session,images,prompts,validation,clothingAnalysis,outfitStylist,backupData}.ts`.
- UI mới: `AiSettings.vue`, `AiAnalysisPanel.vue`, `AiThumbnail.vue`, `PreferencesPanel.vue`. UI cập nhật: `ClothingEditor.vue`, `OutfitCard.vue`, `SettingsView.vue`, `StyleView.vue`, `style.css`.
- Domain/data/offline: `src/types.ts`, `services/database.ts`, `backup.ts`, `recommendation.ts`; giữ `cloneable.ts` và đường lưu `stores/wardrobe.ts` từ bản sửa restore.
- Proxy/typecheck: `.gitignore` (bỏ qua credentials/state Worker), `infra/worker/index.ts`, `wrangler.jsonc`, `tsconfig.worker.json`, `package.json`, `package-lock.json`. Mới thêm `zod` 4.6.7 cho schema và `jose` 6.3.1 cho JWT; không thêm SDK Gemini/backend server.
- Test: `tests/ai/` (provider, validation, cache/data/migration/backup, proxy, 10 quality scenarios), `tests/e2e/ai.spec.ts`; các test restore/cloneable trước đó giữ nguyên. Persistence fixtures dùng DTO outfit lịch sử thay vì nhờ engine mới tạo outfit một áo; test engine riêng đổi kỳ vọng thiếu phần chính sang kết quả rỗng, có assertion rõ ràng.
- Tài liệu: README, ghi chú lịch sử AI và báo cáo này. Compose, Node 24, port 5173, Vite Pages/PWA và workflow deploy giữ nguyên.

## Kết quả kiểm thử thực tế

Tất cả npm/build/test chạy trong Docker, không cài Node/npm trên Ubuntu. Lượt cuối:

| Kiểm tra                                                           | Kết quả thực tế                                                               |
| ------------------------------------------------------------------ | ----------------------------------------------------------------------------- |
| `npm run typecheck` (Vue + Worker), chạy trong `npm run build`     | PASS                                                                          |
| `npm run build`, base `/`                                          | PASS, PWA precache 19 entry, khoảng 553 KiB                                   |
| `npm test`                                                         | **86/86 PASS**, 10 file, không skip                                           |
| Toàn bộ `npm run test:e2e` Chromium, ZIP Downloads mount read-only | **20/20 PASS**, 48,1 giây, không skip                                         |
| Build `VITE_BASE_PATH=/my-wardrobe/` + `deployment.spec.ts`        | PASS, 1/1; manifest, icons, hash reload và offline                            |
| Worker `wrangler 4.173.1 deploy --dry-run`                         | PASS, bundle gzip 132,81 KiB, không đăng nhập/deploy                          |
| Mobile 320px/390px, desktop                                        | PASS assertion không tràn ngang; đã xem screenshot AI Stylist                 |
| Backup 100 món dùng AI mock                                        | 24 ảnh JPEG, đủ 8 danh mục, mỗi ảnh <=320px; không gửi 100 ảnh                |
| Restore cũ + mới                                                   | Blob, schema 1/2, Merge/Replace, duplicate ID, rollback, retry và reload PASS |

Build local cuối đã trở về base `/`; Compose và port 5173 không đổi. `npm run format:check` và `git diff --check` đều PASS trong bước hoàn tất.

Automated AI intercept Gemini bằng mock; test không gọi API thật. Test Chromium đọc ảnh thật từ IndexedDB, crop/resize bằng Canvas, review/edit/cache, anchor/swap, feedback/context, quota/ID lỗi, fallback, batch cancel, secret exclusion, mobile và reload. Test proxy dùng JWT RS256 ký tại chỗ/JWKS giả lập; không thay bằng “CORS pass” để chứng minh xác thực.

Chưa kiểm thử live: Gemini Free Tier, chất lượng stylist/nhận diện với ảnh quần áo thật, quota project thực tế, Access/Worker deploy, cold start/CPU Free Tier. Chưa kiểm thử phần cứng camera, cài PWA trên iOS/Android hoặc Safari thật. Chưa có xóa nền AI. Không báo live AI PASS.

## Phát hành khi người dùng chủ động yêu cầu

Frontend giữ GitHub Pages/hash router. Chạy npm ci, typecheck, unit, build và Chromium bằng Docker như README; kiểm tra `VITE_BASE_PATH=/<repo>/` trước khi phát hành. Không đưa key vào biến VITE. Cấu hình proxy độc lập theo hướng dẫn trên hoặc dùng BYOK thử nghiệm. Workflow Pages hiện có sẽ triển khai khi người quản trị tự push main; lần làm việc này không thực hiện commit/push/deploy.
