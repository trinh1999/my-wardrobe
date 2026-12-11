# My Wardrobe — Phase 5.3: Smart Outfit Refinement

Triển khai và kiểm tra ngày 11/12/2026. Giữ Node 24, Compose port 5173, Vue/TypeScript/Vite/Tailwind/Pinia/Dexie/IndexedDB/PWA/GitHub Pages, hai tab hiện tại, model mặc định, BYOK và Worker. Không cài Node/npm trên Ubuntu; mọi npm/build/test chạy trong Docker. Không dùng API key thật, tạo backend, bật billing, commit/push/deploy. Giữ nguyên working tree Phase 5–5.2 chưa commit trước lượt này.

## 1. Vấn đề và kiến trúc

Phase 5.2 đã có refinement riêng cho từng outfit, snapshot context và cache. Tuy nhiên request không nêu mục tiêu cải thiện; response chủ yếu là visual assessment và stylingTips dạng chuỗi. UI lặp nhận xét và các dòng “Bỏ/thay: Không có” dù không đổi món. Đây là giới hạn đã xác minh từ source, không phải lỗi AI giữ nguyên trang phục: một outfit phù hợp có thể chỉ cần cách mặc cụ thể.

Phase 5.3 thêm mục tiêu bổ sung vào snapshot gốc, không thay pipeline/provider và không ép đổi itemIds hoặc tăng score.

```mermaid
flowchart TD
  A[Outfit từ hồ sơ, context gốc bất biến] --> B[Dialog / bottom sheet]
  B --> C[Goal + yêu cầu bổ sung + giữ anchor + preview/crop + consent]
  C --> D[refineOutfit: normalize preferences, hash/cache v2]
  D -->|Cache hit| E[Không gọi API]
  D -->|Cache miss| F[1 request: context + hồ sơ + tối đa 6 ảnh]
  F --> G[Structured actions + optional alternatives + visual assessment]
  G --> H[Validation theo goal / ID / anchor / actions / phạm vi ảnh]
  H --> I[Moodboard thật + bước thực hiện + so sánh bản gốc]
  F -->|Lỗi hoặc hủy| J[Giữ bản gốc, báo lỗi tại outfit]
```

Mở dialog, đổi mục tiêu, sửa yêu cầu hoặc xem chi tiết không gọi Gemini. Xác nhận đóng dialog rồi chỉ outfit đang xử lý hiện loading/cancel; các outfit khác dùng được. Native `<dialog>` quản lý focus/modal/Escape. Mobile có bottom sheet cuộn, nút xác nhận ở cuối, preview cùng vùng crop và thumbnail 320px với request. Đã sửa radio chịu CSS width chung gây tràn ở 320px.

## 2. Năm mục tiêu

| Goal                                | Hành vi                                                                                           |
| ----------------------------------- | ------------------------------------------------------------------------------------------------- |
| `keep` — Giữ nguyên trang phục      | Giữ chính xác thành phần itemIds; tập trung thao tác mặc/layering đang có                         |
| `accessories` — Hoàn thiện phụ kiện | Chỉ thêm/bỏ/thay Túi xách hoặc Phụ kiện; giữ áo/quần/váy/đầm/giày/áo khoác                        |
| `fashion` — Thời trang và có gu hơn | Mặc định; cân bằng tỷ lệ, visual weight, điểm nhấn, phụ kiện và layering theo hoàn cảnh/thời tiết |
| `creative` — Phá cách, cá tính hơn  | Tương phản có chủ đích, giữ thực tế và tinh thần outfit                                           |
| `custom` — Theo yêu cầu riêng       | Bắt buộc có nội dung; cùng các ràng buộc cấu trúc hiện có                                         |

Yêu cầu bổ sung áp dụng cho mọi goal, normalize NFC + trim + gộp whitespace, tối đa 1.000 ký tự. Custom rỗng bị chặn cả UI và service trước API. Keep anchor mặc định bật; có thể tắt có chủ đích. Dialog phân tích lại giữ lựa chọn vừa dùng, có checkbox bypass cache mặc định bật; có thể bỏ chọn để dùng cache khi đổi lại goal/yêu cầu cũ.

