// Phân loại ý định (xác định bằng quy tắc, có thể kiểm thử, KHÔNG gọi AI):
//  website = hỏi về website/giáo xứ/điểm danh/học sinh (dùng tài liệu hướng dẫn + công cụ dữ liệu)
//  general = kiến thức chung, giải thích, toán lý thuyết, lập trình... (không đụng dữ liệu giáo xứ)
//  unclear = có thể là hướng dẫn thao tác website nhưng không rõ → dùng cả hai bộ quy tắc
export type Intent = "website" | "general" | "unclear";

const WEBSITE_KW = new RegExp([
  "điểm danh", "chuyên cần", "vắng", "có mặt", "đi lễ", "thánh lễ", "giáo lý", "sinh hoạt", "\\bbuổi\\b", "học sinh", "thiếu nhi", "\\bem\\s+hs", "\\bhs\\d{3,}",
  "mã hs", "thẻ qr", "\\bthẻ\\b", "mã qr", "quét", "website", "trang web", "tổng quan", "thống kê", "ngày nghỉ", "xuất excel", "in thẻ", "đăng nhập", "đăng ký", "tài khoản",
  "mật khẩu", "phân quyền", "\\bvai trò", "\\badmin\\b", "quản trị", "giáo xứ", "hòa giang", "ban điều hành", "sao lưu", "khôi phục", "nhật ký", "điểm giáo lý",
  "pams", "hòa giang ai", "\\bnảy mầm", "rước lễ", "thêm sức", "\\bts[0-9]\\b", "\\brl[0-9]\\b", "\\bkhu\\s+\\S+",
].join("|"), "i");
// "lớp" chỉ tính là website khi không phải "lớp 11", "lớp 10"... (lớp phổ thông)
const CLASS_WORD = /\blớp\b(?!\s*\d{1,2}\b)/i;
const HOWTO_CUE = /(cách|làm sao|làm thế nào|làm cách nào|ở đâu|nút|bấm|nhấn|chọn|menu|\btab\b|\btrang\b|chức năng|hướng dẫn|thao tác|báo cáo|thêm em|xóa em|sửa em)/i;
const META = /(làm được gì|giúp được gì|bạn là ai|bạn có thể|bạn biết|^(xin )?chào|^hello|^hi\b|cảm ơn|\bcám ơn)/i;
const FOLLOW_UP = /^(còn|thế|vậy|và|so với|thế còn|vậy còn|lớp|em|tháng|tuần|hôm|năm|ngày|mã)\b/i;
// tín hiệu kiến thức chung rõ ràng (thắng cả khi trùng từ khóa mơ hồ như "buổi")
const GENERAL_CUE = /(python|javascript|java\b|c\+\+|html|css|sql\b|lập trình|chương trình|thuật toán|đạo hàm|tích phân|giới hạn|\blim\b|vectơ|vector|mặt phẳng|hình học|phương trình|xác suất|ma trận|định lý|công thức|vật lý|hóa học|sinh học|lịch sử|địa lý|toán\b|giải thích|là gì\b|nghĩa là|dịch|viết (một|bài|đoạn|email|thư)|tóm tắt)/i;

export function classifyIntent(text: string, opts: { hasScope?: boolean } = {}): Intent {
  const t = text.trim();
  const web = WEBSITE_KW.test(t) || CLASS_WORD.test(t);
  const gen = GENERAL_CUE.test(t);
  if (web && !gen) return "website";
  if (!web && !gen && META.test(t)) return "unclear";
  if (web && gen) {
    // vừa có từ khóa website vừa có tín hiệu chung: "giải thích cách tính chuyên cần" → website; "lập trình in danh sách học sinh" → unclear
    return /(cách tính|quy tắc|chuyên cần|điểm danh|vắng|có mặt|nút|trang|tài khoản|mã hs|\bhs\d{3,})/i.test(t) && !/(python|javascript|java\b|c\+\+|html|css|sql\b|lập trình|thuật toán|đạo hàm|tích phân|\blim\b|vectơ|phương trình)/i.test(t) ? "website" : "unclear";
  }
  if (opts.hasScope && t.length < 70 && FOLLOW_UP.test(t) && !gen) return "website";
  if (HOWTO_CUE.test(t) && !gen) return "unclear";
  return "general";
}
