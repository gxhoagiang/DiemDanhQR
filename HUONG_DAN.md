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

## Nâng cấp v9 (ngày sinh hoạt, kết thúc buổi, nhật ký, sao lưu và phục hồi)

### Thứ tự các file SQL (máy mới chạy lần lượt, máy đang dùng chỉ chạy file còn thiếu)
| Thứ tự | File | Việc |
|---|---|---|
| 1 | `supabase.sql` | Tạo bảng và khóa. Chỉ chạy một lần |
| 2 | `nang_cap.sql` | Thêm ngày sinh, giới tính (chỉ khi dùng bản supabase.sql rất cũ) |
| 3 | `phan_quyen.sql` | 3 cấp tài khoản |
| 4 | `nang_cap_2.sql` | v8: loại buổi TL/GL, người quét, ghi chú |
| 5 | `nang_cap_3.sql` | v9: ngày vào/nghỉ, kết thúc buổi, nhật ký |
| - | `hoan_tac_nang_cap_3.sql` | Chỉ khi cần quay lại trước v9 |
| 6 | `nang_cap_4.sql` | v10: bảng điểm giáo lý, xóa học sinh (Admin) |
| - | `hoan_tac_nang_cap_4.sql` | Chỉ khi cần bỏ phần điểm (XÓA HẾT điểm đã nhập) |
| 7 | `nang_cap_5.sql` | v11: vá bảo mật, thêm cột Khu và ngày sinh chưa đủ |
| 8 | `nang_cap_6.sql` | v12: ngày nghỉ, quyền Editor, xóa buổi/chuyển lớp/phục hồi theo giao dịch |
| 9 | `nang_cap_7.sql` | v14: database tự kiểm khi điểm danh, vô hiệu hóa thẻ QR |
| - | `hoan_tac_nang_cap_7.sql` | Chỉ khi cần quay lại trước v14 (không xóa dữ liệu) |
| 10 | `nang_cap_8.sql` | Thu hồi quyền thừa của tài khoản đăng nhập (chỉ khi người quản lý duyệt) |
| - | `hoan_tac_nang_cap_8.sql` | Trả lại đúng 12 quyền ban đầu nếu cần (bản 2) |
| (đề xuất, chờ duyệt) | `nang_cap_10.sql` | Chỉ Admin được xóa điểm giáo lý (Editor vẫn xem/thêm/sửa); đi kèm bản web v15 |
| - | `hoan_tac_nang_cap_10.sql` | Trả lại policy cũ |
| (đề xuất) | `nang_cap_9.sql` | CHƯA DUYỆT: thu hẹp quyền mặc định cho bảng/hàm tạo sau này; chỉ chạy sau khi kiểm `pg_default_acl` |
| - | `hoan_tac_nang_cap_6.sql` | Chỉ khi cần quay lại trước v12 (xóa bảng ngày nghỉ, KHÔNG xóa học sinh/buổi/điểm danh) |
| - | `hoan_tac_nang_cap_5.sql` | Chỉ khi cần quay lại trước v11 (không xóa dữ liệu) |

### Đưa v9 lên (theo thứ tự)
1. **Sao lưu trước:** vào web bản v8, tab Thống kê, bấm "Sao lưu toàn bộ lượt điểm danh (CSV)" và "Xuất Excel danh sách học sinh". Cất 2 file ở máy, không đưa vào thư mục dự án.
2. Chạy `nang_cap_3.sql` trong Supabase > SQL Editor. Chạy lại cũng không hỏng. Phải chạy TRƯỚC khi đưa web v9 lên.
3. Chép file mới vào thư mục dự án (không đè `config.js`), rồi `git add .`, `git commit -m "v9"`, `git push`.
4. Mở web, bấm Ctrl+F5. Vào tab Thống kê, thấy nút "Sao lưu đầy đủ (Excel nhiều sheet)" là đã lên v9.

