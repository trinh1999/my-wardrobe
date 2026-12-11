# My Wardrobe — Phase 5.2: Unified AI Stylist

> Báo cáo lịch sử Phase 5.2. Refinement hiện có năm mục tiêu, dialog và styling actions theo [Phase 5.3](SMART-OUTFIT-REFINEMENT.md). Số đo/test count dưới đây thuộc Phase 5.2.

Kiểm tra ngày 11/12/2026. Triển khai trực tiếp trên working tree Phase 5/5.1 chưa commit, không reset các thay đổi trước đó. Không commit, push, deploy, dùng API key thật, đổi model mặc định, tạo backend hoặc bật billing. Mọi npm/build/test chạy trong Docker; không cài Node/npm lên Ubuntu. Gemini trong automated test hoàn toàn là mock.

## Luồng trước và sau

Phase 5.1 có ba tab. Chế độ nâng cao tự chạy lại bước phối hồ sơ, chọn một nhóm outfit vừa giới hạn ảnh rồi kiểm tra nhóm đó. Người dùng không thể yêu cầu hoàn thiện riêng một bản phối đang thấy.

Phase 5.2 chỉ còn **AI Stylist** và **Phối nhanh — Offline**. `styleOutfits()` luôn là một request text, không có nhánh nâng cao tự động. Prompt/cache recommendation chuyển sang `wardrobe-stylist-v3` để tách hành vi mới khỏi cache cũ; database và backup vẫn version 3.

```mermaid
flowchart TD
  A[Yêu cầu / anchor / style / occasion / mùa / weather / creativity] --> B[Snapshot context + toàn kho compact theo budget]
  B --> C[1 request text, 0 ảnh]
  C --> D[1–5 outfit khác biệt]
  D --> E[Chọn Phân tích nâng cao trên một outfit]
  E --> F[Preview ảnh đúng vùng crop, xác nhận riêng]
  F --> G[refineOutfit: snapshot + outfit gốc + hồ sơ + feedback + ứng viên thay thế]
  G --> H{Cache nâng cao hợp lệ?}
  H -->|Có| I[0 request Gemini]
  H -->|Không| J[1 request refinement, 1–6 ảnh của outfit đã chọn]
  J --> K[Validate ID / anchor / thay đổi / ảnh thực sự gửi]
  I --> L[Bản gốc và Nâng cao có ID riêng]
  K --> L
  J -->|Lỗi / hủy| M[Giữ bản gốc, báo lỗi tại outfit]
```

Snapshot lưu trong `outfit.ai.requestContext`, gồm request, anchor, style, occasion, season, weather và creativity. Sửa form chỉ áp dụng cho lượt phối tiếp theo; không xóa các outfit hiện tại hoặc đổi context nâng cao của chúng. Đổi món bằng AI cũng sử dụng context của bản phối được chọn.

Chức năng phân tích hồ sơ một/hàng loạt, checkpoint, pause/resume, quota và link trong tab AI giữ nguyên. Tủ chưa phân tích AI vẫn phối được bằng metadata thủ công. Offline không gọi Gemini.

## API và số request

| Thao tác                                  | Phase 5.1                                                            | Phase 5.2                                                     |
| ----------------------------------------- | -------------------------------------------------------------------- | ------------------------------------------------------------- |
| Phối hồ sơ                                | 1 request text, 0 ảnh                                                | 1 request text, 0 ảnh                                         |
| Chuyển sang nâng cao sau khi đã có outfit | Chạy lại recommendation text rồi verification nhóm: tối đa 2 request | Chọn đúng outfit: 1 request refinement; không gọi lại stylist |
| Món có ảnh trong nâng cao                 | Nhóm outfit do pipeline chọn                                         | Chỉ món thuộc outfit người dùng chọn, tối đa 6 ID duy nhất    |
| Ứng viên thay thế                         | Giới hạn trong nhóm kiểm tra                                         | Hồ sơ rút gọn, không gửi thêm ảnh                             |
| Cache nâng cao                            | Chung kết quả pipeline advanced                                      | Namespace `refine:` riêng, 0 request khi hit                  |
| Phân tích lại                             | Chạy lại pipeline                                                    | Bỏ qua cache refinement, 1 request ảnh                        |

