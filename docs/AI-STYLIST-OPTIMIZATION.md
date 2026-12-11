# My Wardrobe — Phase 5.1: Profile-first AI Stylist

> Báo cáo lịch sử Phase 5.1. Giao diện hiện tại có hai tab; nâng cao được thực hiện trên từng outfit. Xem [Phase 5.2](UNIFIED-AI-STYLIST.md). Số đo dưới đây thuộc Phase 5.1.

Kiểm tra ngày 11/12/2026. Đã sửa trực tiếp source, không commit/push/deploy, không tạo key hoặc bật billing. Giữ Vue/TypeScript/Vite/Pinia/Dexie/PWA, Compose Node 24, port 5173 và GitHub Pages. Mọi npm/build/test chạy trong Docker. Không đọc hoặc dùng key đang có trong trình duyệt của người dùng; automated test chỉ dùng key giả và chặn kết nối API thật.

## 1. Kết luận điều tra

Những điều đã xác minh từ source và Chromium:

- Phase 5 chọn tối đa 24 món và tạo JPEG 320px cho mọi lần phối. Lựa chọn có thể bỏ qua món thuộc các danh mục khác hoặc đứng sau trong pool; model không được xem toàn bộ tủ.
- Timeout 45 giây áp dụng đồng loạt, không phân biệt text/ảnh/model. Chưa có số đo từng giai đoạn. Vì vậy thông báo timeout chỉ chứng minh client đã hết thời gian chờ, **không chứng minh nguyên nhân là số ảnh**. Không có trace của lần gọi model chậm trong phiên người dùng, nên chưa kết luận nguyên nhân cụ thể ở phía Google, mạng, quota, thời gian sinh output hay xử lý model. [Tài liệu xử lý lỗi](https://ai.google.dev/gemini-api/docs/troubleshooting) cũng phân biệt các loại lỗi API; không suy ra tất cả từ timeout.
- Profile AI đã có nhưng chỉ dùng một phần; mỗi lần stylist vẫn gửi lại ảnh. Chưa có cache recommendation hoặc checkpoint phân tích toàn tủ.
- Diversity trước đây chỉ xét Jaccard toàn ID: cùng áo/quần, thay giày vẫn có thể vượt điều kiện. Điểm metadata bằng nhau không chứng minh các bộ khác biệt về thẩm mỹ.
- UI cũ gắn câu “Các món này chưa có trong tủ” cho mọi `missingItems`, dù chưa kiểm tra toàn bộ DB. Đây là lỗi ownership đã xác minh.

### Túi tote đen 081

File `/home/trinhdt/Downloads/my-wardrobe-demo-100-backup.zip` vẫn tồn tại, chỉ mount read-only vào Docker. Món **Túi tote đen 081** tồn tại, ID `5c54e6dd-1bfa-4c2b-a724-f6d25a5421a8`, category Túi xách, màu `#25252b`, style Tối giản, mùa Quanh năm, hoàn cảnh Hằng ngày.

Trong baseline mặc định đo được, món này **có trong shortlist 24 món**. Do không có request/response gốc của lần người dùng phản ánh, chưa thể xác định nó bị loại trong một bộ lọc/anchor khác hay AI nhầm giữa itemIds và missingItems. Không gán nguyên nhân shortlist cho lần đó khi chưa có bằng chứng.

Bản mới kiểm tra missingItems trên toàn kho sau phản hồi, theo tên, danh mục, màu và một số thuộc tính như tote. Có món tương đương sẽ chuyển sang “Đang sở hữu… chưa tự thêm vào outfit”; không tự chèn món vào bộ chưa được đánh giá tổng thể. Outfit cũ đã lưu cũng được đối chiếu khi render. Nếu không tìm thấy hoặc context bị rút gọn, UI dùng thông báo thận trọng, không khẳng định chắc chắn người dùng chưa sở hữu.

## 2. Kiến trúc trước/sau

```mermaid
flowchart TD
  A[Ảnh trong IndexedDB] -->|Chủ động đồng ý, mỗi request 1 ảnh| B[clothingAnalysis + cache hash/crop/model/prompt/schema]
  B --> C[Smart Clothing Profile lưu lâu dài]
  M[Metadata thủ công đã xác nhận] --> C
  C --> D[Toàn bộ tủ → compact JSON + alias + defaults + context budget]
  D --> E[AI Stylist mặc định: 0 ảnh]
  E --> F[Validate alias/ID/anchor/completeness + core diversity]
  F --> G[Đối chiếu missingItems với toàn DB]
  G --> H[Collage ảnh thật + lưu/feedback]
  F -->|Chế độ nâng cao| I[Chọn outfit tốt, tối đa 6 ảnh duy nhất]
  I --> J[Kiểm tra ảnh toàn outfit]
  J --> H
  J -->|Lỗi: giữ bản phối text, ghi chưa kiểm tra ảnh| H
  D --> K[Recommendation cache theo fingerprint + yêu cầu + sở thích + model/mode]
```

Ba chế độ:

- **Phối nhanh — Offline:** dùng metadata và profile đã lưu; không gọi API. Đủ phần chính, đạt ngưỡng chất lượng, đa dạng core/visual. Nếu AI chưa cấu hình, đây vẫn là chế độ ban đầu để tủ hoạt động độc lập.
- **AI Stylist — Hồ sơ:** mặc định khi AI đã bật. Chỉ gửi JSON/text; không ảnh, Blob hoặc base64. Món chưa phân tích vẫn được dùng từ metadata hiện có. Không giả vờ đã xem ảnh.
- **AI Stylist nâng cao:** chạy hồ sơ trước, sau đó chọn các outfit có tổng số ảnh duy nhất nằm trong giới hạn (mặc định 6, cấu hình 1–6). Chỉ gửi ảnh của các món được chọn. Không gửi lại 24 ảnh. Nếu giới hạn quá nhỏ hoặc bước ảnh lỗi, giữ kết quả text và ghi rõ chưa kiểm tra hình ảnh. Nếu chỉ một phần outfit được kiểm tra, từng card có nhãn riêng.

Provider abstraction và BYOK/Worker giữ nguyên. Prompt nhấn mạnh silhouette, proportion, texture, layering, visual balance, tính thực tế, sở thích và phụ kiện. Có 3 mức sáng tạo: An toàn / **Thời trang** / Cá tính. Không buộc mỗi bộ có túi/phụ kiện; yêu cầu cân nhắc những món phù hợp đang sở hữu. Output được yêu cầu ngắn, phần phân tích dài nằm trong details. Moodboard sắp phần chính trước, phụ kiện ở các ô phụ, dùng Blob ảnh thật, không tạo ảnh trang phục giả.

## 3. Hồ sơ, invalidation và bảo toàn chỉnh sửa

`SmartClothingProfile` gồm domain metadata hiện có và các trường bổ sung có ích: palette, undertone, texture, silhouette, fit, độ dài/cổ/tay, layering role, visual weight, highlights, pairing/avoid, confidence, source, trạng thái manual/ready/stale, image SHA-256, crop hash, profile version, model và timestamp. `manualFields` theo dõi trường được người dùng sửa. Trường không quan sát được để “Chưa rõ”, confidence null hoặc mảng rỗng; không khẳng định chất liệu chính xác.

Profile nằm trong `clothes.profile`, không phụ thuộc phiên key. Giữ `clothes.ai` để tương thích dữ liệu Phase 5. `PROFILE_VERSION=1` là version hồ sơ mới, độc lập DB/backup version 3 và prompt phiên bản 2.

- Cache phân tích dùng image SHA-256 + crop chuẩn hóa + model phân tích + analysis prompt version + profile schema version.
- Crop mặc định và crop 100% chuẩn hóa về cùng một vùng.
- Ảnh/crop thay đổi làm profile AI cũ stale; không dùng lại visual inference của ảnh cũ. Các trường manual đã xác nhận vẫn giữ.
- Đổi model stylist không tự chạy phân tích lại. Profile hợp lệ được dùng tiếp, kể cả khi model phân tích khác model phối đồ.
- Batch chỉ bổ sung AI/profile, giữ nguyên tên/style/category và các field đã xác nhận. Editor vẫn cho sửa thủ công. Replay kết quả cache không ghi đè fit/cut đã sửa.
- Chuẩn bị hồ sơ hiện vẫn đọc/hash Blob để phát hiện ảnh thay đổi; không decode/resize khi phối mặc định. Tủ ảnh rất lớn có thể còn tốn I/O cục bộ, thể hiện ở thời gian chuẩn bị hồ sơ.

## 4. Toàn kho, context budget và missing items

Với 100 món mẫu, gửi đủ **100 hồ sơ**. Không còn cap 24 ở luồng stylist. ID được đổi thành alias w1… theo ánh xạ cục bộ; phản hồi được map lại rồi validate ID thật. ID không thuộc kho/context bị từ chối. Các UUID lịch sử không còn sở hữu được bỏ khỏi context itemIds.

Compact representation cắt nội dung dài, bỏ notes cá nhân, Blob, mô tả dư thừa và các giá trị chưa rõ. Các giá trị phổ biến như style/mùa/occasion/pattern/formality/source dùng `defaults` chung, tránh gửi lặp 100 lần. Không lưu alias thành ID quần áo mới.

Cả [3.5 Flash-Lite](https://ai.google.dev/gemini-api/docs/models/gemini-3.5-flash-lite) và [3.8 Flash](https://ai.google.dev/gemini-api/docs/models/gemini-3.8-flash) được xác minh có context đầu vào 1.048.576 token tại ngày kiểm tra. App dùng ngân sách text riêng nhỏ hơn: mặc định tối đa 24.000 token ước lượng và 48.000 byte prompt, giữ thêm khoảng trống cho output. Ước lượng local là `ceil(UTF-8 bytes / 2)`, không phải tokenizer Google hoặc số token tính phí.

Nếu tủ vượt ngân sách, hệ thống nhóm theo category, xếp hạng theo yêu cầu/style/occasion/mùa và anchor rồi lấy vòng qua các nhóm. Giữ anchor/món bắt buộc của swap; không bỏ cả túi/phụ kiện chỉ vì điểm metadata thấp. Đã test 2.000 profile với budget nhỏ và đủ 8 danh mục. Coverage included/owned được gửi cho model và hiển thị; nếu không xét hết, không cho khẳng định món chưa tồn tại. Missing items vẫn kiểm tra toàn bộ DB, kể cả món không có trong context.

Matching thiếu món là heuristic tiếng Việt/Anh, không phải semantic search hoàn hảo. Nó không tự thêm đồ; người dùng vẫn cần kiểm tra tính tương đương.

## 5. Cache recommendation và diversity

Bảng cache riêng với analysis cache. Key gồm fingerprint kho/profile/ảnh/crop và thay đổi item, anchor, request/weather, style/occasion/season, creativity, context budget, preferences/feedback/saved/history, model, stylist prompt version, mode và giới hạn ảnh; swap có thêm các ID phải giữ.

Cache không chứa ảnh/base64 hoặc credentials. Hit được gắn nhãn, vẫn kiểm tra dữ liệu và ownership hiện tại. Nút **Yêu cầu AI phối lại** và swap bỏ qua cache. Response lỗi hoặc bị hủy không được lưu. Advanced bị lỗi bước ảnh giữ text nhưng không cache lượt advanced lỗi.

Diversity dùng core outfit và visual profile (category/subcategory, nhóm màu, pattern, fit/silhouette), không chỉ Jaccard. Áo anchor ưu tiên đổi quần/váy; quần/váy anchor ưu tiên đổi áo. Cùng core chỉ đổi giày bị loại. Đầm anchor xét mức thay đổi layering/túi/phụ kiện; không tạo các biến thể hời hợt để đủ 5. Áp dụng cùng bộ so sánh cho AI và offline.

## 6. Phân tích tủ đồ và tiếp tục sau quota

Vào **Cài đặt → AI phân tích tủ đồ**:

1. Bật AI cho phiên này ở phần cấu hình, chọn model phân tích. Không nhập key/token vào profile hoặc chat.
2. Kiểm tra vùng cắt từng ảnh trong editor; chỉ dùng ảnh món đồ. App chưa xóa nền và chưa tự phát hiện người. Đồng ý gửi lần lượt ảnh trong lượt đã chọn.
3. Chọn một/nhiều món trong danh sách rồi nhấn **Phân tích món đã chọn**, hoặc chọn **Phân tích toàn bộ món chưa có hồ sơ hợp lệ**. Danh sách checkbox hiển thị tối đa 500 món; nút toàn bộ xét tất cả.
4. Mỗi request một ảnh, tuần tự, không gửi 100 ảnh đồng thời. UI có tổng, profile hợp lệ/chưa AI/stale, checkpoint và danh sách lỗi; hiển thị món đang xử lý. Không tạo phần trăm tiến độ giả.
5. Có thể tạm dừng hoặc hủy lượt. Mỗi món thành công ghi AI/profile và checkpoint trong transaction trước khi chuyển món tiếp theo.
6. Reload/đóng PWA dừng tác vụ, **không chạy nền**. Mở lại và bật AI phiên mới, đồng ý rồi nhấn **Tiếp tục từ checkpoint**. Không gọi lại các món đã hoàn tất; món đang gọi lúc đóng chưa checkpoint có thể cần request mới khi chủ động tiếp tục.
7. HTTP 429 dừng ngay, giữ task pending và Retry-After (giây hoặc HTTP-date). Nút tiếp tục bị khóa đến mốc tối thiểu đó. Nếu hết quota ngày, chờ quota thực tế được cấp lại trong AI Studio, không coi Retry-After là lời bảo đảm đã có quota. Không có vòng retry tự động. Quota [theo project/model](https://ai.google.dev/gemini-api/docs/rate-limits), không suy ra chỉ từ key.
8. Timeout/network/auth/model/server dừng an toàn; món lỗi có nút **Thử lại món lỗi**. Món đã có profile hợp lệ bỏ qua API, không ép phân tích lại vì chọn model khác. Muốn phân tích lại có chủ đích một ảnh đang hợp lệ, dùng editor và chọn “Phân tích lại, bỏ qua cache”.

Phát hiện và sửa race khi bấm batch trước lúc danh sách profile đọc xong: disable trong lúc tải và đọc lại snapshot trước tạo job. E2E chứng minh checkpoint 1/3 → reload → 3/3, giữ nguyên tên thủ công; đổi ảnh rồi gặp 429 vẫn giữ tiến độ và không tự gọi lại.

## 7. Timeout, diagnostics và proxy

Đo bằng performance clock: đọc IndexedDB, chuẩn bị/hash profile + context, resize (advanced), serialize, chờ API, parse, validate và tổng. UI hiển thị giai đoạn thật và thời gian đã chờ; bảng chi tiết chỉ có số đo/count/bytes, không log request, key, JWT, ảnh hoặc metadata cá nhân.

Phân biệt timeout, network/offline, HTTP 400, auth 401/403, quota 429, server 5xx, model 404, JSON/response invalid và user cancellation. Không tự retry timeout hoặc tự đổi sang model trả phí. Fallback offline là thao tác có nhãn rõ của người dùng.

Mặc định thử nghiệm **60s text / 90s ảnh**, chỉnh riêng trong Cài đặt; đây không phải kết luận latency tối ưu từ API thật. BYOK cho chỉnh 10–180s. Proxy có trần 60/90s riêng, UI cảnh báo trần này. Worker giữ xác thực JWT, origin allowlist, limit/payload/upstream allowlist và toPlainData ở client. Protocol mới: analysis đúng 1 ảnh, stylist 0 ảnh, verification 1–6 ảnh. Worker chuyển tiếp Retry-After và expose header cho browser, giữ HTTP 400/504 để client phân loại đúng.

Nếu đang dùng Worker đã deploy từ Phase 5, phải cập nhật source Worker đồng bộ trước khi dùng frontend mới qua proxy; Worker cũ đòi ảnh cho stylist sẽ trả 400. Hướng dẫn Access/domain/secret/deploy có trong [báo cáo Phase 5](PHASE-5-AI-STYLIST.md); lần này chỉ dry-run, không deploy. BYOK localhost không cần backend. Không tự bật billing hoặc tạo tài nguyên trả phí.

## 8. Migration và backup

Giữ nguyên khai báo version 1 và 2. Version 3 chỉ thêm `analysisJobs` (checkpoint) và `recommendationCache`; toàn bộ ảnh Blob, clothes/outfits/history/settings/analysis cache/feedback cũ được giữ. Không xóa DB, không dùng JSON roundtrip thay cho structured clone.

Backup mới version 3 chứa Smart Profile và metadata AI/feedback. Import được schema **1, 2, 3**. Recommendation cache và job đang dở không xuất; các profile đã hoàn thành vẫn nằm trong backup. Replace clear bảng trong cùng transaction, lỗi rollback cả profile/Blob/checkpoint/cache; Merge giữ record local khi trùng ID. `toPlainData` tiếp tục xử lý Proxy lồng nhau trước đường ghi, gồm queue/cache/profile. Key/JWT/secret không được lưu vào các bảng này hoặc ZIP.

## 9. Kết quả đo trước/sau trên cùng backup 100 món

Baseline lấy từ source Phase 5 trước sửa, chạy bằng Chromium trên cùng ảnh ZIP, Gemini được intercept. Số liệu mới lấy từ test request thật của provider nhưng response giả lập. Payload bao gồm JSON schema/system prompt của Gemini REST; không so nhầm chỉ riêng prompt text.

| Chỉ số                                           |     Phase 5 |                   Phase 5.1 mặc định |
| ------------------------------------------------ | ----------: | -----------------------------------: |
| Món có thể được model chọn                       |      24/100 |                              100/100 |
| Ảnh mỗi request stylist                          |          24 |                                    0 |
| Payload byte                                     |     137.574 |                               19.208 |
| Giảm payload                                     |           — |                               86,04% |
| Byte prompt text                                 |       8.985 |                               14.598 |
| Token text ước lượng local                       |       4.493 |                                7.299 |
| Token ảnh / tổng token Google                    |     Chưa đo |                              Chưa đo |
| Thời gian click → request tới mock               |       255ms |                                247ms |
| Cặp gần trùng core trong 5 outfit, tự do         |          10 |                                    0 |
| Cặp gần trùng core trong 5 outfit, anchor áo đầu |          10 |                                    0 |
| Điểm offline trong bộ mẫu này                    |     đều 100 |                              đều 100 |
| Tote đen 081 trong context mặc định              | Có trong 24 |                         Có trong 100 |
| Cache recommendation                             |     Chưa có | Hit không gọi API; regenerate bypass |
| Ảnh gửi lại khi cùng yêu cầu/cache hit           | 24/lượt mới |             0; không gọi API khi hit |

Text token tăng vì model được xem hơn 4 lần số món. Không lấy byte base64 làm token ảnh, không tuyên bố tổng token tính phí đã giảm khi chưa đo usage thật. Chênh 8ms local nằm trong nhiễu và overhead Playwright; **không kết luận API nhanh hơn**. Không đo latency Gemini thật trong lần làm việc này.

Backup mẫu chỉ có style Tối giản, mùa Quanh năm và hoàn cảnh Hằng ngày cho 100 món. Điểm đồng hạng vẫn có thể xảy ra; không bịa điểm khác nhau. Cặp gần trùng tính theo quy tắc core/visual mới, không phải đánh giá thẩm mỹ từ stylist thật. Prompt mới cân nhắc túi/phụ kiện và chống khẳng định thiếu đồ sai, nhưng mức sử dụng phụ kiện/chất lượng ngoài đời còn cần kiểm thử live bằng ảnh thật. Mock không chứng minh model sẽ chọn đẹp hơn.

## 10. Kiểm thử

- Typecheck Vue + Worker và production build: PASS bằng Docker.
- Unit: **102/102 PASS**, 11 file. Giữ 86 ca trước đó, cập nhật assertion 24 ảnh → text toàn kho và v2 → v3 khi hành vi đổi có chủ đích; thêm 16 ca queue/profile/context/cache/diversity/proxy.
- Full E2E Chromium: **22/22 PASS**, 45,3s, không skip; gồm ZIP Downloads read-only, restore 1/100 món, Merge/Replace, rollback/retry/reload, Blob/Proxy, AI text/cache/swap/feedback, advanced fallback, pause/reload/resume, 429 và mobile 320/390px.
- Worker Wrangler 4.173.1 dry-run: PASS, bundle gzip 133,13 KiB, không auth/deploy.
- GitHub Pages subpath `/my-wardrobe/`: build PASS, Chromium deployment regression **1/1 PASS** (manifest, icon, hash reload và offline assets).
- Format check và `git diff --check`: PASS.

Đã xem screenshot moodboard mobile bằng ảnh fixture. Phần 100 món có regression báo missing tote nhưng UI tìm đúng món đang sở hữu. Unit test 2.000 profile xác nhận context budget và category coverage. Các API được mock; không gọi Gemini thật trong CI hoặc dùng key của người dùng.

Lệnh chạy lại:

```bash
docker compose run --rm web npm run typecheck
docker compose run --rm web npm test
docker compose run --rm web npm run build
docker compose run --rm web npm run format:check

docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -e WARDROBE_BACKUP_PATH=/backups/my-wardrobe-demo-100-backup.zip \
  -v "$PWD:/app" \
  -v /home/trinhdt/Downloads/my-wardrobe-demo-100-backup.zip:/backups/my-wardrobe-demo-100-backup.zip:ro \
  my-wardrobe-e2e npm run test:e2e
```

Không mount file ngoài thì 3 bài cần ZIP ngoài skip có lý do; các regression tổng hợp vẫn chạy. Không copy ZIP/ảnh vào repository. Harness baseline tạm đã xóa; JSON số đo local ở test-results (gitignore).

## 11. File thay đổi trong Phase 5.1

- Mới: `src/services/ai/profiles.ts`, `context.ts`, `analysisQueue.ts`, `errors.ts`, `missingItems.ts`, `src/services/outfitDiversity.ts`, `src/components/WardrobeAnalysisPanel.vue`, `tests/ai/optimization.test.ts`, báo cáo này.
- Cập nhật AI: `types.ts`, `clothingAnalysis.ts`, `outfitStylist.ts`, `prompts.ts`, `validation.ts`, `backupData.ts`, `gemini.ts`, `session.ts` trong `src/services/ai/`.
- Proxy: `infra/worker/index.ts` cập nhật protocol text/verification, timeout và chuyển tiếp Retry-After.
- Domain/data/offline: `src/types.ts`, `src/services/database.ts`, `backup.ts`, `recommendation.ts`, `src/stores/wardrobe.ts`. `cloneable.ts` và các regression DataCloneError giữ nguyên.
- UI: `SettingsView.vue`, `StyleView.vue`, `ClothingEditor.vue`, `AiAnalysisPanel.vue`, `AiSettings.vue`, `OutfitCard.vue`, `src/style.css`.
- Regression: `tests/ai/data.test.ts`, `proxy.test.ts`, `tests/e2e/ai.spec.ts`; giữ các file test còn lại.
- README và ghi chú báo cáo Phase 5 cập nhật đường dẫn tài liệu mới. Không thêm dependency trong Phase 5.1; dùng lại Zod, jose, Dexie và các thư viện hiện có. Compose/workflow/Node/port không đổi. Working tree trước đó đã có thay đổi Phase 5 chưa commit; không reset hoặc xóa chúng.

## 12. Kiểm thử Gemini thật trên localhost do người dùng chủ động thực hiện

1. `docker compose up -d`, mở `http://localhost:5173/`. Reload để nhận schema/PWA mới; nếu đang mở nhiều tab phiên bản cũ, đóng hoặc cập nhật các tab đó. Không xóa database để nâng schema.
2. Trong Cài đặt, dùng BYOK hoặc proxy đã cập nhật; tự nhập key/token trong ứng dụng, không gửi qua chat. Kiểm tra project Free Tier trong AI Studio. Key/token chỉ trong bộ nhớ phiên; reload phải nhập lại.
3. Thử AI Stylist — Hồ sơ trước với tủ chưa phân tích: chọn anchor, creativity, yêu cầu. Kiểm tra DevTools Network rằng request không có inlineData/base64, coverage đủ 100 nếu budget cho phép. Không chia sẻ request thô hoặc header có key/token.
4. Ghi các số timing/bytes/token estimate trong details; đây là số đo an toàn để so sánh. Phân biệt read/profile/serialize với chờ API. Nếu timeout, ghi model, chế độ, giai đoạn, số hồ sơ/ảnh và thời gian; không mặc định kết luận do ảnh hoặc chỉ tăng timeout.
5. Phân tích thử 1–3 món ảnh thật đã cắt, kiểm tra profile rồi mới chọn toàn bộ. Khi 429, dùng checkpoint chờ quota rồi tiếp tục; không bấm retry liên tục. Thử reload để xác nhận profile còn và tác vụ đã dừng.
6. Thử nâng cao trên cùng yêu cầu sau text; kiểm tra tổng ảnh duy nhất <=6. Nếu bước ảnh lỗi, card phải ghi chưa kiểm tra ảnh và vẫn giữ bộ từ hồ sơ.
7. Thử yêu cầu tìm túi tote 081, like/dislike và đổi món, cache hit rồi regenerate. Đánh giá xem phụ kiện có hợp lý trên ảnh thật; điểm AI chỉ là tham khảo.

Chưa xác minh live: latency/token tính phí/quota project cụ thể, chất lượng model trên quần áo thật, Worker/Access triển khai thật, iOS/Android/Safari và camera phần cứng. Chưa có AI xóa nền. Người dùng đã báo Gemini 3.5 trả outfit ở Phase 5; đó là thông tin người dùng cung cấp, không được ghi thành live PASS cho bản Phase 5.1 này.