Context gốc vẫn giữ request/anchor/style/occasion/season/weather/creativity. Goal/custom request/keep-anchor là dữ liệu bổ sung riêng, không ghi đè snapshot này. Yêu cầu mâu thuẫn phải được AI giải thích và xử lý thực tế, không suy diễn giới tính, chiều cao, cân nặng hoặc dáng người. Không hứa validator hiểu mọi câu tiếng Việt tự do.

## 3. Prompt và structured output

Prompt `outfit-refinement-v2` yêu cầu stylist cân nhắc color harmony/contrast, visual weight, silhouette/proportion/fit, texture/pattern/layering, formality/occasion/weather, accessory balance, practicality và sở thích. Phân biệt thấy trực tiếp qua ảnh, lấy từ hồ sơ và chưa rõ. Không khẳng định chất liệu/kích thước/độ vừa/độ dài từ ảnh minh họa. Yêu cầu hành động cụ thể, điều kiện áp dụng, không chỉ nhận xét “hài hòa/trẻ trung/thanh lịch”. Không hardcode sơ vin hoặc nội dung dành riêng cho outfit mẫu.

Response schema **2** giữ các field Phase 5.2 (IDs, partition, replacements, changeReasons, visualAssessment, verifiedImageIds, score) và thêm:

- `responseSchemaVersion`, `refinementGoal`, `summary`.
- `stylingActions`: type, itemIds, title, instruction, reason, condition, priority 1–3, alternativeGroup.
- `optionalAccessories`: ID đang sở hữu, chưa thêm vào outfit.
- `alternativeSuggestions`: ID thay thế, replacesItemId hoặc null, lý do; chưa áp dụng.
- `visualFocus`, `unavailableAccessories`, warnings.

Các action type: full/french/half tuck, untucked, sleeve/cuff roll, layering, belt placement, jacket open/closed, bag/jewelry/color accent/footwear styling. Schema giới hạn 8 actions; prompt ưu tiên tối đa 6 bước ngắn. Không buộc AI phải tạo thao tác vô ích nếu không có điều gì phù hợp để làm.

`stylingTips` và `accessorySuggestions` cũ vẫn tương thích, nhưng prompt mới yêu cầu [] và UI ưu tiên actions/optionalAccessories để tránh lặp. Actions cùng alternativeGroup hiển thị là các cách lựa chọn thay thế nhau, không phải mọi bước bắt buộc làm đồng thời.

## 4. Tủ đồ, ảnh và phụ kiện

Đọc/hash hồ sơ toàn bộ IndexedDB như trước, giữ manual metadata và không chạy lại analysis ảnh. Pool phụ kiện được tìm từ **toàn kho**, xếp theo style, occasion, mùa và color harmony; không chỉ từ các món trong outfit hoặc pool 8k cũ. Hồ sơ túi/phụ kiện được ưu tiên trong context, tiếp theo tối đa 3 ứng viên mỗi danh mục khác. Khi prompt quá 48.000 byte, bỏ bớt từ cuối pool và ghi accessory coverage. Nếu context không đủ phụ kiện, response không được khẳng định chưa tìm thấy món.

Chỉ thêm một món chính thức khi ID hợp lệ có trong refinedItemIds/addedItemIds. Moodboard dùng đúng Blob ảnh trong kho và gắn “Món mới”. Optional accessories có thumbnail và nhãn **chưa thêm**; alternative suggestions có nhãn **chưa áp dụng**, không tự chèn vào moodboard. Các mục chưa tìm thấy được ghi thận trọng; đối chiếu toàn kho bằng matching hiện có để tránh báo thiếu món đang sở hữu. Matching là heuristic, không phải semantic search hoàn hảo.

Giữ thumbnail JPEG 320px, crop, quality 0,72, tối đa **6 ảnh unique**, ưu tiên anchor và phần chính, payload trần 2,5 MB. Món thêm/thay chỉ có hồ sơ không được gắn nhãn đã kiểm tra ảnh. Không gửi ảnh toàn tủ hoặc gọi thêm API để tạo tips/kiểm tra ảnh món thay thế.

## 5. Validation

Giữ kiểm tra Phase 5.2: IDs tồn tại/unique/đúng ứng viên, partition đúng, đủ phần chính và không xung đột category, giới hạn thay đổi core/toàn outfit, replacement cùng danh mục và có lý do, ảnh xác minh phải thực sự đã gửi. Score 0–100 có thể thấp hơn bản gốc.

Bổ sung:

- Response goal phải đúng lựa chọn; keep giữ nguyên toàn bộ IDs; accessories chỉ đổi vai trò phụ kiện.
- Keep-anchor bật thì giữ anchor; tắt cho phép đổi trong giới hạn. Metadata anchorItemId được cập nhật/null nếu bỏ anchor, **snapshot anchor gốc vẫn bảo toàn**.
- Actions chỉ tham chiếu món chính thức trong refinedItemIds, không tham chiếu optional item/ID giả. Kiểm tra role: tuck cần Áo, cuff roll cần Quần, bag styling cần Túi xách, footwear cần Giày dép…
- Tuck/roll/layering cần điều kiện áp dụng. Sleeve roll bị chặn nếu hồ sơ xác nhận không tay/sát nách. Điều kiện về chất liệu/độ dài thực tế vẫn cần người dùng kiểm tra.
- Các cách tuck/untucked hoặc jacket open/closed cho cùng món phải có alternativeGroup chung khi cùng xuất hiện.
- Optional/alternative IDs phải thuộc tủ, chưa nằm trong bản chính; không lặp. Gợi ý thay thế có target phải cùng category. Không đánh dấu optional item là đã thêm.
- Nhận diện một số yêu cầu có thể kiểm chứng: “không muốn sơ vin” chặn tuck actions; “không muốn mang giày cao gót” chặn món được metadata nhận diện là cao gót. Các diễn đạt hoặc thuộc tính chưa biết không được coi là đã kiểm chứng tự động.
- Phụ kiện bị báo chưa tìm thấy được đối chiếu toàn kho. Response không phù hợp bị từ chối, báo lỗi tiếng Việt, giữ bản gốc và không retry.

Giữ giới hạn category hiện có, gồm tối đa một món Phụ kiện chính thức; nhiều phương án khác có thể hiển thị ở optional suggestions. Không mở rộng schema category hay giả vờ mọi yêu cầu thẩm mỹ đều kiểm chứng được.

## 6. Kết quả và bảo toàn state

Thứ tự chính: Bản gốc/Nâng cao → moodboard → tên/source → mục tiêu → summary → thay đổi → bước mặc → phụ kiện tùy chọn → details thu gọn. Nếu không đổi món, hiển thị Giữ nguyên trang phục, không thêm các dòng Bỏ/thay/Bổ sung: Không có. Phần chi tiết có assessment, visualFocus, warnings, các ảnh đã gửi và món chỉ đánh giá từ hồ sơ. Actions có icon, thứ tự ưu tiên, thumbnail liên quan, hướng dẫn, lý do và điều kiện.

Hai phiên bản vẫn có ID riêng, lưu đúng phiên bản đang xem. Không tự lưu hoặc ghi đè bản gốc. Loading/error/cancel chỉ tại outfit; giữ AbortController và generation token. Cancel/đổi outfit/wardrobe làm response muộn không ghi đè state; test mới còn hủy goal creative rồi chạy custom để xác nhận response creative cũ không đè mục tiêu mới hoặc vào cache. Không fallback offline hoặc chạy lại recommendation tự động.

## 7. Cache và database/backup

Không migration; Dexie/ZIP vẫn **schema 3**. Không thêm store hoặc dependency. Refinement cache tiếp tục namespace `refine:`; key thêm goal, custom request đã normalize, keepAnchor, prompt version và response schema version 2. Giữ fingerprint outfit, image SHA-256/crop/profile version, context gốc, model và feedback. Khác goal/yêu cầu/anchor preference không reuse cache. Cache cũ schema 1 hoặc thiếu trường schema 2 không được dùng làm kết quả mới. Recommendation cache ban đầu giữ nguyên.

`ai.refinementOptions` lưu lựa chọn cùng outfit. `refinement` bổ sung field optional khi đọc dữ liệu cũ; schema 2 phải đủ field mới. Outfit Phase 5.2 không có stylingActions vẫn hiển thị bằng giao diện cũ. Backup giữ options/actions/context/feedback/profile/Blob; kiểm tra action IDs thuộc outfit. Import schema 1/2/3, Merge/Replace/transaction rollback và toPlainData vẫn giữ. Không JSON roundtrip để clone Blob, không xóa database. Cache có thể tái tạo nên không xuất ZIP, không lưu key/JWT/secret.

