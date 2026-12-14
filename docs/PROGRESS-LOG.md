# Nhật ký tiến độ (chỉ ghi việc đã làm thật)
- v8: lịch cả năm, TL/GL, báo cáo tháng.
- v9: ngày sinh hoạt, kết thúc buổi, nhật ký, sao lưu/phục hồi.
- v10: điểm giáo lý, Admin xóa học sinh.
- v11: kiểm toán bảo mật (79 phép thử), vá 2 lỗ hổng, sao lưu theo nhóm, cột Khu, ngày sinh chưa đủ.
- v12 (chưa deploy): ngày nghỉ, RPC nguyên tử, phục hồi một giao dịch, chuyên cần %.
- Phase 2, Giai đoạn 1 (Audit): hoàn thành tài liệu. Chưa sửa code/database trong giai đoạn này.
- Chờ: người dùng xác nhận kế hoạch và triển khai v12 thật.
- Prompt "Data Safety & Security 3.0", BƯỚC 1 (Audit): hoàn thành SECURITY-AUDIT, DATA-INTEGRITY-AUDIT, BACKUP-RECOVERY-AUDIT; xác minh lỗi loadHolidays còn tồn tại. Chưa sửa code/database. Chờ xác nhận phạm vi.
- v13 (chưa deploy): sửa T15 (trạng thái ngày nghỉ), T16/B1-B5 (sao lưu 3.0, phục hồi kiểm tra + tự sao lưu). Không SQL mới. Test: e2v.py + hồi quy e2e9/e2r/e2d/e2h.
