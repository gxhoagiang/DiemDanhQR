# Báo cáo nâng cấp v12 (điểm danh QR, Giáo xứ Hòa Giang)

## 1. Tổng quan
Thêm quản lý ngày nghỉ, đưa 3 thao tác nhiều bước (xóa buổi, chuyển lớp, phục hồi) vào giao dịch database, sao lưu có sheet NgayNghi, thống kê chuyên cần %. Không viết lại web; mọi thứ cũ vẫn chạy (kiểm thử hồi quy đạt).

## 2. Lỗi/rủi ro phát hiện
- Xóa buổi gồm 2 lệnh rời (xóa điểm danh, rồi xóa buổi): lỗi giữa chừng mất điểm danh mà buổi còn.
- Chuyển lớp và hoàn tác chuyển lớp cập nhật theo từng đợt 100 em: lỗi giữa chừng để lớp bị đổi nửa chừng.
- Phục hồi thêm học sinh, buổi, điểm danh bằng nhiều lệnh rời: lỗi giữa chừng để dữ liệu nửa vời.
- Không có khái niệm ngày nghỉ: buổi trùng ngày nghỉ làm học sinh bị tính vắng.
- Chưa có xử lý khi phiên đăng nhập hết hạn giữa chừng (chưa sửa, xem mục 11).

## 3. Bảo mật
Giữ nguyên các vá của v11 (79 phép thử tấn công). v12 thêm: bảng holidays/app_settings có RLS, chỉ Admin đổi cài đặt, Editor chỉ quản lý ngày nghỉ khi Admin cho phép, không giả mạo người tạo, hàm mới không cho người chưa đăng nhập gọi, phục hồi lõi chỉ Admin.

## 4. Thay đổi database (`nang_cap_6.sql`)
Bảng `app_settings`, `holidays`; hàm `can_manage_holidays`, `is_holiday`, `set_app_setting`, `delete_mass`, `apply_class_moves`, `restore_core`; trigger chặn tạo buổi/điểm danh vào ngày nghỉ (Admin được phép để phục hồi), trigger chống chồng kỳ nghỉ, nhật ký. Chạy lại được; gỡ bằng `hoan_tac_nang_cap_6.sql`.

## 5. Phần web đã sửa
app.js (ngày nghỉ, thống kê, báo cáo, cảnh báo vắng, quét, thêm buổi, nhập lịch, xóa buổi, chuyển lớp, sao lưu/phục hồi), index.html (tab Ngày nghỉ), style.css (lịch năm, ô tích).

## 6. Tính năng ngày nghỉ
Xem HUONG_DAN.md mục v12. Gồm danh sách, tìm/lọc, lịch năm, thêm 1 hoặc nhiều ngày, sửa, tắt, xóa, cảnh báo trùng buổi và điểm danh, quyền theo vai trò.

## 7. Kết quả kiểm thử
Database (PostgreSQL 16 thật, tài khoản giả lập Admin/Editor/Viewer/anon):
- Ngày nghỉ: anon/viewer bị chặn ghi, editor chặn khi chưa cấp quyền rồi được rồi bị chặn lại khi thu hồi; khóa cài đặt giả bị từ chối; chồng kỳ nghỉ, ngày kết thúc trước bắt đầu, tên trống bị từ chối; không giả được người tạo; Editor không tạo/di chuyển buổi, không điểm danh vào ngày nghỉ; Admin được; kỳ nghỉ tắt thì không còn nghỉ; điểm danh cũ còn nguyên; nhật ký ghi đủ. Đạt 35/36 (1 "lỗi" là lỗi kịch bản test: đọc bảng rỗng).
- delete_mass: Editor bị chặn; ép lỗi ở bước 2 thì điểm danh còn nguyên; xóa thật đạt.
- apply_class_moves: phần tử thứ 2 sai thì cả 3 em giữ lớp cũ; viewer/anon bị chặn; chuyển và hoàn tác đúng; mã QR không đổi.
- restore_core: editor/viewer bị chặn; Admin chạy đúng; chạy lần 2 thêm 0; học sinh trùng mã bỏ qua; ngày sai giữa chừng thì không thêm gì.
- Gỡ `hoan_tac_nang_cap_6.sql` trên bản sao: học sinh/buổi/điểm danh nguyên vẹn; áp dụng lại đạt.
Giao diện (trình duyệt thật + Supabase giả lập):
- Thêm kỳ nghỉ nhiều ngày có cảnh báo liệt kê 2 buổi; điểm danh cũ còn nguyên; lịch đánh dấu 8 ngày.
- Thống kê: trước kỳ nghỉ Vắng 2/1/1, sau kỳ nghỉ Vắng 0 và hiện "Không có buổi sinh hoạt"; có dòng "2 buổi rơi vào ngày nghỉ".
- Admin tạo buổi vào ngày nghỉ phải xác nhận; buổi nghỉ ghi "(nghỉ toàn bộ)" và báo trạng thái; xóa buổi gọi đúng delete_mass.
- Editor: ẩn form khi chưa cấp quyền, hiện khi đã cấp; Viewer chỉ xem; thanh điều hướng 7 nút vừa màn 320px, không tràn.
- Hồi quy: điểm giáo lý, xuất/nhập Excel, sao lưu theo nhóm, phục hồi (kể cả chạy 2 lần, file cắt bị từ chối), nhập 155 học sinh từ 8 file lớp đều đạt, không lỗi JavaScript.

## 8. Chưa kiểm chứng (nói thẳng)
- Chưa chạy trên Supabase thật (chỉ PostgreSQL 16 cục bộ và Supabase giả lập). Cần chạy SQL thật rồi thử một lớp nhỏ.
- Đếm điểm danh trong cảnh báo kỳ nghỉ chưa thử với Supabase thật (giả lập không trả số đếm nên hiện dấu ?).
- Chưa thử trên điện thoại thật, in giấy thật, mở Excel thật, 500 học sinh, mất mạng giữa thao tác, nhiều người sửa cùng lúc.
- Báo cáo tháng/đồ thị cuối năm: chỉ kiểm bằng đọc code, chưa có kiểm thử riêng cho ô "nghỉ".
- Chưa tách file JS/CSS thành module (không bắt buộc, rủi ro lớn nếu làm vội).

## 9. Đưa lên
Xem HUONG_DAN.md mục v12.

## 10. Quay lại
`hoan_tac_nang_cap_6.sql`, rồi dùng web bản v11. Không mất học sinh/buổi/điểm danh.

## 11. Đề xuất bản sau
Tự đăng xuất khi phiên hết hạn; trang kiểm tra dữ liệu (học sinh trùng, buổi không điểm danh); tài khoản riêng từng người; sao lưu tự động định kỳ vào nơi riêng tư; kiểm thử trên Supabase thật.
