# Đánh giá AI chạy trên thiết bị — 10/12/2026

> Ghi chép lịch sử trước Phase 5. AI Gemini tùy chọn hiện đã được triển khai; xem [báo cáo mới](PHASE-5-AI-STYLIST.md). Đánh giá xóa nền trên thiết bị dưới đây vẫn là phạm vi chưa tích hợp.

Quyết định tại thời điểm đánh giá: nhập danh mục thủ công, Canvas phân tích màu, chưa tích hợp model nhận diện hoặc xóa nền. Không có nút AI mô phỏng. Interface `ImageProcessor` và trường Blob `processedImage` đã chuẩn bị trong `src/types.ts`.

| Ứng viên                               | Dung lượng và giấy phép                                                                                                                            | Tương thích, tốc độ                                                                                                                                                                 | Quyết định                                                                                         |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| IMG.LY background-removal              | README công bố model nhỏ khoảng 40 MB, vừa khoảng 80 MB, cộng runtime WASM. Thư viện AGPL-3.0; cần rà soát nghĩa vụ giấy phép trước khi phân phối. | Chạy CPU/WASM hoặc WebGPU tùy thiết bị. README nêu SharedArrayBuffer và COOP/COEP để cải thiện hiệu năng. Chưa benchmark Android/iPhone; không có số đo tốc độ hay RAM trong dự án. | Chưa bật: tải ban đầu và bộ nhớ đáng kể, chưa chứng minh tương thích điện thoại và cấu hình Pages. |
| CLIP ViT-B/32 qua Transformers.js/ONNX | Model card MIT; file ONNX quantized kết hợp khoảng 154 MB. Kích thước phụ thuộc biến thể.                                                          | Có thể phân loại zero-shot với danh sách danh mục; cần đo độ chính xác trên ảnh quần áo, thời gian khởi tạo và suy luận. Chưa chạy thử trong dự án.                                 | Chưa bật: dung lượng lớn so với ứng dụng; chưa có benchmark hoặc bộ dữ liệu đánh giá.              |

Các kết luận khả thi ở trên là suy luận kỹ thuật từ tài liệu, không phải kết quả chạy model trên điện thoại. Ứng dụng hiện không tải model, không gọi inference API và không gửi ảnh ra ngoài.

Điều kiện để tích hợp sau này:

1. Chốt model và phiên bản, kiểm tra riêng license thư viện và weights.
2. Thử trên Safari iPhone và Chrome Android thật, có cả thiết bị RAM thấp. Ghi kích thước download, RAM đỉnh, thời gian cold/warm và chất lượng trên nhiều ảnh quần áo.
3. Chạy trong worker với hủy tác vụ, timeout và fallback nhập thủ công. Không dùng WebGPU làm điều kiện bắt buộc.
4. Self-host model/WASM, tải theo lựa chọn rõ ràng của người dùng; kiểm tra quota và cache offline. Không mặc định tải hàng chục MB khi mở app.
5. Trả Blob qua `ImageProcessor`; giữ ảnh gốc đã nén và thu hồi Object URL. Đánh giá riêng khả năng hosting header nếu muốn đa luồng WASM.

Nguồn chính thức đã tham khảo:

- [IMG.LY Web README: kích thước, cấu hình và hiệu năng](https://github.com/imgly/background-removal-js/blob/main/packages/web/README.md)
- [IMG.LY license](https://github.com/imgly/background-removal-js/blob/main/LICENSE.md)
- [CLIP model card](https://huggingface.co/Xenova/clip-vit-base-patch32)
- [Các biến thể ONNX và kích thước](https://huggingface.co/Xenova/clip-vit-base-patch32/tree/main/onnx)
- [ONNX Runtime Web triển khai và assets](https://onnxruntime.ai/docs/tutorials/web/deploy.html)
- [ONNX Runtime Web: WebGPU và phiên bản hỗ trợ](https://onnxruntime.ai/docs/get-started/with-javascript/web.html)
