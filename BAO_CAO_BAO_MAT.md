# Báo cáo kiểm toán bảo mật v11 (điểm danh QR, Giáo xứ Hòa Giang)

Phạm vi đã làm: kiểm tra quyền ở **tầng database** (không chỉ giao diện) bằng cách đóng vai từng loại tài khoản và gọi thẳng lệnh vào bảng và hàm. Chạy trên PostgreSQL 16 thử, mô phỏng Supabase (vai `anon`, `authenticated`, `auth.uid()`). **Chưa chạy trên Supabase thật.**

## Kết quả: 79 phép thử tấn công
Gồm: chưa đăng nhập; đăng nhập nhưng chưa có quyền; Chỉ xem; Được sửa cố làm việc của Admin; Admin cố sửa nhật ký, xóa lịch sử, sửa điểm khi bảng đã khóa; điểm danh trùng; điểm ngoài 0-10; cột 37; đổi mã học sinh; chuyển điểm sang học sinh khác; tự nâng quyền.

| | Trước (v10) | Sau (v11) |
|---|---|---|
| Phép thử đạt | 75/79 | 77/79 |
| Lỗ hổng thật | 2 | 0 |

(2 phép thử còn lại báo "không đạt" chỉ vì dữ liệu mẫu có sẵn nên bị báo trùng khóa chính, tức là chống trùng điểm danh và điểm hoạt động đúng.)

## Lỗ hổng đã phát hiện và xử lý (`nang_cap_5.sql`)
1. **Tài khoản "Được sửa" đổi được mã học sinh** bằng gọi trực tiếp database (làm hỏng thẻ QR đã phát). Đã chặn bằng trigger: mã và id không bao giờ đổi, kể cả Admin.
2. **Người chưa đăng nhập gọi được `my_role()`** và các hàm trigger có quyền PUBLIC. Không lộ dữ liệu, nhưng đã thu hồi quyền để đúng nguyên tắc tối thiểu.

## Đã đạt (không cần sửa)
- Mọi bảng bật RLS; `anon` không đọc/ghi được bảng nào.
- Tài khoản đã đăng ký nhưng chưa cấp quyền không thấy dữ liệu nào.
- Chỉ xem: không thấy điểm giáo lý, không sửa được gì.
- Được sửa: không xóa được học sinh/buổi, không sửa được nhật ký, không đổi SBD, không mở khóa bảng điểm, không tự nâng quyền.
- Nhật ký (`audit_log`) và lịch sử điểm: không ai sửa/xóa được kể cả Admin.
- Buổi đã kết thúc và bảng điểm đã khóa: chặn ở database, kể cả Admin với bảng điểm.
- Điểm danh trùng bị chặn (khóa chính mỗi em một lần mỗi buổi).
- Hàm quản trị chỉ Admin gọi được; mọi hàm `security definer` đặt `search_path` rỗng.
- Không có Service Role Key trong mã web (chỉ khóa `sb_publishable_`).

## Sao lưu và phục hồi (v11)
- Sao lưu theo nhóm: đầy đủ / học sinh / học sinh + buổi + điểm danh / học sinh + điểm giáo lý.
- File có sheet `ThongTin` ghi số dòng từng sheet. Khi phục hồi, nếu số dòng không khớp (file bị cắt hoặc sửa thiếu) web **từ chối** phục hồi.
- Phục hồi luôn hỏi xác nhận, chỉ **thêm phần còn thiếu**, không ghi đè (điểm khác thì giữ nguyên, bảng đã khóa thì bỏ qua), và hiện báo cáo kết quả.
- Không có mật khẩu trong file sao lưu (không bao giờ lấy ra được).
- Đây là sao lưu **dữ liệu**. Sao lưu **cấu trúc** database là các file `.sql` trong thư mục dự án (chạy theo thứ tự trong HUONG_DAN.md).

## Chưa làm / hạn chế (nói thẳng)
- Chưa thử trên Supabase thật, chưa thử mất kết nối database giữa chừng một thao tác hàng loạt (đã có xử lý lỗi và thử lại cho điểm, nhưng nhập học sinh hàng loạt là một lệnh insert nên hoặc thêm hết hoặc không thêm).
- Chưa giới hạn tần suất thao tác ở mức database (Supabase miễn phí chỉ giới hạn đăng nhập). 
- Chưa chia quyền theo từng lớp (đang dùng chung một tài khoản giáo xứ).
- Chưa mã hóa file sao lưu: hãy cất trên máy cá nhân.
- Nên tắt "Allow new users to sign up" trong Supabase và đổi các mật khẩu đã lộ.
- Dữ liệu trẻ em: tuân thủ Luật Bảo vệ dữ liệu cá nhân 91/2025/QH15, hỏi Cha/ban điều hành. Mình không phải luật sư.
