# BACKUP-RECOVERY-AUDIT (BƯỚC 1; xác minh từ code và schema thực tế)
Sao lưu chạy trong trình duyệt, xuất .xlsx; phiên bản sao lưu "2"; sheet `ThongTin` có phiên bản, loại, thời điểm, số dòng từng sheet.

| Dữ liệu | Có trong backup? | Phục hồi? | Ghi chú |
|---|---|---|---|
| Học sinh (gồm Khu, ngày sinh chữ) | Có (HocSinh) | Có | thêm theo mã, không ghi đè |
| Lớp/khối | Chỉ là cột lớp của học sinh (không có bảng lớp riêng) | Theo học sinh | đúng thiết kế |
| Buổi + điểm danh | Có (Buoi, DiemDanh) | Có, một giao dịch (v12) | |
| Điểm giáo lý + bảng điểm | Có (BangDiem, DiemChiTiet) | Có (ô thiếu; ô khác giữ nguyên; bảng khóa bỏ qua) | |
| Lịch sử sửa điểm | Có, tối đa 5000 dòng mới nhất | KHÔNG | cắt bớt im lặng |
| Ngày nghỉ | Có (NgayNghi) trong loại có điểm danh/đầy đủ | Có (thêm kỳ chưa có; kỳ chồng bị bỏ qua và báo) | |
| Cấu hình `app_settings` | KHÔNG | KHÔNG | thiếu |
| Nhật ký audit_log | Có, tối đa 2000 dòng mới nhất | KHÔNG | cắt bớt im lặng; nhật ký tự ghi lại không phục hồi được |
| Tài khoản | Chỉ email và quyền (không mật khẩu) | KHÔNG | đúng chủ ý |
| Trạng thái hoàn thành | KHÔNG có dấu "đã xong" riêng; kiểm bằng số dòng | | |
| Phiên bản schema | KHÔNG ghi | | |

Vấn đề đã xác minh:
- B1 (Cao): `.catch(() => [])` ở lịch sử điểm và nhật ký: nếu truy vấn lỗi, file vẫn tạo, `ThongTin` ghi 0 dòng, không báo thiếu. Số dòng khớp nên kiểm toàn vẹn không phát hiện được.
- B2 (TB): giới hạn 2000/5000 dòng cắt bớt mà không cảnh báo.
- B3 (TB): `app_settings` và phiên bản schema chưa được sao lưu.
- B4 (TB): kiểm toàn vẹn chỉ đếm dòng, không băm; sửa nội dung ô không bị phát hiện.
- B5 (TB): phục hồi không tạo bản sao lưu tự động ngay trước khi chạy (chỉ nhắc người dùng).
- B6 (Thấp): phục hồi chỉ thêm, không có chế độ khôi phục sau xóa nhầm quy mô lớn ngoài cách này (đã đủ cho đa số tình huống).
- B7: chưa kiểm khóa ngoại khi phục hồi vào Supabase thật; cục bộ: học sinh trước, buổi, điểm danh sau (đã thử, mã lạ bị bỏ qua và đếm).

Thử nghiệm đã có (dữ liệu giả, cục bộ): sao lưu theo nhóm đúng sheet và số dòng; phục hồi điểm bằng bản gốc; chạy lần hai thêm 0; file bị cắt bị từ chối; `restore_core` một giao dịch (lỗi giữa chừng không thêm gì). Chưa đối chiếu nhật ký/lịch sử điểm sau phục hồi (vì không phục hồi được). Phục hồi trên Supabase thật: BLOCKED.