### Cái mới
- **Ngày vào / ngày nghỉ sinh hoạt:** em mới thêm có ngày vào là hôm nay (sửa được trong form học sinh), nên các buổi trước đó không bị tính vắng. Bấm "Ngưng sinh hoạt" thì ghi ngày nghỉ; các buổi sau ngày đó không tính vắng. Em cũ chưa có ngày vào thì tính từ đầu như trước.
- **Kết thúc buổi:** buổi có 3 trạng thái: Chuẩn bị (chưa tới ngày), Đang diễn ra, Đã kết thúc. Bấm "Kết thúc buổi" thì khóa điểm danh. Sau đó **database** (không chỉ giao diện) chỉ cho Admin thêm, bỏ điểm danh, sửa hoặc mở lại buổi đó. Buổi đã qua ngày mà chưa bấm kết thúc vẫn được tính vắng như v8.
- **Nhật ký thao tác** (tab Tài khoản, chỉ Admin): ghi mọi thêm, sửa, xóa học sinh, buổi, điểm danh kèm giờ và email tài khoản. Do database tự ghi, web không sửa hay xóa được. Vì cả ban điều hành dùng chung một tài khoản, nhật ký chỉ biết "tài khoản chung"; ai quét thì xem cột "Người quét" (tên do người dùng tự gõ, không phải bằng chứng chắc chắn).
- **Lấy đủ danh sách:** trước đây Supabase chỉ trả tối đa 1000 dòng và web không báo khi bị cắt. Nay lấy từng đợt cho đủ.

### Sao lưu và phục hồi
- Tab Thống kê, "Sao lưu đầy đủ (Excel nhiều sheet)": gồm học sinh, buổi, điểm danh; Admin có thêm danh sách tài khoản (chỉ email và quyền, **không có mật khẩu** vì không ai lấy ra được) và nhật ký. File này có tên thiếu nhi: cất ở máy cá nhân, không gửi nhóm chat, không đưa vào GitHub.
- Nên sao lưu mỗi tháng và trước mỗi lần chạy SQL mới.
- Phục hồi (tab Tài khoản, chỉ Admin): chọn file sao lưu. Web chỉ **thêm phần còn thiếu** (học sinh theo mã, buổi theo ngày + tên, điểm danh), không xóa, không ghi đè. Chạy lại lần hai không thêm trùng. Tài khoản đăng nhập không phục hồi qua đây: tạo lại ở Supabase rồi cấp quyền.
- Nếu mất hết dữ liệu: tạo bảng bằng các file SQL theo thứ tự ở trên, rồi dùng chức năng phục hồi.

### Quay lại bản cũ nếu có sự cố
1. Web: trong thư mục dự án chạy `git log --oneline` tìm dòng commit v8, rồi `git revert <mã commit v9>` và `git push`.
2. Database: chạy `hoan_tac_nang_cap_3.sql` (bỏ nhật ký, ngày vào/nghỉ, trạng thái kết thúc; dữ liệu học sinh, buổi, điểm danh vẫn còn).


## Nâng cấp v10 (quản lý điểm giáo lý, Admin xóa học sinh)

### Đưa lên
1. Supabase > SQL Editor: chạy `nang_cap_4.sql` (chạy lại không hỏng). Phải chạy TRƯỚC khi đưa web v10 lên.
2. Giải nén zip đè vào thư mục dự án (zip không có `config.js` và favicon), `git add .`, `git commit`, `git push`, rồi Ctrl+F5.

