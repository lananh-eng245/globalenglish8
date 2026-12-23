# Global English 8

Web học theo lộ trình Learner's Book và Workbook: từ vựng, đọc, nghe, làm bài và chấm bài trên iPad hoặc laptop.

- `index.html`, `style.css`, `app.js`: giao diện và chức năng.
- `data.enc`, `book/`, `audio/`, `voice/`: nội dung bài học đã mã hoá (AES-256-GCM, khoá tạo từ mật khẩu lớp học bằng PBKDF2). Không có mật khẩu thì không mở được.
- `lock.json`: muối và số vòng lặp để tạo khoá, không chứa mật khẩu.

Giọng đọc từ vựng là giọng máy, tạo bằng Kokoro-82M (Apache 2.0).

Bài làm của học sinh chỉ lưu trên thiết bị đang dùng.
