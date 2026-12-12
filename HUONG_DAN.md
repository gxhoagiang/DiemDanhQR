# Hướng dẫn cài đặt web Điểm danh đi lễ

## Hiểu nhanh
```
Điện thoại Admin ──> Trang web (GitHub Pages) ──> Supabase (đăng nhập + database SQL)
```
- **Supabase**: dịch vụ cho sẵn database SQL và đăng nhập. Giống thuê một cái tủ hồ sơ có khóa.
- **RLS (Row Level Security)**: luật khóa dữ liệu. Chỉ tài khoản Admin mở được.

| File | Việc nó làm |
|---|---|
| `index.html` | Khung các màn hình |
| `style.css` | Màu sắc, bố cục |
| `app.js` | Đăng nhập, quét, danh sách, học sinh |
| `config.js` | Địa chỉ và khóa Supabase của bạn |
| `supabase.sql` | Tạo bảng và luật khóa |

## Bước 1. Tạo dự án Supabase
Vào https://supabase.com, đăng ký, bấm **New project** (gói Free), đợi vài phút.

## Bước 2. Tạo bảng
Mở **SQL Editor**, dán **toàn bộ** `supabase.sql`, bấm **Run**. Chỉ chạy một lần.

- Đúng khi: báo `Success`, và **Table Editor** có 4 bảng `students`, `masses`, `attendance`, `admins`.
- Nếu báo `relation "students" already exists`: bạn đã tạo bảng thử trước đó. Nếu bảng đó chỉ có dữ liệu thử, chạy `drop table students;` (**xóa hẳn bảng và dữ liệu trong đó**), rồi chạy lại cả file.

Nếu bạn **đã chạy bản `supabase.sql` trước** (chưa có ngày sinh, giới tính): đừng chạy lại cả file, chỉ chạy `nang_cap.sql`. Lệnh này thêm 2 cột, không xóa dữ liệu.

## Bước 3. Tạo tài khoản Admin
1. **Authentication → Users → Add user → Create new user**. Nhập email, mật khẩu mạnh, bật **Auto Confirm User**.
2. Về **SQL Editor**, chạy (thay email của bạn):
```sql
insert into admins (user_id)
select id from auth.users where email = 'EMAIL_CUA_BAN';
```
Lệnh này tìm tài khoản theo email rồi ghi vào danh sách Admin. Đúng khi: `1 row` được thêm. Nếu `0 rows` là gõ sai email.

3. Trong phần cài đặt **Authentication**, tắt **Allow new users to sign up** để người lạ không tự đăng ký.

Thêm Admin khác: lặp lại mục 1 và 2.

## Bước 4. Điền config.js
Trong Supabase, lấy **Project URL** và khóa **Publishable** (nút **Connect** hoặc **Project Settings → API Keys**). Dán vào hai dòng trong `config.js`, giữ dấu ngoặc kép.

- Khóa publishable để công khai được, vì dữ liệu đã có RLS bảo vệ.
- **Tuyệt đối không** dán khóa `secret` / `service_role`, không đưa mật khẩu vào code.

## Bước 5. Chạy thử trên PC
Chép các file vào `D:\Programmer\Programmer\DEV\Projects\DiemDanhQR`, mở bằng VS Code, bấm chuột phải `index.html` → **Open with Live Server**. Đăng nhập, thêm một buổi lễ và một học sinh giả.

## Bước 6. Đưa lên điện thoại
Trong terminal Git Bash tại thư mục dự án:
```bash
git add index.html style.css app.js config.js supabase.sql nang_cap.sql HUONG_DAN.md
git commit -m "Web diem danh ban day du"
git push
```
- `git add`: chọn các file cần lưu. `git commit`: lưu một mốc. `git push`: đẩy lên GitHub.
- Đợi 2 phút, mở `https://gxhoagiang.github.io/DiemDanhQR/?v=10`.

File `tao-the.html` cũ không còn cần nữa.

## Cách dùng
1. **Học sinh**: nhập tên thánh, họ tên, ngày sinh, giới tính, lớp → web tự cấp mã `HS0001`... → in thẻ.
2. **Quét thẻ**: chọn buổi lễ → **Bật camera** → quét.
3. **Có mặt / Vắng**: xem và sửa tay khi em quên thẻ.

Thẻ `HS0001` in lúc trước sẽ ứng với em **đầu tiên** bạn thêm. Hãy in thẻ mới từ web cho chắc.

## Nhập nhiều học sinh từ Excel
1. Tab **Học sinh** → **Tải file mẫu** (`mau_hoc_sinh.xlsx`).
2. Xóa dòng mẫu, điền mỗi em một dòng. Giữ nguyên tên 5 cột. Ngày sinh gõ kiểu `20/03/2015`. Giới tính là `Nam` hoặc `Nữ`. Tên thánh được để trống.
3. **Chọn file đã điền**, đọc thông báo rồi bấm **OK**.
4. Dòng lỗi được liệt kê kèm số dòng. Sửa rồi nhập lại: em đã có (trùng họ tên và ngày sinh) sẽ được bỏ qua.

File chứa thông tin thật **không được** chép vào kho GitHub.

## Tính năng thêm
- **Sửa buổi / Xóa buổi**: ngay dưới ô chọn buổi lễ. Xóa buổi là mất luôn lượt điểm danh của buổi đó.
- **Xuất Excel**: tải file `.csv`, mở bằng Excel.
- **Nhập nhiều em**: tab Học sinh, dán 5 cột từ Excel.
- **Thống kê**: số buổi đi và vắng theo tháng. Em mới thêm giữa tháng vẫn bị tính vắng các buổi trước đó.
- **Sao lưu**: nút trong tab Thống kê, nên tải mỗi tháng cùng với danh sách học sinh.
- **Tiếng bíp**: bật sau khi bấm **Bật camera**. iPhone gạt im lặng thì có thể không nghe.