### Cách dùng tab "Điểm"
- **Admin** bấm "+ Tạo bảng điểm mới": chọn năm học (dạng `2026-2027`) và lớp. Mỗi (năm học, lớp) là một bảng, tự đưa các em đang sinh hoạt của lớp vào.
- SBD chính là mã học sinh (HS0001…), không đánh số riêng.
- Trên điện thoại: chạm vào tên em để mở khung "Nhập từng em" với 36 ô to, có nút Em trước / Em sau.
- 36 cột điểm: Bài 1–30, KTTX 1–4, GK, CK. Điểm 0–10, dấu phẩy hay chấm đều được, tối đa 2 số lẻ. **Ô trống khác điểm 0**: ô trống không được tính vào trung bình.
- Điểm TB = trung bình cộng các ô đã nhập (không hệ số). Khi chưa đủ 36 ô là "tạm tính" và trạng thái "Chưa hoàn thành".
- Tự lưu mỗi khi nhập xong một ô (rời ô hoặc Enter). Trạng thái ở trên: Đang lưu / Đã lưu / Lưu thất bại (bấm "Thử lưu lại"). Nếu người khác vừa sửa cùng ô, web không ghi đè mà báo để tải lại.
- Enter/mũi tên di chuyển giữa các ô; dán được vùng từ Excel (kiểm tra hết rồi mới ghi, ô trống trong vùng dán không xóa điểm).
- Xuất Excel: một lớp hoặc toàn bộ năm học (mỗi lớp một sheet), có công thức trung bình, in A4 ngang lặp tiêu đề. "Tải file mẫu" rồi điền và "Nhập từ Excel" (khớp theo cột Mã HS, có hỏi xác nhận, sai một ô là không nhập gì).
- Admin "Khóa bảng điểm": khóa rồi không ai sửa được, kể cả Admin; mở khóa phải ghi lý do. "Lịch sử sửa" cho Admin xem ai đổi gì, khi nào.
- Quyền: Admin và tài khoản "Được sửa" nhập điểm; "Chỉ xem" không thấy tab Điểm. Quyền được chặn ở database, không chỉ ở giao diện. Chưa chia quyền theo từng lớp (đang dùng chung một tài khoản giáo xứ).

### Xóa học sinh (Admin)
Mở học sinh > "Xóa học sinh", gõ đúng mã để xác nhận. Xóa luôn các lượt điểm danh của em. Em đã có điểm giáo lý thì không xóa được (hãy dùng "Ngưng sinh hoạt"). Không hoàn tác: hãy bấm "Sao lưu đầy đủ" trước.

### Quay lại
Web: `git revert` commit v10. Database: `hoan_tac_nang_cap_4.sql` (xóa hết bảng điểm đã nhập; học sinh, buổi, điểm danh còn nguyên). Nên xuất Excel tất cả bảng điểm trước.

### Chưa kiểm chứng
Đã thử trên database PostgreSQL giả lập quyền và trình duyệt với Supabase giả; chưa thử trên Supabase thật, Excel thật, điện thoại thật, 500 học sinh thật. Hãy thử với một lớp nhỏ trước.

### Ngày sinh và giới tính có thể để trống
Khi nhập Excel, dán danh sách hoặc thêm từng em, hai cột này để trống được, bổ sung sau bằng nút Sửa. Nếu có điền mà sai (ví dụ giới tính khác Nam/Nữ) thì web báo lỗi và không nhập gì. Em thiếu ngày sinh được coi là trùng khi trùng cả họ tên và lớp.

### In thẻ theo lớp
Tab "Học sinh" > mục "In thẻ theo lớp": chọn lớp rồi bấm "In thẻ cả lớp đã chọn". Chỉ in các em đang sinh hoạt, sắp theo tên. Trong hộp thoại in nên chọn khổ giấy đúng với thẻ và tắt "Headers and footers".

### Khung chọn buổi lễ
Danh sách buổi hiện dạng "13/12 · TL · CN III Mùa Vọng" (TL = Thánh lễ, GL = Giáo lý; chỉ hiện năm khi khác năm nay). Cùng ngày thì Thánh lễ xếp trước Giáo lý. Nút Kết thúc/Mở lại/Sửa/Xóa nằm chung một hàng.