Tính từ đầu, một lượt phối mới rồi nâng cao một outfit dùng **1 text + 1 ảnh = 2 request** khi không có cache. Nâng cao thêm một outfit khác cần một request ảnh riêng và xác nhận riêng. Không tự gọi thêm request để xem ảnh món thay thế. Preview/resize là xử lý cục bộ, không phải API request.

Request refinement dùng cùng Gemini provider/BYOK/Worker hiện có, `task: refinement`, cùng model đang chọn trong phiên. Text gồm outfit ID, originalItemIds, snapshot yêu cầu, title/description/reasons/styling tips/score gốc, feedback/sở thích/lịch sử có giới hạn, hồ sơ outfit, hồ sơ ứng viên và danh sách image IDs. ID thật được dùng cho request nhỏ này; tất cả response ID phải thuộc danh sách ứng viên thực sự gửi.

Ứng viên dùng context builder hiện có (budget 8.000 token ước lượng để lấy pool), lấy tối đa 3 món mỗi danh mục, tối đa 24 món thay thế, giữ mix túi/phụ kiện. Prompt cuối giới hạn 48.000 byte, bớt ứng viên từ cuối khi cần. Không có Blob/base64 trong phần hồ sơ. Chỉ 1–6 thumbnail JPEG 320px, crop và quality 0,72 ở phần ảnh; provider giữ trần payload 2,5 MB. Không gửi ảnh toàn kho.

Các con số request được kiểm tra bằng mock interception trong Chromium. Bài 100 món Phase 5.2 ghi nhận 100/100 hồ sơ, 0 ảnh, payload 19.208 byte (prompt 14.598 byte, 7.299 token text ước lượng cục bộ); không so byte base64 với token ảnh. Không đo hoặc suy diễn latency, quota hay token tính phí Gemini thật cho Phase 5.2. Kết quả 100 món vẫn được kiểm tra qua backup Downloads mount read-only. Số đo payload Phase 5.1 trong [báo cáo tối ưu](AI-STYLIST-OPTIMIZATION.md) là baseline lịch sử, không được trình bày thành phép đo nâng cao mới.

## Bảo toàn bản gốc và trạng thái từng outfit

`refineOutfit()` nhận snapshot plain của outfit, không gọi `styleOutfits()`, không thay đổi input và không tự lưu vào danh sách outfit đã lưu. Bản nâng cao có ID riêng theo fingerprint + nội dung response; kết quả phân tích lại khác nội dung có ID khác. Vì vậy lưu bản nâng cao không ghi đè bản gốc hoặc phiên bản nâng cao đã lưu trước đó.

Mỗi `RefinableOutfit` quản lý AbortController, loading, progress, error, preview và hai phiên bản riêng. Double-click bị chặn đồng bộ trước request. Loading chỉ hiện tại outfit đang chạy; các outfit khác vẫn dùng được. Khi thành công, segmented control **Bản gốc / Nâng cao** đổi moodboard, nội dung và đích của nút Lưu outfit. So sánh hiển thị món giữ/bỏ/thêm/thay, lý do, visual assessment, cách mặc mới, ảnh đã kiểm tra và các món chỉ có hồ sơ.

Ảnh preview dùng lại `AiThumbnail`, cùng crop/resize với ảnh gửi. Nếu >6 món, anchor được ưu tiên, sau đó phần chính, áo khoác, giày, túi và phụ kiện. Món ngoài giới hạn chỉ dùng hồ sơ. Không đánh dấu món mới chỉ có metadata là đã kiểm tra ảnh. Moodboard vẫn dùng ảnh thật trong IndexedDB.

