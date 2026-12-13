# Danh sách module (trạng thái = cái đã kiểm chứng được, nói rõ phạm vi)
Chú thích: PASS-local = có bài thử trên PostgreSQL 16 cục bộ và/hoặc trình duyệt với Supabase giả lập. Chưa module nào được thử trên Supabase thật.

| # | Module | Chức năng chính | Kiểm chứng |
|---|---|---|---|
| 1 | Đăng nhập/phiên | Email+mật khẩu, đổi mật khẩu, đăng xuất | PASS-local (đăng nhập). Phiên hết hạn: chưa có xử lý |
| 2 | Phân quyền | admin/editor/viewer, RLS, 79 phép thử tấn công | PASS-local (v11) |
| 3 | Học sinh | Thêm/sửa, ngưng sinh hoạt, Admin xóa, nhập Excel (155 em thử), Khu, ngày sinh chưa đủ | PASS-local |
| 4 | Lớp | Chuyển lớp cuối năm, hoàn tác (v12: một giao dịch) | PASS-local |
| 5 | Buổi lễ | Thêm/sửa/xóa, TL/GL, kết thúc/mở lại, nhập lịch Excel | PASS-local |
| 6 | Điểm danh QR | Quét camera, nhập tay có ghi chú, chống trùng 3 giây + khóa duy nhất database | PASS-local (giả lập). Camera thật: chưa thử |
| 7 | Ngày nghỉ (v12) | Quản lý kỳ nghỉ, tích hợp thống kê/báo cáo/quét | PASS-local |
| 8 | Điểm giáo lý | 36 cột, nhập tay/dán/Excel, khóa bảng, lịch sử | PASS-local |
| 9 | Thẻ học sinh | In thẻ, in theo lớp | Chỉ xem trên màn hình, chưa in giấy |
| 10 | Báo cáo/Excel | Thống kê tháng, báo cáo mẫu bản thông báo, xuất bảng điểm | Mở bằng LibreOffice được; Excel thật chưa thử |
| 11 | Nhật ký | audit_log tự ghi bằng trigger | PASS-local |
| 12 | Cảnh báo vắng | Chuỗi vắng liên tiếp, loại ngày nghỉ (v12) | PASS-local (logic dùng chung `isEligible`) |
| 13 | Sao lưu/phục hồi | Theo nhóm, sheet ThongTin kiểm số dòng, phục hồi chỉ thêm | PASS-local |
| 14 | Giao diện | Điện thoại 320/390 px, 7 nút điều hướng | Chỉ trình duyệt giả lập, chưa điện thoại thật |