## Phân quyền
Chạy `phan_quyen.sql` **một lần** trong SQL Editor (sau `supabase.sql`).

| Cấp | Xem | Quét, thêm và sửa | Xóa buổi lễ, đổi quyền |
|---|---|---|---|
| Admin | Có | Có | Có |
| Được sửa | Có | Có | Không |
| Chỉ xem | Có | Không | Không |

Thêm người: tạo user ở **Authentication → Users → Add user**, rồi vào tab **Tài khoản** trên web chọn quyền.
Tài khoản **Chỉ xem** vẫn thấy được thông tin học sinh, nên chỉ cấp cho người phụ trách.

**Điểm danh chung hay theo lớp**: chọn ở ô **Điểm danh cho**.

## Thẻ học sinh
Thêm vào cuối `config.js` (thay bằng tên giáo xứ thật):
```js
const CARD_ORG = "GIÁO XỨ ...";
```
Khi in: chọn khổ **A4**, tỉ lệ **100%**, bật **Background graphics** (Đồ họa nền). In thử một tờ rồi quét trước khi in hết.

## Chuyển lớp cuối năm
Tab **Học sinh** → **+ Chuyển lớp cuối năm** (chỉ Admin thấy).
- **Chuyển một lớp**: chọn lớp cũ, gõ lớp mới.
- **Chuyển toàn bộ**: gõ lớp mới cho từng lớp, tick **Nghỉ** cho lớp tốt nghiệp, bấm một lần. Web tính từ danh sách hiện tại nên không bị trộn lớp.
- Mã QR và lịch sử điểm danh giữ nguyên. Nút **Hoàn tác** trả lại lần chuyển vừa rồi (còn hiệu lực đến khi đóng tab).
- Nên **sao lưu** (tab Thống kê) trước khi chuyển.
- Em tốt nghiệp (tick Nghỉ) giữ nguyên tên lớp cũ nhưng không còn bị tính vắng.

## Lỗi hay gặp
| Hiện tượng | Kiểm tra |
|---|---|
| "Chưa điền thông tin Supabase" | `config.js` ở bước 4 |
| "Sai email hoặc mật khẩu" | Tài khoản ở bước 3, đã Auto Confirm chưa |
| "Không phải Admin" | Lệnh `insert into admins` |
| Mọi thao tác đều lỗi | Dự án Supabase bị tạm dừng, hoặc chưa chạy `supabase.sql` |

## Lưu ý
- Đây là thông tin thiếu nhi: chỉ lưu thứ cần thiết, chỉ cấp Admin cho người phụ trách.
- Bản Free tạm dừng sau 1 tuần ít dùng: mở web thử trước giờ lễ.
- Cần có mạng khi điểm danh.

## CHECKPOINT
1. Thêm 2 học sinh giả, quét 1 em. Tab **Vắng** hiện ai?
2. Đổi màu `--main` trong `style.css`.
3. Đăng xuất rồi tải lại trang. Bạn thấy gì?

## Nâng cấp v8 (lịch cả năm, TL/GL, báo cáo tháng)

**Bước 1 - chạy SQL một lần:** mở file `nang_cap_2.sql`, chép toàn bộ vào Supabase > SQL Editor > Run. Chạy lại cũng không hỏng. Phải chạy TRƯỚC khi đưa web mới lên, vì web mới ghi thêm cột "người quét", "ghi chú", "loại buổi".

**Bước 2 - chép file mới vào thư mục dự án** (không đè `config.js`), rồi `git add .`, `git commit -m "v8"`, `git push`.

Cái mới:
- **Loại buổi:** mỗi buổi là Thánh lễ (TL) hoặc Giáo lý (GL). Mỗi Chủ nhật tạo 2 buổi cùng ngày, khác tên. Buổi cũ có chữ "giáo lý" trong tên được SQL tự xếp vào GL.
- **Nhập lịch cả năm:** ô "+ Nhập lịch cả năm từ Excel" trong khung buổi lễ. File 3 cột Ngày, Tên buổi, Loại. Có nút tải file mẫu.
- **Buổi hôm nay tự được chọn** khi mở web. Buổi sắp tới nằm riêng nhóm "Sắp tới" và chưa điểm danh được. Buổi sắp tới và buổi hôm nay chưa kết thúc không bị tính là vắng.
- **Tên người quét:** gõ một lần, máy nhớ. Ghi kèm mỗi lượt điểm danh (chỉ người được sửa mới thấy).
- **Điểm danh tay** có hỏi lý do: quên thẻ, mất thẻ, thẻ hỏng, khác.
- **Cảnh báo vắng liên tiếp** (mặc định 3 buổi, chỉnh được) ở đầu tab Thống kê, theo lớp và loại buổi đang chọn.
- **Tìm không dấu:** gõ "nguyen van an" vẫn ra "Nguyễn Văn Ân".
- **Báo cáo tháng theo mẫu bản thông báo** (tab Thống kê): cột Mã HS, Tên Thánh - Họ Và Tên, Tuần 1 đến Tuần 5, mỗi tuần có TL và GL. Có mặt ✓, vắng X, ô trống là chưa diễn ra hoặc tuần đó không có buổi. Chọn tháng và lớp rồi bấm "Xuất Excel báo cáo tháng" (chọn "Tất cả các lớp" thì mỗi lớp một sheet) hoặc "In báo cáo A4" (mỗi lớp một trang, có chỗ ký tên). Tuần tính từ thứ Hai đến Chủ nhật.