Provider/BYOK/Worker endpoint/auth/model không đổi. Worker dùng chung JSON schema nên bundle nguồn mới phải được cập nhật đồng bộ nếu dùng proxy đã deploy; Worker cũ trả schema 1 sẽ bị frontend mới từ chối. Lượt này chỉ dry-run, không deploy. BYOK localhost dùng schema mới trực tiếp.

## 8. Đánh giá fixture đúng outfit 011/035/080/081

Dùng ZIP `/home/trinhdt/Downloads/my-wardrobe-demo-100-backup.zip`, mount chỉ đọc; không copy ZIP/ảnh vào repository. Tạo outfit mẫu gồm Áo thun đen 011, Quần jeans xanh denim 035, Sneaker trắng 080, Túi tote đen 081 qua request text mock. Sau đó chọn lần lượt 5 goal qua dialog thật; Gemini intercept trả fixture có điều kiện/hành động cụ thể.

| Goal        | Món chính thức | Thêm / bỏ | Actions trong fixture | Optional chưa thêm | Request nâng cao | Ảnh unique | Payload byte |
| ----------- | -------------: | --------: | --------------------: | -----------------: | ---------------: | ---------: | -----------: |
| keep        |              4 |     0 / 0 |                     2 |                  0 |                1 |          4 |       42.408 |
| accessories |              5 |     1 / 0 |                     2 |                  1 |                1 |          4 |       42.415 |
| fashion     |              5 |     1 / 0 |                     2 |                  1 |                1 |          4 |       42.411 |
| creative    |              4 |     1 / 1 |                     2 |                  1 |                1 |          4 |       42.412 |
| custom      |              4 |     0 / 0 |                     2 |                  1 |                1 |          4 |       42.463 |

Cả năm response giữ context gốc, hợp lệ ID/anchor và giữ bản gốc 4 món. Accessories/fashion dùng ID phụ kiện hiện có; creative thay túi bằng ID trong kho; custom không có tuck. Payload là JSON REST thực tế từ browser, gồm schema/system prompt/thumbnail; thay UUID/title/context có thể thay số byte. Preview/đổi goal = 0 request; cache hit = 0 request; bypass = 1. Kiểm tra tất cả 5 goal dùng **1 request phối text ban đầu + 5 request nâng cao được xác nhận riêng**. App không tự chạy năm goal.

Hai actions/goal là số của **fixture được thiết kế cho test**, chỉ chứng minh đường truyền và UI/validation hoạt động. Không chứng minh Gemini thật tạo hai hành động hữu ích hoặc có gu hơn. Không có hardcode outfit 011 trong source ứng dụng. JSON số đo test-results bị gitignore; kết quả thực tế thẩm mỹ, token tính phí và latency Gemini cần người dùng thử live.

## 9. File thay đổi Phase 5.3

- Mới: `src/services/ai/refinementGoals.ts`, `src/components/RefinementDialog.vue`, `src/components/SmartRefinementResult.vue`, báo cáo này.
- AI: `types.ts`, `prompts.ts`, `validation.ts`, `refineOutfit.ts`, `backupData.ts` trong `src/services/ai/`.
- UI/data: `src/components/RefinableOutfit.vue`, `OutfitCard.vue`, `src/style.css`, `src/services/backup.ts`.
- Regression: `tests/ai/refinement.test.ts`, `tests/e2e/ai.spec.ts`; cập nhật helper response/schema và label xác nhận chủ đích, không bỏ các regression cũ.
- README và ghi chú báo cáo Phase 5.2 chuyển hướng tài liệu hiện tại.

Không đổi package, Compose, workflow, DB stores, provider/key storage, model mặc định hoặc thêm backend trong Phase 5.3. Các thay đổi Phase 5–5.2 chưa commit vẫn được giữ.

## 10. Kiểm thử bằng Docker

- Typecheck Vue + Worker, production build: PASS.
- Unit: **135/135 PASS**, 12 file; giữ 121 ca cũ với fixture schema/label cập nhật, thêm 14 ca goals/constraints/cache/compatibility.
- Chromium full suite: **26/26 PASS**, khoảng 1,2 phút, không skip; ZIP ngoài Downloads được mount chỉ đọc.
- GitHub Pages `/my-wardrobe/`: build và deployment regression **1/1 PASS**.
- Format check và Docker Git diff check: PASS.
- Worker Wrangler 4.173.1 dry-run: PASS, 820,02 KiB / gzip 133,94 KiB, không deploy.

