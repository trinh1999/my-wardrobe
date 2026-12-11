# Sửa Restore Backup ZIP — 11/12/2026

> Báo cáo lịch sử của bước sửa Restore trước Phase 5. Các số 37 unit/14 E2E và nhận định không cần migration dưới đây thuộc bước sửa đó. Phase 5 thêm schema 2 cho AI/feedback; xem [báo cáo hiện tại](PHASE-5-AI-STYLIST.md) và kết quả kiểm tra mới. Bản sửa Proxy/Blob/transaction và các regression được giữ lại.

## Kết luận

Root cause là Vue reactive Proxy vượt qua ranh giới ghi IndexedDB. File ZIP mẫu tương thích schema 1, các ảnh hợp lệ và Blob có thể structured clone. Không cần thay schema, migration, xóa database hoặc đổi dependencies.

Đã sửa và chạy Docker: typecheck/build đạt, **37/37 unit test**, **14/14 E2E Chromium**, không skip test file mẫu trong lần kiểm tra này.

## Trace trước khi sửa

1. `SettingsView.importFile()` gọi `readBackup(file)`.
2. `readBackup()` đọc ZIP, parse `manifest.json`, kiểm tra schema/các trường/ID/tham chiếu và giải mã ảnh để kiểm tra kích thước. Mỗi ảnh được chuyển thành Blob; dữ liệu trả về là plain object.
3. `pending.value = await readBackup(file)` gán dữ liệu vào `ref<BackupData | null>`. Khi truy cập, Vue cung cấp Proxy cho object backup, mảng clothes, từng record và các mảng metadata.
4. `restore()` truyền `pending.value` đến `restoreBackup()`.
5. `restoreBackup()` mở transaction, kiểm tra ID rồi gọi thẳng `database.clothes.put(item)` với item là Proxy. Native IndexedDB không clone được Proxy nên ném `DataCloneError`.
6. `store.refresh()` nằm sau restore và chưa được chạy khi lỗi xảy ra; Pinia không phải nguồn trực tiếp của lỗi ở luồng này. Các lệnh lưu quần áo/outfit trong Pinia trước đây có xử lý nông riêng lẻ; đã chuyển sang dùng chung hàm chuẩn hóa để xử lý cả Proxy lồng nhau.

### Bằng chứng Chromium trước khi sửa

Đã dùng file mẫu gắn read-only vào Docker và instrument `IDBObjectStore.prototype.put` trong browser context riêng. Ngay tại lệnh native đầu tiên:

```json
{
  "table": "clothes",
  "id": "813f4302-415a-406b-99b7-0e6944c1cfb1",
  "rootCloneable": false,
  "styles": { "cloneable": false, "array": true },
  "seasons": { "cloneable": false, "array": true },
  "occasions": { "cloneable": false, "array": true },
  "image": { "cloneable": true, "blob": true }
}
```

Các trường primitive còn lại đều clone được. Đây là object đầu tiên trong lần tái hiện với database trống; khi Merge vào database có sẵn, lỗi có thể xuất hiện ở record mới đầu tiên chưa có ID trong database.

### Tính tương thích file thực tế

- File: `/home/trinhdt/Downloads/my-wardrobe-demo-100-backup.zip`.
- Dung lượng: 401745 byte.
- SHA-256: `d8ef9372d7bb4e63254818f0eca14432fa827fbc3c2983ae3a767cef04169915`.
- `format: my-wardrobe`, `schemaVersion: 1`.
- 100 món đồ, 100 ID duy nhất, 0 outfit, 0 lịch sử mặc, 0 setting.
- Có đầy đủ ảnh được tham chiếu; MIME là WebP, ảnh lớn nhất 7080 byte.
- `styles`, `seasons`, `occasions` là array JSON hợp lệ. `createdAt`, `updatedAt` là chuỗi thời gian đúng schema hiện tại.
- Sau sửa, cả hai chế độ Restore qua giao diện đều lưu đủ 100 món; SHA-256 của **từng** ảnh Blob khớp file trong ZIP, kể cả sau reload.
- File mẫu không được sửa hoặc đưa vào repository.

## Cách sửa

- Thêm `toPlainData()` trong `src/services/cloneable.ts`: gọi `toRaw()` đệ quy trên record/array/Map/Set, dùng WeakMap giữ vòng tham chiếu và alias, sau đó dùng `structuredClone()` để tạo snapshot hợp lệ trước khi ghi.
- `toRaw()` chỉ xử lý Proxy ở object được truyền vào; một raw object vẫn có thể chứa Proxy được gán tường minh ở thuộc tính con. Vì vậy không chỉ gọi `toRaw(data)` hoặc spread một cấp.
- Blob, Date, ArrayBuffer, typed array và RegExp được để native structured clone xử lý. Không JSON-roundtrip dữ liệu lưu trữ. Giá trị không hỗ trợ như function/WeakMap bị từ chối rõ ràng, không bị âm thầm loại bỏ.
- `restoreBackup()` chuẩn hóa toàn bộ 4 bảng **trước khi bắt đầu transaction**. Lỗi clone không thể dẫn đến clear hoặc ghi một phần. Các lỗi trong quá trình ghi vẫn làm transaction rollback, bao gồm clear của Replace.
- Pinia `saveClothes()`/`saveOutfit()` dùng cùng hàm trước `bulkPut`/`put`. Các `add`/`update` còn lại hiện tạo literal và array từ dữ liệu đọc trực tiếp từ DB, không truyền reactive state vào native IDB.
- Preview backup dùng `shallowRef` vì dữ liệu chỉ để xem trước, không phải form chỉnh sửa sâu. Ranh giới service vẫn chuẩn hóa độc lập, nên caller từ `ref`, `reactive` hoặc Pinia vẫn được hỗ trợ.
- Dịch `DataCloneError`/`DataError` sang tiếng Việt và xóa thông báo lỗi cũ khi bắt đầu thử restore lại.
- Giữ nguyên ý nghĩa Merge: ID đã có giữ nguyên bản local. Replace giữ bước xác nhận và thay thế trong transaction.