## Nâng cấp v11 (bảo mật, sao lưu, cột Khu)
1. Supabase > SQL Editor: chạy `nang_cap_5.sql` TRƯỚC khi đưa web lên (thêm cột Khu, vá bảo mật). Chạy lại không hỏng.
2. Đọc `BAO_CAO_BAO_MAT.md` (kết quả kiểm toán).
3. **Nhập danh sách có cột "Khu"**: file Excel có thêm cột `Khu` thì web lưu luôn. Ngày sinh ghi chưa đủ (vd `.../10/2019`) được lưu dạng chữ, không bỏ em đi; sửa sau bằng nút "Sửa thông tin".
4. **Sao lưu theo nhóm**: tab Thống kê > "Nhóm dữ liệu sao lưu" > "Tạo file sao lưu". Cất file trên máy cá nhân.
5. **Phục hồi**: tab Tài khoản > "Phục hồi từ file sao lưu". Web kiểm tra số dòng, hỏi xác nhận, chỉ thêm phần thiếu, cuối cùng hiện báo cáo. Nếu database mất dữ liệu: chạy lại các file `.sql` theo thứ tự (khôi phục cấu trúc), đăng nhập Admin, rồi phục hồi từ file sao lưu mới nhất.


## Nâng cấp v12 (ngày nghỉ, giao dịch an toàn)
### Đưa lên (đúng thứ tự)
1. Supabase > SQL Editor: chạy `nang_cap_5.sql` (nếu chưa), rồi `nang_cap_6.sql`. Chạy lại không hỏng.
2. Sao lưu "Đầy đủ" ở tab Tài khoản trước khi đưa web lên.
3. Giải nén zip đè vào thư mục dự án, `git add .`, commit, push. Nhấn Ctrl+F5 trên điện thoại/PC để tải bản mới.
Nếu chỉ đưa web lên mà chưa chạy `nang_cap_6.sql`: web vẫn chạy như cũ, tab Ngày nghỉ trống, xóa buổi/chuyển lớp/phục hồi sẽ báo lỗi (thiếu hàm), nên chạy SQL trước.

### Tab "Ngày nghỉ"
- Admin thêm kỳ nghỉ 1 ngày hoặc nhiều ngày (Từ ngày - Đến ngày, tên, lý do), sửa, tắt/bật ("Đang áp dụng"), xóa. Có tìm kiếm, lọc theo trạng thái và năm, lịch cả năm (ô đỏ = nghỉ).
- Editor chỉ thao tác được khi Admin bật ô "Cho phép Editor thêm/sửa/xóa ngày nghỉ". Viewer chỉ xem.
- Ngày nghỉ toàn bộ: không điểm danh được, Editor không tạo được buổi vào ngày đó (Admin tạo được sau khi xác nhận), không tính vắng, không vào số buổi/mẫu số chuyên cần, không tính cảnh báo vắng liên tiếp, không vào báo cáo tháng, nhập lịch Excel bỏ qua dòng trùng ngày nghỉ (báo lỗi rõ).
- Chuyên cần = số buổi có mặt / số buổi phải tham dự x 100%. Không có buổi nào: hiện "Không có buổi sinh hoạt".
- Khi lưu kỳ nghỉ trùng buổi đã tạo: web liệt kê từng buổi và số lượt điểm danh, hỏi xác nhận. Điểm danh cũ KHÔNG bị xóa (chỉ không được tính).
- Hai kỳ nghỉ đang áp dụng không được chồng nhau (database chặn).
- Mọi thay đổi ngày nghỉ được ghi vào Nhật ký.

### Thay đổi an toàn dữ liệu
- Xóa buổi: xóa điểm danh và buổi trong MỘT giao dịch (lỗi thì không mất gì).
- Chuyển lớp/Hoàn tác chuyển lớp: một giao dịch, lỗi giữa chừng thì không em nào bị đổi. Mã QR và lịch sử điểm danh giữ nguyên.
- Phục hồi: học sinh + buổi + điểm danh thêm trong một giao dịch; sheet NgayNghi phục hồi thêm kỳ nghỉ còn thiếu.

### Quay lại bản cũ
Chạy `hoan_tac_nang_cap_6.sql` rồi dùng lại web bản trước. Chỉ xóa bảng ngày nghỉ và các hàm mới; học sinh, buổi, điểm danh, điểm giữ nguyên.