Timeout/network/quota/invalid response/cancel giữ bản gốc và các outfit khác; lỗi tiếng Việt nằm tại outfit. Không fallback offline tự động, không retry và không chạy lại recommendation. Outfit/warehouse thay đổi hoặc component bị tháo sẽ abort và tăng generation token để response cũ không ghi vào state mới. Service đọc lại/hash kho và feedback sau API để từ chối kết quả stale trước khi cache. Một request đang chạy ở tab khác chưa được tự đồng bộ hủy qua BroadcastChannel; kiểm tra DB cuối lượt vẫn bảo vệ kết quả.

Outfit AI đã lưu có snapshot cũng dùng được thao tác nâng cao trong Yêu thích. Sau reload không tự gọi AI hoặc tự mở lại phân tích: cần bật lại phiên AI và chủ động xác nhận. Outfit từ các phase cũ không có snapshot vẫn xem/lưu được; không bịa context gốc để nâng cao, cần tạo bản phối mới có snapshot.

## Structured output và validation

Schema riêng gồm `originalItemIds`, `refinedItemIds`, `keptItemIds`, `addedItemIds`, `removedItemIds`, `replacements`, `changeReasons`, `visualAssessment`, `stylingTips`, `accessorySuggestions`, `warnings`, `verifiedImageIds`, `score`.

- Các tập ID phải unique, thuộc ứng viên đang sở hữu; partition phải khớp bản gốc và bản nâng cao.
- Giữ anchor; tận dụng validator outfit hiện có cho áo + quần/váy hoặc đầm, tránh xung đột danh mục.
- Giữ ít nhất một món core; không thay hơn một món core, không bỏ hơn một nửa món gốc (làm tròn xuống, ít nhất 1), thêm tối đa 3 món. Đây là giới hạn bảo thủ chống đổi thành một outfit khác.
- Replacements phải tham chiếu món đã bỏ/thêm cùng category, có lý do, không lặp cặp. Thay đổi phải có changeReasons.
- accessorySuggestions dùng ID túi/phụ kiện đang sở hữu, không phải chuỗi tên món cần mua.
- verifiedImageIds chỉ có thể thuộc danh sách ảnh thực sự gửi. Nhãn trên card có danh sách ảnh và cảnh báo món chỉ có hồ sơ.
- Score 0–100 là đánh giá tham khảo, có thể thấp hơn bản gốc hoặc dưới 70; không áp dụng ngưỡng recommendation ban đầu để ép AI tăng điểm.

Không thể tự động chứng minh một lý do thẩm mỹ là đúng hoặc tinh thần outfit được giữ hoàn hảo. Prompt và giới hạn cấu trúc giảm thay đổi ngoài phạm vi; người dùng vẫn đánh giá ảnh thật trước khi lưu.

## Cache, IndexedDB và backup

Không cần migration. Dexie/schema và backup giữ **version 3**; không thêm store hoặc dependency. Cache refinement tận dụng store `recommendationCache` với namespace `refine:` và field typed riêng `refinement`, tách khỏi response/cache phối đồ ban đầu.

Key xét item IDs, title/description/reasons/tips/score gốc, toàn bộ profile fingerprint (image SHA-256, crop hash, profile version, metadata), updatedAt/favorite/wearCount, snapshot yêu cầu, model, refinement prompt version, danh sách ảnh và personalization/feedback. UUID hiển thị và timestamp tạo kết quả không gây miss khi nội dung outfit tương đương. Fingerprint toàn kho là lựa chọn bảo thủ: sửa món không liên quan cũng có thể làm miss.

Cache hit vẫn validate ID và đọc lại kho. Bỏ qua cache bằng **Phân tích lại**; không cache lỗi/hủy/response invalid/stale. Không lưu ảnh lặp, base64 hoặc credentials vào cache. Cache put nằm trong transaction, có kiểm tra abort trước/sau put. `toPlainData` dùng cho snapshot/ghi DB, giữ Proxy lồng nhau và Blob đúng kiểu.

