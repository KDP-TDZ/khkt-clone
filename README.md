# StudyCheck AI

Nền tảng trợ lý học tập & kiểm định kiến thức tự động cho học sinh THPT, bám sát chương trình Giáo dục Phổ thông 2018 (GDPT 2018).

## 1. Bài toán giải quyết

- **Kiểm chứng ghi chép & bài làm học sinh**: Học sinh tự học từ vở ghi, ảnh chụp, PDF hoặc DOCX thường khó phát hiện lỗi sai khái niệm, nhầm công thức Toán/Lý/Hóa hoặc thiếu điều kiện quan trọng so với sách giáo khoa chuẩn.
- **Giảm ảo giác AI (Hallucination)**: Thay vì chấm tự do, hệ thống truy xuất trực tiếp đoạn kiến thức từ kho SGK GDPT 2018 đã lập chỉ mục (RAG) để đối chiếu từng mệnh đề, trích dẫn đúng chương/bài/trang và chạy bước kiểm định chéo độc lập.
- **Ôn luyện tiết kiệm chi phí (0 token)**: Khai thác lại dữ liệu lỗi sai sau mỗi phiên kiểm định để tạo Sổ tay Lỗi sai và 4 Mini-Game tương tác hoàn toàn trên trình duyệt mà không tốn thêm lượt gọi AI.

## 2. Sơ đồ kiến trúc

```text
[Trình duyệt: React 19 + Vite + Tailwind CSS]
   │  ├─ Tải bài làm (Ảnh / PDF / DOCX) & hiển thị đối chiếu lỗi theo đoạn
   │  └─ Ôn luyện 0 token: Sổ tay Lỗi sai + 4 Mini-Game tương tác
   ▼
[Backend API: Express / Vercel Serverless (src/server)]
   │  ├─ Xác thực Firebase Auth & kiểm soát hạn mức (AI Guard / Rate Limit)
   │  ├─ Điều phối đa nhà cung cấp AI (Model Router + Fallback tự động)
   │  └─ Pipeline 3 bước: Quét (OCR) ──► Chấm (Kiểm định) ──► Dò (Đối soát)
   ├──────────────────────────┐
   ▼                          ▼
[Lõi truy xuất & chấm điểm]   [Firebase Firestore]
(src/core/retrieval.ts,        ├─ Kho SGK GDPT 2018 (Reference Chunks)
 rubric.ts, scoring.ts)        ├─ Lịch sử phiên kiểm định & Sổ tay Lỗi sai
  ├─ RAG bám sát SGK GDPT 2018 └─ Cấu hình hệ thống & nhật ký sử dụng
  ├─ Bảo toàn công thức Toán/Lý/Hóa & đồng nghĩa học thuật
  └─ Rubric cố định + đối chiếu phủ kiến thức (Completeness)
```

## 3. Cài đặt và chạy thử

### Yêu cầu môi trường
- Node.js >= 20
- npm >= 10
- Tệp biến môi trường `.env` cấu hình Firebase và khóa API mô hình AI chính hãng (Gemini / Mistral / Groq / Cloudflare).

### Cài đặt phụ thuộc
```bash
npm install
```

### Chạy môi trường phát triển (Frontend + Backend)
```bash
npm run dev
```

### Chạy kiểm thử tự động (Core & Server)
```bash
npm test
```

### Kiểm tra kiểu TypeScript & đóng gói sản phẩm
```bash
npx tsc --noEmit
npm run build
```
