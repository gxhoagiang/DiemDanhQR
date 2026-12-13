# Quyết định kỹ thuật
1. Giữ mã học sinh HS0001 (chủ sở hữu quyết định; bỏ ý tưởng mã theo lớp DMN0001).
2. Dùng MỘT tài khoản chung cho ban điều hành, tài khoản riêng từng người để sau.
3. Không có bước build; web tĩnh trên GitHub Pages. Khóa duy nhất ở publishable key.
4. Thao tác nhiều bước dùng RPC `security invoker` để vẫn chịu RLS và đạt tính nguyên tử.
5. Ngày nghỉ: bảng `holidays`; buổi trùng ngày nghỉ bị loại bằng `isEligible`; điểm danh cũ KHÔNG tự xóa; Admin vượt chốt chặn để phục hồi được.
6. Phục hồi chỉ thêm, không ghi đè (an toàn hơn thay thế).
7. Không tách module JS vội (rủi ro hồi quy lớn hơn lợi ích hiện tại).
8. Dữ liệu thật của thiếu nhi không đưa vào repo công khai, không dùng để kiểm thử.
Lưu ý: prompt Phase 2 nói hệ thống "đã có" ngày nghỉ; thực tế module đó được tạo trong v12 theo prompt trước, và chưa deploy.