Các regression cũ vẫn bao gồm 100 profile/0 ảnh mặc định, analysis queue/pause/reload/quota, Restore 1/100 món, schema cũ/mới, Merge/Replace/duplicate IDs/rollback/retry/reload/Blob/Proxy, PWA offline/service worker update và GitHub Pages. Regression mới kiểm tra custom rỗng, modal 5 goals/default, consent, không gọi khi mở/đổi goal, đúng một request, goal validation, optional vs added, actions/conditions/alternatives, cache/bypass, stale goal, save/restore và mobile 320/390. Automated browser chặn mạng ngoài localhost, chỉ route Gemini mock; không dùng key thật.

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

E2E image dùng Dockerfile.e2e hiện có. Không mount ZIP ngoài thì các ca phụ thuộc ZIP sẽ skip có lý do.

## 11. Kiểm thử Gemini thật trên localhost và giới hạn

1. Chạy `docker compose up -d`, mở `http://localhost:5173/`, cập nhật/reload PWA; không xóa DB. Nếu dùng Worker, cập nhật source/schema đồng bộ bằng quy trình deploy riêng do bạn chủ động thực hiện.
2. Bật BYOK/proxy phiên hiện tại bằng key/token do bạn tự nhập trong ứng dụng. Không gửi key qua chat, không cần đổi model mặc định, tạo key mới hoặc bật billing.
3. Tạo outfit từ hồ sơ; kiểm tra stylist request không có ảnh. Có thể dùng 011/035/080/081 hoặc ảnh quần áo thật của bạn.
4. Mở nâng cao: mặc định fashion, keep anchor bật. Chọn goal, nhập điều cần tránh/điều kiện thực tế nếu cần; kiểm tra crop/ảnh rồi consent. Goal custom phải có nội dung.
5. DevTools phải có đúng một request refinement, <=6 ảnh đúng outfit, context gốc cộng refinement preferences. Không chia sẻ request/header thô có metadata/key/token. Ghi số count/bytes/timing an toàn khi so sánh.
6. Thử keep (không đổi món), accessories (giữ core), fashion/creative (lý do thay đổi rõ), custom “không muốn sơ vin”. Kiểm tra cách mặc có phù hợp loại áo/quần, độ dài/chất liệu thực tế, hoàn cảnh/thời tiết hay không; các lựa chọn thay thế không phải bước bắt buộc cùng lúc.
7. Xem ảnh món mới có đúng ID trong kho; optional không nằm moodboard; món mới chỉ có hồ sơ không được ghi đã xem ảnh. So sánh Bản gốc/Nâng cao và lưu phiên bản mình thích, rồi export/reload/restore ở browser test riêng.
8. Phân tích lại giữ goal/yêu cầu trước, có thể đổi mục tiêu; mặc định bypass, bỏ checkbox để thử cache. Hủy một lượt rồi chọn mục tiêu khác để xác nhận response cũ không áp dụng. Quota/timeout không tự retry.

Chưa kiểm thử Gemini thật/Worker deploy thật trong lượt này. Không tuyên bố đã xác minh gu thẩm mỹ, tính hữu ích của model, latency, billing tokens, quota project cụ thể hoặc Safari/iOS/Android/camera phần cứng. Constraints tự do chỉ kiểm tra được một số mẫu; matching phụ kiện và xếp hạng vẫn heuristic. Không xác định độ vừa, chất liệu hoặc cơ thể từ ảnh. Không AI xóa nền/ảnh người mẫu/virtual try-on. Context có budget, không bảo đảm mọi phụ kiện của tủ cực lớn cùng xuất hiện trong một request; coverage và kiểm tra DB bảo vệ thông báo thiếu đồ.

## 12. Sửa HTTP 400: schema có quá nhiều trạng thái (11/12/2026)

Ảnh DevTools người dùng cung cấp có `INVALID_ARGUMENT`: “The specified schema produces a constraint that has too many states for serving.” Đây là lỗi Gemini biên dịch schema phản hồi trước khi sinh kết quả. Thông báo UI trước đây gộp mọi HTTP 400 vào lỗi model/cấu hình nên không chỉ đúng nguyên nhân.

