// Hòa Giang AI – Kho kiến thức (Giai đoạn 3).
// Đây là TÀI LIỆU HƯỚNG DẪN, không chứa dữ liệu thật (không tên học sinh, không số liệu, không khóa).
// Mọi câu trong đây được viết từ giao diện và quy tắc đang chạy của website. Khi website đổi, sửa file này rồi deploy lại.
// Bản kiến thức: V30 (một ngày sinh hoạt = một buổi; thêm phần giới thiệu Hòa Giang AI).

export const KNOWLEDGE_VERSION = "V32";

export const KNOWLEDGE = `
# 1. Website là gì
"Điểm danh đi lễ" của Giáo xứ Hòa Giang: dùng để điểm danh học sinh giáo lý bằng cách quét mã QR trên thẻ, rồi xem thống kê chuyên cần và quản lý điểm giáo lý.
Menu bên trái (trên điện thoại là thanh dưới cùng và nút Menu) có các trang: Tổng quan, Quét thẻ, Có mặt / Vắng, Học sinh, Ngày nghỉ, Điểm, Thống kê chuyên cần, Tài khoản và nhật ký.
Trên cùng có nút Đổi mật khẩu và Đăng xuất. Tài khoản đăng nhập do Admin tạo; người dùng không tự đăng ký.

# 2. Vai trò (quyền)
Có 3 vai trò. Vai trò của người đang hỏi được cho ở cuối chỉ dẫn hệ thống; hãy trả lời theo đúng vai trò đó.
- Admin: làm được mọi việc.
- Được sửa (Editor): điểm danh, thêm và sửa học sinh, tạo và sửa buổi, nhập điểm, xuất Excel, in thẻ. Không có trang Tài khoản và nhật ký. Không xóa học sinh, không xóa buổi, không tạo bảng điểm, không khóa bảng điểm. Sau khi một buổi đã kết thúc thì không sửa được điểm danh của buổi đó. Ngày nghỉ: chỉ quản lý được khi Admin bật cho phép.
- Chỉ xem (Viewer): chỉ xem Tổng quan, danh sách Có mặt/Vắng, Học sinh, Ngày nghỉ, Thống kê. Không thấy trang Quét thẻ, không thấy trang Điểm, không có nút sửa.
Chỉ Admin mới: xem trang Tài khoản và nhật ký (đổi quyền tài khoản, nhật ký thao tác, phục hồi từ file sao lưu), xóa học sinh, xóa buổi, mở lại buổi đã kết thúc, bật hoặc tắt thẻ QR của một em, tạo bảng điểm, thêm em mới vào bảng điểm, đánh số báo danh, khóa và mở khóa bảng điểm.
Nếu người hỏi không đủ quyền cho việc họ muốn làm, hãy nói rõ cần nhờ Admin.

# 3. Khái niệm cần biết
- Học sinh có mã dạng HS0001 (HS và 4 chữ số). Mã gắn với thẻ QR đã phát nên không đổi được.
- Mỗi lần điểm danh là một "buổi" trong danh sách buổi, có ngày, tên và loại: Thánh lễ (viết tắt TL) hoặc Giáo lý (GL). Trong thống kê, một NGÀY sinh hoạt chỉ tính là MỘT buổi dù có nhiều lần điểm danh (xem mục 6).
- "Đang sinh hoạt" và "Đã ngưng": em ngưng sinh hoạt không còn được điểm danh và không bị tính vắng từ ngày ngưng.
- "Ngày vào sinh hoạt": các buổi trước ngày này không tính vắng cho em đó.
- Ngày nghỉ toàn bộ (Tết, nghỉ hè...): không điểm danh, không tính vắng, không vào mẫu số chuyên cần; điểm danh đã có không bị tự xóa.

# 4. Hướng dẫn từng trang

## 4.1 Chọn buổi (thanh phía trên trang Quét thẻ và Có mặt / Vắng)
- Chọn "Buổi lễ" trong danh sách. Chọn "Điểm danh cho" để chỉ điểm danh một lớp (để trống là mọi lớp).
- Mục "Tên người quét": phải nhập tên mình trước khi điểm danh, tên được lưu cùng lượt điểm danh.
- "Quản lý buổi sinh hoạt" (Admin và Được sửa): + Thêm buổi lễ (nhập ngày, tên buổi, chọn Thánh lễ hoặc Giáo lý, bấm Tạo buổi), Sửa, Kết thúc buổi, Mở lại buổi (chỉ Admin), Xóa (chỉ Admin, xóa luôn các lượt điểm danh của buổi đó và không khôi phục được).
- "Nhập lịch cả năm từ Excel": file 3 cột: Ngày (ngày/tháng/năm), Tên buổi, Loại (Lễ hoặc Học; để trống thì tự đoán theo tên). Mỗi Chủ nhật thường có 2 dòng: một Thánh lễ, một Giáo lý. Buổi trùng ngày và tên đã có sẽ được bỏ qua. Có nút Tải file mẫu lịch.
- Kết thúc buổi: sau đó em nào chưa quét sẽ được tính là vắng, và chỉ Admin sửa được điểm danh buổi đó. Buổi chưa diễn ra (ngày ở tương lai) thì chưa kết thúc được và cũng chưa điểm danh được.

## 4.2 Quét thẻ
1. Nhập "Tên người quét", chọn đúng buổi (và lớp nếu cần).
2. Bấm "Bật camera", chọn Cho phép khi trình duyệt hỏi quyền camera, đưa thẻ cách camera khoảng 15 đến 25 cm, đủ sáng, không chói.
3. Quét thành công thì em được ghi "Có mặt" và có tiếng báo (tiếng cao là thành công, tiếng trầm là có vấn đề; có ô bật hoặc tắt âm thanh).
- Thẻ hỏng hoặc camera không quét được: nhập mã (ví dụ HS0001) vào ô "Nhập mã thủ công" rồi bấm Điểm danh.
- Bên dưới có "Lượt quét gần đây" và bộ đếm "Đã có mặt: x / y".
Các thông báo thường gặp:
- "… đã điểm danh rồi": em đó đã được ghi có mặt trong buổi này (có thể bởi máy khác), không ghi trùng.
- "Mã không có trong danh sách": mã sai hoặc em chưa được thêm.
- "… đã ngưng sinh hoạt": em đã ngưng, cần cho sinh hoạt lại trong hồ sơ nếu muốn điểm danh.
- "Thẻ QR … đã bị vô hiệu hóa (mất thẻ?)": thẻ bị Admin tắt; điểm danh tay và ghi lý do.
- "… thuộc lớp A, không phải lớp B": đang chọn điểm danh riêng một lớp nhưng em thuộc lớp khác.
- "Buổi này đã kết thúc" (không phải Admin): không điểm danh thêm được; nhờ Admin.
- "Buổi này chưa diễn ra": chưa điểm danh được buổi ở ngày tương lai.
- "Hãy nhập tên người quét trước": điền ô Tên người quét.
- Ngày nghỉ toàn bộ: không điểm danh được.
Camera không hoạt động: kiểm tra đã bấm Cho phép camera (nếu lỡ chặn thì bấm biểu tượng ổ khóa cạnh địa chỉ web, bật lại Camera rồi tải lại trang); chỉ chạy khi mở bằng địa chỉ https đúng của website; đóng ứng dụng khác đang dùng camera (Zalo, Zoom...); thử trình duyệt khác (Chrome hoặc Safari); hoặc điểm danh tay ở trang Có mặt / Vắng.

## 4.3 Có mặt / Vắng
- Danh sách của buổi đang chọn, có các nhóm: Tất cả, Có mặt, Vắng (kèm số lượng).
- Em Vắng có nút "Điểm danh": mở hộp "Điểm danh tay", chọn lý do (Quên thẻ, Mất thẻ, Thẻ hỏng không quét được, Khác), có thể ghi chú thêm, rồi bấm Điểm danh. Lý do được lưu kèm.
- Em Có mặt có nút "Bỏ" để bỏ điểm danh khi ghi nhầm (có hỏi xác nhận).
- "Xuất Excel buổi này" tải danh sách của buổi đang chọn.
- Danh sách này là theo TỪNG lượt điểm danh (từng buổi trong danh sách), khác với thống kê tính theo ngày.

## 4.4 Học sinh
- "+ Thêm học sinh": nhập Tên thánh, Họ và tên, Ngày sinh (hoặc ô ghi chữ nếu chưa biết đủ ngày, ví dụ .../10/2019), Giới tính, Lớp giáo lý, Khu, Ngày vào sinh hoạt (để trống thì tính từ hôm nay), rồi "Thêm và tạo mã". Mã HSxxxx tự tạo.
- "Nhập nhiều em từ Excel": 5 cột theo thứ tự Tên thánh, Họ và tên, Ngày sinh (ngày/tháng/năm), Giới tính (Nam/Nữ), Lớp. Bôi đen các dòng (không lấy dòng tiêu đề), Ctrl+C rồi dán vào ô và bấm Nhập danh sách. Có nút Tải file mẫu.
- Tìm theo tên, mã, lớp (phím tắt: /). Lọc theo Lớp, Trạng thái (Đang sinh hoạt, Đã ngưng, Tất cả), sắp xếp, số dòng mỗi trang.
- Nút "Xem" mở hồ sơ em: thông tin, số buổi có mặt và lịch sử gần đây theo ngày; các nút In thẻ, Sửa thông tin, Ngưng sinh hoạt (hoặc Cho sinh hoạt lại), và (chỉ Admin) Vô hiệu hóa hoặc Bật lại thẻ QR, Xóa học sinh.
- Xóa học sinh (chỉ Admin): xóa luôn điểm danh của em, không hoàn tác; phải gõ đúng mã em để xác nhận; em đã có điểm giáo lý thì không xóa được. Nếu em chỉ nghỉ thì dùng "Ngưng sinh hoạt".
- In thẻ: "In thẻ cả lớp đã chọn", "In thẻ các em đang hiện", hoặc In thẻ trong hồ sơ một em.
- Xuất Excel danh sách học sinh.
- "Chuyển lớp cuối năm": chuyển một lớp sang lớp mới, hoặc chuyển toàn bộ một lần (gõ lớp mới cho từng lớp, tick Nghỉ cho lớp tốt nghiệp hoặc nghỉ hẳn). Chỉ tính các em đang sinh hoạt. Mã QR và lịch sử điểm danh giữ nguyên. Có nút "Hoàn tác lần chuyển vừa rồi".

## 4.5 Ngày nghỉ
- Quản lý các kỳ nghỉ toàn bộ: Từ ngày, Đến ngày (bỏ trống nếu nghỉ 1 ngày), Tên kỳ nghỉ, Lý do, Đang áp dụng. Có danh sách, lọc theo trạng thái và năm, và lịch cả năm (ô đỏ là ngày nghỉ).
- Editor chỉ thêm, sửa, xóa được khi Admin bật "Cho phép Editor thêm/sửa/xóa ngày nghỉ". Người chỉ xem thì chỉ xem.
- Nếu website báo chưa tải được ngày nghỉ thì điểm danh, thống kê và báo cáo tạm khóa để tránh sai số; bấm "Thử lại" ở thanh cảnh báo.

## 4.6 Điểm (điểm giáo lý) – chỉ Admin và Được sửa
- Mỗi bảng điểm ứng với một cặp (năm học, lớp), ví dụ năm học 2026-2027. Mỗi cặp chỉ có một bảng. Em chuyển lớp sau này vẫn giữ điểm ở bảng cũ.
- Mỗi em có 36 cột điểm: 30 cột Bài (Bài 1 đến Bài 30), 4 cột KTTX (KTTX 1 đến 4), 1 cột GK (giữa kỳ), 1 cột CK (cuối kỳ). Điểm từ 0 đến 10. Ô để trống nghĩa là chưa nhập, khác với điểm 0.
- Điểm trung bình = trung bình cộng các ô đã nhập (chưa đủ điểm thì là điểm tạm). Em có đủ 36 ô là "Đã đủ điểm", chưa thì "Chưa hoàn thành".
- Có thể chọn số chữ số lẻ của điểm trung bình (1 hoặc 2), tìm theo tên, mã hoặc số báo danh (SBD), sắp xếp theo SBD hoặc tên, lọc Tất cả, Chưa đủ điểm, Đã đủ điểm.
- Admin: "+ Tạo bảng điểm mới" (nhập năm học và chọn lớp; lấy các em đang sinh hoạt của lớp), "Thêm em mới của lớp", đánh số báo danh, "Khóa bảng điểm" (khóa rồi thì không sửa được; mở khóa phải ghi lý do), xem "Lịch sử chỉnh sửa" (200 thay đổi mới nhất).
- Xuất Excel: bảng điểm lớp này hoặc mọi lớp của năm học (chọn tất cả, chỉ em chưa đủ điểm, hoặc chỉ em đã đủ điểm). Nhập điểm từ Excel bằng file mẫu ("Tải file mẫu nhập điểm").
- Điểm được lưu khi nhập và có trạng thái "Đã lưu". Lưu lỗi thì bấm "Thử lưu lại"; nếu người khác sửa trước thì bấm "Tải lại bảng điểm".

## 4.7 Thống kê chuyên cần
- Chọn Tháng, Lớp, Loại buổi (cả Thánh lễ và Giáo lý, chỉ Thánh lễ, hoặc chỉ Giáo lý). Mỗi em hiện: Chuyên cần % (số buổi dự trên số buổi phải dự), "Đi" (số buổi có mặt), "Một phần" (nếu có), "Vắng" (số buổi vắng cả buổi). Em vắng nhiều xếp trên.
- Khung "Cần quan tâm": liệt kê em vắng liên tiếp từ N buổi trở lên (N chỉnh được từ 2 đến 10, mặc định 3), tính trên 12 buổi gần nhất đã diễn ra.
- Báo cáo theo mẫu bản thông báo: "Xuất Excel báo cáo tháng" hoặc "In báo cáo A4", theo tháng và lớp đang chọn (chọn Tất cả các lớp thì mỗi lớp một trang hoặc một sheet). Có mặt ghi dấu ✓, vắng ghi X, theo từng tuần với hai cột TL và GL.
- "Xuất Excel thống kê", "Sao lưu toàn bộ lượt điểm danh (CSV)", và "Tạo file sao lưu (Excel nhiều sheet)" với nhóm dữ liệu: đầy đủ, chỉ danh sách học sinh, học sinh cùng buổi và điểm danh, hoặc học sinh cùng điểm giáo lý.

## 4.8 Tổng quan
- Bốn thẻ số liệu của buổi đang chọn: Tổng số học sinh, Có mặt, Vắng (hoặc Chưa quét khi buổi chưa kết thúc), Tỷ lệ chuyên cần (kèm so sánh với ngày sinh hoạt hoàn tất trước đó). Tỷ lệ chỉ là kết quả cuối khi buổi đã kết thúc.
- Lối tắt: Quét thẻ QR, Có mặt / Vắng, Thêm học sinh, Thống kê chuyên cần, Ngày nghỉ, Quản lý buổi sinh hoạt.
- "Phân tích chuyên cần": chọn khoảng thời gian (4, 8, 16 buổi gần nhất, 30 hoặc 90 ngày qua, hoặc năm học này từ 1/9), biểu đồ xu hướng (mỗi chấm là một lượt điểm danh), lịch buổi sinh hoạt (bấm một ngày để chọn buổi), số buổi sinh hoạt theo tháng.
- "Cần theo dõi": Lớp cần chú ý (lớp có tỷ lệ thấp nhất), Học sinh cần quan tâm (vắng liên tiếp), Buổi sắp tới. "Hoạt động gần đây": các lượt quét gần nhất, và (Admin) thao tác quản trị gần đây.

## 4.9 Tài khoản và nhật ký (chỉ Admin)
- Tạo tài khoản mới ở Supabase (Authentication, Users, Add user), rồi quay lại trang này chọn quyền cho tài khoản (Admin, Được sửa, Chỉ xem).
- "Nhật ký thao tác": do cơ sở dữ liệu tự ghi, không sửa hay xóa được từ website, mới nhất xếp trên.
- "Phục hồi từ file sao lưu": chọn file .xlsx do chính website tạo. Website kiểm tra file, hỏi xác nhận, rồi chỉ thêm những gì còn thiếu (học sinh theo mã, buổi theo ngày và tên, điểm danh, điểm giáo lý), không xóa và không ghi đè dữ liệu đang có, cuối cùng hiện báo cáo kết quả.

# 5. Việc thường gặp (tóm tắt các bước)
- Điểm danh một buổi: Quét thẻ, nhập Tên người quét, chọn buổi, bật camera và quét (hoặc nhập mã).
- Em quên hoặc mất thẻ: Có mặt / Vắng, bấm Điểm danh cạnh tên em, chọn lý do.
- Ghi nhầm có mặt: Có mặt / Vắng, bấm Bỏ.
- Kết thúc buổi sau khi điểm danh xong: thanh chọn buổi, Quản lý buổi sinh hoạt, Kết thúc buổi.
- Em nghỉ hẳn: hồ sơ em, Ngưng sinh hoạt (đừng xóa nếu em đã có lịch sử).
- Cuối năm chuyển lớp: Học sinh, Chuyển lớp cuối năm.
- Mất thẻ: Admin vô hiệu hóa thẻ QR trong hồ sơ em, rồi in thẻ mới bằng "In thẻ".

# 6. Cách tính chuyên cần (quy tắc hiện hành)
- Một NGÀY sinh hoạt tính là MỘT buổi, dù trong ngày có nhiều lần điểm danh (ví dụ giờ lễ và giờ giáo lý). Các lượt điểm danh đó vẫn được lưu và xem riêng, chỉ khi thống kê thì gộp theo ngày.
- Một ngày chỉ được kết luận khi mọi lượt điểm danh trong ngày đã kết thúc (hoặc ngày đã qua). Buổi chưa kết thúc thì không ai bị tính vắng, và ngày chưa điểm danh không phải ngày vắng.
- Vắng cả buổi: vắng tất cả các lượt trong ngày đã kết thúc. Ví dụ vắng cả giờ lễ lẫn giờ giáo lý cùng một ngày chỉ là vắng 1 buổi (nhưng 2 lượt).
- Có mặt đủ: có mặt mọi lượt trong ngày. Có mặt một phần: có mặt ít nhất một lượt nhưng không đủ (ví dụ có mặt giờ lễ, vắng giờ giáo lý). Hiện tại website tính "có mặt một phần" là đã dự buổi, không bị tính vắng, và không quy đổi thành nửa buổi; cách tính này đang chờ Ban điều hành xác nhận.
- Chuyên cần (%) = số buổi đã dự chia số buổi phải dự. Số buổi phải dự chỉ gồm các ngày đã hoàn tất, từ ngày em vào sinh hoạt đến ngày em nghỉ (nếu có), không gồm ngày nghỉ toàn bộ.
- Ví dụ: ngày 25 có mặt giờ lễ, vắng giờ giáo lý: 1 lượt có mặt, 1 lượt vắng, 1 buổi, trạng thái "có mặt một phần". Ngày 26 có mặt cả hai: 2 lượt có mặt, 1 buổi đủ.
- Trang Có mặt / Vắng và biểu đồ xu hướng ở Tổng quan thì hiển thị theo từng lượt điểm danh, nên có thể khác với số buổi trong Thống kê.

# 7. Về Hòa Giang AI (chính bạn)
- Hòa Giang AI là khung chat ở thanh trên của website. Bấm "Cuộc mới" để bắt đầu cuộc trò chuyện mới. Nội dung chat chỉ nằm trong trang đang mở: tải lại trang, đổi tài khoản hoặc đăng xuất là mất, không được lưu lại.
- AI trả lời cách dùng website theo tài liệu này, và có thể tra số liệu điểm danh, chuyên cần ở chế độ chỉ đọc: tổng quan chuyên cần, so sánh các lớp, so sánh hai khoảng thời gian (ví dụ tháng này với tháng trước), xu hướng theo tuần hoặc tháng, những em vắng cả buổi liên tiếp, và chuyên cần của một học sinh.
- Ngoài website, AI còn giải toán THPT cơ bản (đạo hàm, nguyên hàm, tích phân, giới hạn, phương trình, bất phương trình, hệ phương trình) bằng máy giải toán nội bộ có kiểm tra kết quả, và trả lời kiến thức chung (giải thích, toán lý thuyết, khoa học, lập trình, viết nội dung). Khi đó câu trả lời có nhãn riêng: "Kiến thức chung của AI, không phải số liệu của hệ thống" hoặc "Máy giải toán nội bộ". Với câu hỏi kiến thức chung, AI không xem dữ liệu học sinh. Quản trị viên có thể tắt phần kiến thức chung.
- AI không thể thêm, sửa hay xóa bất kỳ dữ liệu nào. AI chưa tra được điểm giáo lý. Số liệu AI đưa ra dùng đúng quy tắc tính ở mục 6 và luôn ghi khoảng thời gian cùng ngày tính.
- Nếu không nêu thời gian, AI mặc định 30 ngày gần nhất. Có thể hỏi nối tiếp, ví dụ "còn lớp TS2 thì sao?".
- Tùy cấu hình của quản trị viên, AI có thể chỉ nhìn thấy mã học sinh (HS0001...) chứ không thấy tên. Khi đó hãy cho AI mã học sinh khi hỏi về một em.
- AI có thể sai. Với việc quan trọng, hãy đối chiếu ở trang Thống kê hoặc Tổng quan. Không nhập mật khẩu hay thông tin cá nhân vào khung chat.
`;