## Nâng cấp v13 (sửa lỗi ngày nghỉ và sao lưu, KHÔNG có SQL mới)
Chỉ cần đưa web lên (không chạy thêm SQL). Cần đã chạy `nang_cap_6.sql` của v12.
- Nếu web không tải được danh sách ngày nghỉ (mất mạng, lỗi quyền...): hiện thanh vàng "Chưa tải được danh sách ngày nghỉ" với nút Thử lại. Trong lúc đó điểm danh, lưu buổi, thống kê, báo cáo, sao lưu bị khóa để không tính sai. Dữ liệu ngày nghỉ không bị xóa. Trước đây lỗi này bị coi là "không có ngày nghỉ".
- Nếu chưa chạy `nang_cap_6.sql`: hiện thanh thông tin, web chạy như cũ (chưa có ngày nghỉ).
- Sao lưu (phiên bản 3): lỗi ở bất kỳ bước nào thì KHÔNG tạo file (trước đây lỗi lịch sử điểm/nhật ký bị bỏ qua). Không còn cắt lịch sử điểm 5000 dòng và nhật ký 2000 dòng. Thêm sheet `CauHinh` (cấu hình, chỉ lưu giữ, phục hồi không tự đặt lại), `ThongTin` có phiên bản schema, danh sách sheet và dòng `Trạng thái = HOAN_TAT`.
- Phục hồi: từ chối file phiên bản mới hơn web, file thiếu HOAN_TAT, sheet sai cấu trúc cột. Trước khi phục hồi web TỰ tải một file sao lưu hiện tại (lỗi thì dừng, chưa phục hồi gì). Lịch sử điểm, nhật ký, tài khoản, cấu hình vẫn không phục hồi (chỉ lưu giữ để tra cứu).
- File sao lưu bản 2 cũ vẫn phục hồi được (không có HOAN_TAT thì chỉ cảnh báo kiểm tra tay như trước).
Quay lại: dùng lại web v12 (không có thay đổi database).


## Nâng cấp v14 (database tự kiểm điểm danh, vô hiệu hóa thẻ QR)
### Đưa lên
1. Sao lưu "Đầy đủ". 2. Supabase SQL Editor: chạy `nang_cap_7.sql` (sau nang_cap_6.sql; chạy lại không hỏng). 3. Đưa web lên bằng zip. Nếu đưa web trước khi chạy SQL thì nút bật/tắt thẻ QR báo lỗi (chưa có cột), còn lại như cũ.

### Luật điểm danh ở database (mọi vai trò, kể cả Admin)
- Em đã ngưng sinh hoạt: không điểm danh được (trừ buổi diễn ra trước hoặc đúng ngày ngưng).
- Buổi chưa diễn ra (theo giờ Việt Nam): không điểm danh được.
- Ngày nghỉ toàn bộ: không điểm danh được, kể cả Admin (trước đây Admin chỉ bị web chặn).
- Thẻ QR bị vô hiệu hóa: quét bị từ chối; điểm danh tay có ghi lý do vẫn được.
- Điểm danh trùng: khóa duy nhất như cũ.
- Phục hồi từ file sao lưu vẫn đưa lại được dữ liệu cũ (kể cả buổi nghỉ), vì chỉ hàm phục hồi mới được bỏ qua các luật này, trong đúng giao dịch phục hồi.
Giới hạn: người có quyền chạy SQL thô trên database (chủ dự án Supabase) tự đặt được cờ phục hồi; người dùng web thì không.

### Vô hiệu hóa thẻ QR (chỉ Admin)
Tab Học sinh > bấm em > "Vô hiệu hóa thẻ QR" (mất thẻ). Mã HS và thẻ in không đổi, chỉ thẻ đó không quét được nữa; bật lại bất cứ lúc nào. Không phải in lại thẻ. Lưu ý: ai còn giữ thẻ cũ vẫn thấy mã; đã vô hiệu hóa thì không dùng được để điểm danh nữa, nhưng nếu thẻ bị lộ mà chưa vô hiệu hóa thì vẫn quét được như trước.
File sao lưu có thêm cột "Thẻ QR" (Bật/Tắt) ở sheet HocSinh.

### Quay lại
`hoan_tac_nang_cap_7.sql` rồi dùng lại web v13. Cột qr_enabled được giữ lại (vô hại).