Luồng gây lỗi: `jsonSchema("refinement")` chuyển toàn bộ `smartRefinementSchema` Zod thành JSON Schema → `geminiBody()` đặt vào `generationConfig.responseJsonSchema` → BYOK gửi trực tiếp hoặc Worker tạo cùng request. Schema có 17 mảng, 20 giới hạn `minItems`/`maxItems`, 4 giới hạn số và 4 nhánh `anyOf` của hai trường nullable. Các giới hạn mảng lồng nhau làm tăng tổ hợp trạng thái. [Tài liệu Gemini chính thức](https://aistudio.google.com/docs/structured-output) mô tả cơ chế này và khuyến nghị đưa giới hạn vào description rồi kiểm tra phía client. Không suy diễn số trạng thái nội bộ hoặc ngưỡng compiler từ các số đếm trên.

`generationSchema.ts` tạo schema riêng cho request: giữ field, required, type, enum, items và chính sách additionalProperties; chuyển các giới hạn mảng/số/chuỗi/pattern sang description, đổi const thành enum một giá trị và nullable đơn giản thành type union. Schema refinement gửi đi còn 0 giới hạn mảng/số cứng và 0 nhánh `anyOf`. Schema Zod và toàn bộ validation cục bộ vẫn giữ nguyên, gồm goal, ID trong tủ, anchor, giới hạn số lượng, điểm, actions và quyền sử dụng ảnh. Không thay database/ZIP/cache schema, model hoặc key.

Đây là giảm độ phức tạp grammar, không phải giảm byte payload: JSON Schema Zod gốc đo được 4.382 byte UTF-8, schema request mới 5.812 byte do thêm hướng dẫn. Các số payload trong mục 8 là kết quả trước bản sửa này; không dùng chúng làm số đo payload mới.

BYOK nhận diện riêng lỗi schema; Worker chỉ trả mã an toàn `AI_SCHEMA_COMPLEXITY`, không chuyển tiếp nội dung lỗi thô. UI báo tiếng Việt, giữ bản gốc và không tự retry. Analysis queue cũng pause nếu gặp lỗi này để tránh gọi tiếp các món còn lại.

File sửa trong lượt này:

- `src/services/ai/generationSchema.ts` (mới), `validation.ts`, `gemini.ts`, `errors.ts`, `analysisQueue.ts`.
- `infra/worker/index.ts`.
- `tests/ai/generationSchema.test.ts` (mới), `proxy.test.ts`, `optimization.test.ts`, `tests/e2e/ai.spec.ts`.
- Phụ lục này trong `docs/SMART-OUTFIT-REFINEMENT.md`.

Regression Chromium đi qua giao diện nâng cao và request browser thật: giả lập đúng HTTP 400 từ ảnh, kiểm tra thông báo không lộ nội dung thô/không tự retry/không cache lỗi/giữ outfit gốc; sau đó từ chối response có ID bịa và chấp nhận response hợp lệ qua request do người dùng xác nhận lại. Unit test kiểm tra cả bốn task, nullable/enums, validator giới hạn cũ, Worker và pause queue.

Kết quả thực tế bằng Docker sau bản sửa: typecheck Vue/Worker và production build PASS; **147/147 unit test**, **27/27 E2E Chromium** (1,7 phút, không skip, có ZIP thật mount chỉ đọc). Worker Wrangler dry-run PASS, 822,97 KiB / gzip 134,62 KiB. Fixture năm goal đo payload mới lần lượt 43.895 / 43.902 / 43.898 / 43.899 / 43.950 byte; vẫn 4 ảnh unique và một request riêng cho mỗi lần xác nhận nâng cao.

Build `/my-wardrobe/` và regression deployment Chromium **1/1 PASS**; format check và Git diff check PASS. Sau kiểm tra subpath đã build lại đường dẫn gốc `/` cho môi trường local. Toàn bộ công cụ Node/npm chạy trong Docker; không commit, push hoặc deploy.

Không gọi Gemini thật hoặc dùng key/token của người dùng. Các test chỉ chứng minh request đã bỏ những ràng buộc gây bùng nổ grammar và luồng xử lý đúng; chưa xác minh compiler Gemini thật chấp nhận schema mới. Worker chỉ dry-run, không deploy. Reload/cập nhật PWA để nhận code mới; không cần xóa dữ liệu. Nếu dùng proxy đã deploy, cần cập nhật Worker bằng quy trình deploy riêng.

## 13. Sửa lỗi hủy kết quả khi gợi ý tùy chọn trùng (11/12/2026)

Ảnh tiếp theo cho thấy Gemini đã trả `candidates` và kết thúc `STOP`, nhưng ứng dụng báo “AI lặp món trong gợi ý tùy chọn.” Điều kiện gây lỗi nằm trong `validateRefinement`: nối toàn bộ `optionalAccessories[].itemId` và `alternativeSuggestions[].itemId`, rồi throw nếu Set nhỏ hơn danh sách. Lặp trong cùng một mảng hoặc cùng món xuất hiện ở cả hai mảng đều hủy kết quả, kể cả khi outfit chính và từng ID/danh mục đều hợp lệ. Đây là lỗi xử lý validation cục bộ, khác lỗi HTTP 400 ở mục 12. Test cũ còn chủ động yêu cầu từ chối duplicate optional; bộ fixture trước chưa kiểm tra trường hợp nên hiển thị kết quả sau khi gộp các dòng phụ trợ này.

Bản sửa chỉ gộp các dòng gợi ý sau khi mọi kiểm tra định dạng, ownership, danh mục, replacement target, outfit chính, goal, anchor, ảnh và styling constraints đã thành công:

- Phụ kiện tùy chọn lặp ID giữ dòng đầu tiên.
- Phương án thay thế lặp cùng cặp `(itemId, replacesItemId)` giữ dòng đầu tiên; các target khác nhau vẫn là lựa chọn khác nhau.
- Cùng món vừa là tùy chọn vừa là phương án thay thế cụ thể: giữ phương án có target rõ ràng. Nếu chỉ lặp dưới dạng alternative có target null thì giữ dòng optional. Bỏ alternative không có target khi đã có phương án cụ thể cho cùng món.
- Không thay đổi món chính thức, score, summary hoặc tự thêm phụ kiện. Không gọi AI sửa lại, không tăng request. Mọi dòng đầu vào đều được kiểm tra trước khi gộp; không thể dùng dòng trùng để che ID bịa, target sai danh mục, phụ kiện sai loại hoặc món đã nằm trong outfit. Giới hạn số lượng/độ dài cũ vẫn giữ.

Prompt giải thích rõ hai danh sách và yêu cầu không lặp/để mảng rỗng khi không cần. Prompt version đổi thành `outfit-refinement-v2.1` để cache cũ không bỏ qua hợp đồng mới; schema response vẫn là 2, database/backup vẫn schema 3. UI dùng cặp item/target làm key cho phương án thay thế.

File sửa trong lượt này: `src/services/ai/validation.ts`, `prompts.ts`, `refineOutfit.ts`, `src/components/SmartRefinementResult.vue`, `tests/ai/refinement.test.ts`, `tests/e2e/ai.spec.ts` và phụ lục này. Không thay đổi DB, model, dependency hoặc cấu hình deploy.

Regression Chromium mới import ZIP thật 100 món qua Settings, phối 011/035/080/081, rồi nhận một response mock hợp lệ có các gợi ý trùng trong/cross-list. Chạy trên build cũ tái hiện đúng alert trong ảnh. Test yêu cầu bản sửa hiển thị một optional + một replacement, giữ 4 món chính thức, dùng cache không gọi AI lần nữa, lưu và reload còn nguyên kết quả. Đây là fixture tái hiện đúng điều kiện lỗi; ảnh không có JSON đầy đủ nên chưa replay nguyên response Gemini của người dùng. Unit test cũng kiểm tra input không bị mutate, normalization idempotent, các ID/target sai vẫn bị từ chối, cache và roundtrip ZIP.

Kết quả Docker sau bản sửa này: **158/158 unit test**, **28/28 E2E Chromium** (1,5 phút, không skip), typecheck Vue/Worker và production build PASS; format check và Git diff check PASS. Ca browser mới chuyển từ lỗi trên build cũ sang PASS trên build mới. Các request Gemini đều mock; không dùng key thật, không cài Node/npm trên host, không commit/push/deploy và không xóa database hiện tại.

## 14. Kiểm tra nâng cao khi Gemini trả 503 (11/12/2026)

Ảnh mới ở localhost cho thấy request được chọn trả HTTP 503, `UNAVAILABLE`, thông báo model đang có nhu cầu cao. Đây là lỗi từ dịch vụ Gemini trước khi có kết quả để ứng dụng áp dụng. [Tài liệu API chính thức](https://aistudio.google.com/docs/api-errors) phân loại 503 là dịch vụ tạm quá tải/không khả dụng. Không suy ra tình trạng toàn bộ dịch vụ, thời gian phục hồi hoặc nguyên nhân của ba request khác chỉ từ ảnh này.

Rà luồng nâng cao: mở dialog/đổi goal không gọi API; submit có guard busy; `refineOutfit` dùng cache hoặc gọi `provider.generate` một lần; `GeminiProvider` dùng trực tiếp fetch, không có retry SDK/vòng lặp; HTTP không thành công throw trước khi parse nội dung và gọi `validateRefinement`; `finally` trả UI về trạng thái hết busy. Chưa thấy cơ chế tự gửi bốn request nâng cao từ một submit trong source. Screenshot không đủ thông tin initiator/timing để kết luận các request khác được kích hoạt từ đâu. Các kiểm tra ID, core/anchor, ảnh và goal vẫn cần giữ khi có response thành công.

Thiếu sót được sửa phía ứng dụng:

- Trước đây 503 bị hiển thị chung với lỗi máy chủ khác. Nay báo rõ HTTP 503, chưa nhận kết quả và không tự gửi lại.
- Worker trước đây đổi upstream 503 thành 502 và bỏ `Retry-After`. Nay giữ 503, chuyển tiếp thời gian chờ qua CORS và chỉ trả mã an toàn `AI_UNAVAILABLE`, không gửi lỗi thô chứa thông tin không cần thiết.
- Panel nâng cao có nút thử lại thủ công sau lỗi server. Nếu có `Retry-After` hợp lệ, chặn nút trong khoảng máy chủ yêu cầu; không có header thì không tự đặt thời hạn. Hết thời gian không gọi AI. Người dùng mở lại, kiểm tra lựa chọn/ảnh và xác nhận consent mới gửi một request. Giữ goal, custom request, keepAnchor, context, model, bản gốc và kết quả nâng cao trước đó nếu có.

Giữ quy định không tự retry/đổi model hoặc fallback; không dùng key thật để thử. Việc thêm xử lý lỗi không khắc phục được tình trạng quá tải bên Google và không chứng minh model thật đã phục hồi. Luồng phục hồi được kiểm tra bằng response mock 503 rồi response mock hợp lệ; không tuyên bố chức năng nâng cao đã được xác minh live.

File sửa lượt này: `src/services/ai/errors.ts`, `src/components/RefinableOutfit.vue`, `infra/worker/index.ts`, `tests/ai/provider.test.ts`, `tests/ai/proxy.test.ts`, `tests/e2e/ai.spec.ts` và phụ lục này. Không đổi schema database/backup, model mặc định, timeout, prompt hoặc cấu hình deploy.

Retry-After chỉ dùng được nếu trình duyệt đọc được header. Worker đã expose header qua CORS; phía BYOK phụ thuộc response Google có expose hay không. Regression mock đặt header expose đúng khi kiểm tra countdown; không suy ra thời hạn chờ từ nội dung message. Unit test bao gồm header số giây, ngày HTTP, sai định dạng và không có header.

Đã kiểm tra thêm môi trường người dùng: container dev đang phục vụ localhost:5173, hai module sửa trả HTTP 200 và chứa code mới. Chạy riêng ca phục hồi 503 bằng Chromium ngay trên server :5173 cũng PASS (1/1, 8,5 giây). Browser test dùng profile cô lập, API mock và key giả; không chạm IndexedDB/session/key của trình duyệt người dùng và không gọi Google. Ca này kiểm tra double click chỉ gửi một request, 503 không tạo cache, countdown không tự retry, xác nhận lại ảnh mới gửi request thứ hai, context/preferences giữ nguyên và vẫn xem được bản gốc.

Kết quả cuối bằng Docker: **163/163 unit test**, **29/29 E2E Chromium** (2 phút, không skip, ZIP thật mount chỉ đọc), typecheck Vue/Worker và production build PASS; format check và Git diff check PASS. Worker Wrangler dry-run PASS, 823,11 KiB / gzip 134,66 KiB; không deploy. Không cài Node/npm trên Ubuntu, không commit/push và không xóa DB. Các kết quả này xác nhận luồng ứng dụng với API mock, không xác nhận Gemini thật đã hết 503 hoặc chức năng đã hoạt động live cho người dùng.