## Kiểm thử thực tế

| Kiểm tra                                                              | Kết quả                                                                                                                   |
| --------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `npm run typecheck` qua Docker Compose                                | Đạt                                                                                                                       |
| `npm test` qua Docker Compose                                         | 37/37, 5 file test đạt                                                                                                    |
| `npm run build` qua Docker Compose                                    | Đạt, gồm sinh PWA/service worker                                                                                          |
| Toàn bộ `npm run test:e2e` qua Docker Chromium với file mẫu read-only | 14/14, không skip                                                                                                         |
| ZIP tổng hợp 1 và 100 món qua giao diện                               | Merge/Replace đạt                                                                                                         |
| Trùng ID                                                              | Merge giữ tên local; Replace lấy tên backup; ID chỉ có ở local được giữ/xóa đúng chế độ                                   |
| Blob                                                                  | Kiểm tra MIME, bytes/hash và hiển thị ảnh; khớp sau reload                                                                |
| Dữ liệu qua Vue `ref`, `reactive`, readonly và Proxy lồng tường minh  | Đạt                                                                                                                       |
| 4 bảng reactive                                                       | clothes, outfits, wearHistory, settings đều được lưu                                                                      |
| Native structured-clone types                                         | Blob bytes, Date, Map, Set, ArrayBuffer, typed array, RegExp, undefined, vòng tham chiếu, alias và sparse array đạt       |
| Rollback giữa chừng                                                   | Unit và Chromium đều gây lỗi sau một lần ghi thành công, xác nhận giữ nguyên dữ liệu trước transaction ở cả Merge/Replace |
| Retry sau lỗi                                                         | Giao diện báo lỗi tiếng Việt, thử lại thành công, thông báo lỗi cũ được xóa                                               |
| File mẫu 100 WebP                                                     | Merge/Replace, so hash toàn bộ ảnh và reload đều đạt                                                                      |

Test cũ xuất rồi nhập lại cùng dữ liệu có thể bỏ sót lỗi: sau rollback các record cũ vẫn còn nên kiểm tra lại chúng không chứng minh restore đã thành công. Đã thêm assertion toast thành công/không có alert và các regression test bắt đầu từ dữ liệu khác, kiểm tra ID/tên/Blob thực sự được ghi.

Một lượt chạy đầu của test mới dừng do selector `role=status` khớp cả loading và toast. Đã sửa selector để chờ đúng thông báo thành công; lần chạy toàn bộ sau đó đạt 14/14. Đây là sửa đồng bộ hóa test, không thay hành vi ứng dụng.

## File thay đổi

| File                               | Thay đổi                                              |
| ---------------------------------- | ----------------------------------------------------- |
| `src/services/cloneable.ts`        | Hàm snapshot plain dùng chung, mới                    |
| `src/services/backup.ts`           | Chuẩn hóa cả backup trước transaction                 |
| `src/services/database.ts`         | Thông báo lỗi tiếng Việt; schema giữ nguyên           |
| `src/stores/wardrobe.ts`           | Chuẩn hóa trước bulkPut/put                           |
| `src/views/SettingsView.vue`       | shallowRef preview, clear lỗi khi retry               |
| `tests/cloneable.test.ts`          | Kiểm thử Proxy lồng nhau và native types, mới         |
| `tests/backup-fixture.ts`          | Tạo ZIP ảnh tổng hợp, mới                             |
| `tests/data.test.ts`               | 1/100 món, reactive, 4 bảng, duplicate ID và rollback |
| `tests/e2e/restore-backup.spec.ts` | 8 regression E2E qua UI, mới                          |
| `tests/e2e/app.spec.ts`            | Chặn false positive ở restore hiện có                 |
| `docs/RESTORE-BACKUP-FIX.md`       | Báo cáo điều tra và kiểm thử này, mới                 |

## Chạy lại bằng Docker

```bash
docker compose run --rm web npm run typecheck
docker compose run --rm web npm test
docker compose run --rm web npm run build

docker run --rm --user "$(id -u):$(id -g)" -e HOME=/tmp \
  -e WARDROBE_BACKUP_PATH=/backups/my-wardrobe-demo-100-backup.zip \
  -v "$PWD:/app" \
  -v /home/trinhdt/Downloads/my-wardrobe-demo-100-backup.zip:/backups/my-wardrobe-demo-100-backup.zip:ro \
  my-wardrobe-e2e npm run test:e2e
```

Nếu chưa có image Chromium: `docker build -f Dockerfile.e2e -t my-wardrobe-e2e .`. Nếu không cung cấp file mẫu, 6 regression tổng hợp vẫn chạy, 2 bài dùng ZIP ngoài được skip có lý do rõ ràng. 6 E2E có sẵn vẫn chạy bình thường.

Toàn bộ test dùng fake IndexedDB trong tiến trình unit test hoặc browser context Chromium cách ly. Không mở, xóa hoặc restore vào database đang dùng của người dùng; không cài Node/npm trên Ubuntu, không commit/push/deploy.