Các field AI mới là optional để đọc dữ liệu cũ. ZIP mới bảo toàn requestContext, refinement và originalOutfitId của phiên bản đã lưu. Import vẫn hỗ trợ schema 1/2/3; kiểm tra ID outfit và partition refinement; Merge/Replace/rollback giữ nguyên. Profile/feedback/Blob và fix DataCloneError được giữ. Cache có thể tái tạo nên không xuất ZIP. Không lưu API Key/JWT/secret.

Worker source thêm task refinement và schema output riêng, chỉ nhận 1–6 ảnh unique; giữ auth, origin/model allowlist, quota, Retry-After, timeout và payload limits. Worker đang deploy từ phiên bản cũ cần được cập nhật đồng bộ để nhận task mới. Lần này không deploy; BYOK localhost không cần backend mới.

## File thay đổi trong Phase 5.2

| File                                                           | Thay đổi                                                                 |
| -------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `src/services/ai/refineOutfit.ts` (mới)                        | Refinement độc lập, lựa ảnh, context, cache, stale checks, phiên bản mới |
| `src/components/RefinableOutfit.vue` (mới)                     | Preview/consent/loading/cancel/error/compare từng outfit                 |
| `src/services/ai/types.ts`                                     | Request context, response/schema cache refinement; stylist prompt v3     |
| `src/services/ai/validation.ts`                                | Structured refinement và kiểm tra ID/anchor/partition/ảnh                |
| `src/services/ai/outfitStylist.ts`                             | Snapshot context, bỏ pipeline advanced tự động; text-only                |
| `src/services/ai/gemini.ts`, `infra/worker/index.ts`           | Task refinement, JSON schema, giới hạn ảnh unique                        |
| `src/services/ai/backupData.ts`, `src/services/backup.ts`      | Bảo toàn/validate metadata mới, không đổi schema                         |
| `src/views/StyleView.vue`                                      | Hai tab, giữ kết quả khi sửa form, wrapper mỗi outfit                    |
| `src/views/FavoritesView.vue`, `src/components/OutfitCard.vue` | Nâng cao outfit đã lưu; thông tin phạm vi ảnh; lưu đúng phiên bản        |
| `src/style.css`                                                | Preview và so sánh mobile                                                |
| `tests/ai/refinement.test.ts` (mới)                            | 19 regression snapshot/refine/cache/ID/stale/backup/Blob/Proxy           |
| `tests/ai/optimization.test.ts`, `tests/ai/proxy.test.ts`      | Cập nhật hành vi advanced chủ động, protocol Worker                      |
| `tests/e2e/ai.spec.ts`                                         | Cập nhật hai tab, thêm 2 E2E tổng hợp qua UI                             |
| README và các báo cáo                                          | Hướng dẫn hiện tại và đánh dấu báo cáo lịch sử                           |

Không đổi Compose, Dockerfile, workflow, port, package/dependencies, API key storage hoặc model mặc định trong Phase 5.2. Working tree còn chứa các thay đổi Phase 5/5.1 chưa commit trước lượt này.

## Kết quả kiểm thử thực tế

- Typecheck Vue + Worker, production build: PASS bằng Docker.
- Unit: **121/121 PASS**, 12 file; giữ 102 regression, cập nhật 2 assertion/service case của advanced tự động thành nâng cao chủ động; thêm 19 ca.
- Chromium full suite: **24/24 PASS**, khoảng 1 phút, không skip; gồm ZIP 100 món ngoài Downloads mount read-only.
- GitHub Pages `/my-wardrobe/`: build và deployment regression **1/1 PASS**.
- Worker Wrangler 4.173.1 dry-run: PASS, 817,75 KiB / gzip 133,42 KiB; không deploy.
- Format check và Docker Git diff check: PASS.

