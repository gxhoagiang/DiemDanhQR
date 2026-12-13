# Lỗi và rủi ro (đã xác minh bằng đọc code hoặc chạy thử; mức: Cao/TB/Thấp)

| ID | Mức | Vấn đề | Bằng chứng | Trạng thái |
|---|---|---|---|---|
| T1 | Cao | Mã QR = mã học sinh (HS0001), tuần tự, đoán được; không có cách vô hiệu hóa riêng một thẻ bị mất (chỉ ngưng sinh hoạt) | supabase.sql, onScan() | Đã xử lý v14 theo phương án A (vô hiệu hóa từng thẻ); mã HS vẫn đoán được |
| T2 | Cao | Server chưa kiểm: học sinh còn sinh hoạt (`active`), đúng lớp đang chọn, ngày buổi không ở tương lai. Các kiểm tra này chỉ ở trình duyệt | Đã sửa v14 (database kiểm active, buổi tương lai, ngày nghỉ, thẻ QR); lớp chọn vẫn chỉ ở web |
| T3 | Cao | Mất mạng/database chậm: báo "Chưa lưu được", không có hàng đợi thử lại; không có hiển thị đang gửi/timeout rõ | markPresent | Chưa sửa |
| T4 | TB | Phiên hết hạn: không có `onAuthStateChange`; thao tác ghi sẽ báo lỗi thô | grep app.js | Chưa sửa |
| T5 | TB | Tài khoản bị khóa/xóa trong lúc đang dùng vẫn thao tác được đến khi token hết hạn (hành vi Supabase) | Chưa kiểm chứng | Cần thử trên Supabase thật |
| T6 | TB | Sao lưu là file Excel thủ công, không có băm/chữ ký; kiểm toàn vẹn chỉ là đếm dòng | backup code | Chấp nhận được, ghi rõ giới hạn |
| T7 | TB | Backup/audit_log chứa email nhân sự và tên thiếu nhi; không mã hóa | backup code | Cần quy trình giữ file |
| T8 | TB | `app.js` 2449 dòng một file, biến toàn cục; khó bảo trì | Đếm dòng | Chưa tách (rủi ro khi tách vội) |
| T9 | TB | Tải toàn bộ học sinh/buổi mỗi lần đổi tab; chưa kiểm ở 500+ em | loadStudents | Chưa đo |
| T10 | Thấp | Báo cáo tháng chưa hiển thị chữ "NGHỈ" trong cột tuần chỉ có ngày nghỉ (hiện chỉ bỏ buổi nghỉ) | v12 | Còn thiếu |
| T11 | Thấp | Số điểm danh trong cảnh báo kỳ nghỉ chưa thử với Supabase thật | v12 | Chưa kiểm chứng |
| T12 | Thấp | CDN bên ngoài (thư viện) không có kiểm tra SRI | index.html | Chưa sửa |
| T15 | Cao | `loadHolidays()` coi lỗi tải là không có ngày nghỉ (app.js 183-190) | Đọc code, xem DATA-INTEGRITY-AUDIT | Đã sửa v13 (PASS-local) |
| T16 | Cao | Backup lịch sử điểm/nhật ký: lỗi bị nuốt, giới hạn 5000/2000 dòng im lặng, thiếu app_settings | Xem BACKUP-RECOVERY-AUDIT | Đã sửa v13 (PASS-local); lịch sử/nhật ký vẫn không phục hồi |
| T17 | TB | Admin quét/tạo buổi vào ngày nghỉ không bị database chặn (chỉ web) | Đã sửa v14 (Admin cũng bị chặn, trừ phục hồi) |
| T13 | Đã sửa | Xóa buổi / chuyển lớp / phục hồi không nguyên tử | v12 (RPC) | PASS-local |
| T14 | Đã sửa | Editor đổi được mã học sinh; anon gọi được my_role | v11 | PASS-local |

Không có dữ liệu thật để kiểm: nhiều thiết bị cùng quét chỉ được bảo đảm bởi khóa duy nhất (mass_id, student_id) và đã thử bằng chèn trùng ở mức SQL.
