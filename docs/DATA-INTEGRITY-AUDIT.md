# DATA-INTEGRITY-AUDIT (BƯỚC 1)
## Điểm danh
| Kiểm tra | Hiện trạng | Trạng thái |
|---|---|---|
| Trùng cùng học sinh/buổi | Khóa duy nhất (mass_id, student_id); web xử lý mã lỗi 23505 | PASS-local |
| Buổi đã kết thúc | Trigger `attendance_guard` chặn non-admin | PASS-local |
| Ngày nghỉ toàn bộ | Trigger `attendance_holiday_guard` (v12) chặn non-admin; admin được bỏ qua để phục hồi | PASS-local. LƯU Ý: admin quét vào ngày nghỉ không bị database chặn, chỉ web chặn |
| Học sinh không hợp lệ | Khóa ngoại student_id; nhưng KHÔNG kiểm `active`, lớp, ngày buổi ở tương lai ở database | FAIL so với yêu cầu "bảo vệ ở database" (T2) |
| Ghi nhận khi chưa xác nhận | Web chờ kết quả insert mới báo thành công | PASS (đọc code) |
| Nhiều thiết bị | Bảo đảm bởi khóa duy nhất; chưa thử thiết bị thật | PARTIAL |
## Chuyển lớp / xóa / sửa
| Thao tác | Hiện trạng | Trạng thái |
|---|---|---|
| Chuyển lớp và hoàn tác | RPC `apply_class_moves`, một giao dịch, sai một em thì cả đợt hoàn tác | PASS-local |
| Xóa buổi | RPC `delete_mass` một giao dịch | PASS-local |
| Xóa học sinh | RPC `delete_student` Admin, xóa kèm điểm danh; có khóa ngoại restrict ở bảng điểm | PASS-local (bảng điểm chặn xóa nếu còn điểm: cần xác nhận hành vi khi xóa học sinh đã có điểm) |
| Sửa buổi | Update đơn, trigger chống chuyển vào ngày nghỉ | PASS-local |
| Cập nhật điểm | Khóa lạc quan, bảng điểm khóa được | PASS-local |
| Lịch sử lớp | Không có bảng lịch sử lớp riêng (chỉ nhật ký audit_log ghi thay đổi) | PARTIAL |
## Ngày nghỉ (module đã có trong v12, không tạo thêm)
| Kiểm tra | Kết quả |
|---|---|
| Lỗi tải ngày nghỉ bị coi là "không có ngày nghỉ" (prompt yêu cầu xác minh) | **ĐÃ XÁC MINH CÒN TỒN TẠI**: `app.js` dòng 183-190, `loadHolidays()` đặt `holidays = []` khi lỗi và chỉ ghi console. Hậu quả: thống kê/báo cáo/cảnh báo tính buổi nghỉ như buổi thường; web vẫn cho quét (Editor vẫn bị database chặn, Admin thì không). Lỗi mức CAO, FAIL |
| Chồng kỳ nghỉ, trùng buổi có điểm danh, xóa/sửa kỳ nghỉ | PASS-local (cảnh báo + xác nhận, không xóa điểm danh) |
| Thống kê, cảnh báo vắng, báo cáo tháng loại ngày nghỉ | PASS-local (thống kê, vắng); báo cáo tháng chỉ kiểm bằng đọc code; Excel chưa kiểm riêng, PARTIAL |
| Sửa/xóa kỳ nghỉ rồi buổi tính lại | PASS-local (logic tính từ bảng holidays mỗi lần tải) |