E2E nâng cao dùng key giả; context-level route chặn kết nối ngoài localhost, chỉ page mock cho phép Gemini giả lập. Bao gồm hai tab, 100 món/0 ảnh mặc định, một outfit được nâng cao, snapshot sau sửa form, consent preview, double-click, outfit khác không đổi, cache/bypass, compare/lưu từng phiên bản, backup/restore/reload, timeout thật của client (10s), cancel, network, 429 và response muộn sau regenerate. Unit kiểm tra thêm giữ nguyên tất cả itemIds, score giảm, ID giả, giữ anchor, giới hạn 6 ảnh, ảnh thay thế chưa xem, hash/crop/model/feedback invalidation, Proxy/Blob và stale DB. Các regression PWA, subpath, Merge/Replace, transaction rollback và Restore ZIP vẫn giữ.

Lệnh chạy lại:

```bash
docker compose run --rm web npm run build
docker compose run --rm web npm test
docker compose run --rm web npm run format:check

docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -e WARDROBE_BACKUP_PATH=/backups/my-wardrobe-demo-100-backup.zip \
  -v "$PWD:/app" \
  -v /home/trinhdt/Downloads/my-wardrobe-demo-100-backup.zip:/backups/my-wardrobe-demo-100-backup.zip:ro \
  my-wardrobe-e2e npm run test:e2e

docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -v "$PWD:/git" -w /git alpine/git diff --check
```

`my-wardrobe-e2e` dùng Dockerfile.e2e hiện có. Không mount ZIP ngoài thì các test cần file ngoài sẽ skip có lý do; không copy dữ liệu Downloads vào repository.

## Kiểm thử Gemini thật trên localhost

1. Chạy `docker compose up -d`, mở `http://localhost:5173/`, cập nhật PWA/reload để nhận bundle mới; không xóa database.
2. Trong Cài đặt bật BYOK hoặc Worker đã cập nhật source. Tự nhập key/token vào ứng dụng, không gửi qua chat. Giữ model hiện tại, không cần tạo key hoặc bật billing.
3. Vào AI Stylist, nhập yêu cầu/anchor/weather/creativity; tạo 1–5 outfit. DevTools phải thấy request stylist không có ảnh.
4. Sửa form sau khi có kết quả, chọn một outfit và nhấn Phân tích nâng cao. Kiểm tra preview đúng vùng crop và số ảnh <=6, rồi chủ động xác nhận. Request phải giữ context cũ, không gọi lại stylist hoặc gửi ảnh của outfit khác.
5. So sánh Bản gốc / Nâng cao: món giữ/thay/bổ sung, lời giải thích, cách mặc, score và danh sách ảnh đã xem. Món thay thế chỉ có hồ sơ phải có cảnh báo. Chọn phiên bản rồi lưu; có thể lưu cả hai.
6. Thử hủy hoặc timeout có chủ đích, kiểm tra bản gốc còn và các outfit khác không đổi. Không retry liên tục khi 429.
7. Cùng nội dung và kho không đổi: chủ động nâng cao lại bản gốc để kiểm tra cache; Phân tích lại phải bỏ qua cache. Chuyển tab/mở chi tiết/reload không được tự gọi AI.
8. Lưu, xuất ZIP, import lại vào browser test riêng, reload xác nhận cả phiên bản/context/metadata/ảnh còn. Tránh thử Replace trên dữ liệu duy nhất chưa backup.

Chưa kiểm thử Gemini thật hoặc Worker deploy thật trong lượt này; chưa xác nhận chất lượng thẩm mỹ, latency/billing tokens, quota project cụ thể, Safari/iOS/Android và camera phần cứng. Context ứng viên có giới hạn, matching missingItems vẫn là heuristic. Không có AI xóa nền. Bản gốc/nâng cao đang xem chỉ nằm trong bộ nhớ đến khi chủ động lưu; cache tồn tại nhưng không tự mở kết quả sau reload. Các giới hạn này không được mô tả thành live PASS.
