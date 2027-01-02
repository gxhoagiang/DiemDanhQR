// Test phần tính điểm trong app.js (nhập điểm, điểm trung bình, trạng thái). Chạy: node --test tests/grade-logic.test.js
// app.js là file chạy trong trình duyệt nên không import được; test này cắt đúng các hàm thuần ra khỏi app.js rồi chạy riêng.
// Nếu đổi tên/vị trí hàm trong app.js, test sẽ báo rõ hàm nào không tìm thấy.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const src = fs.readFileSync(path.join(__dirname, "..", "app.js"), "utf8");
function grab(name) {
  const m = src.match(new RegExp("^function " + name + "\\b[\\s\\S]*?\\n}\\n", "m"));
  assert.ok(m, "Không tìm thấy hàm " + name + " trong app.js");
  return m[0];
}
const cols = src.match(/^const GRADE_COLS = (\d+);/m);
assert.ok(cols, "Không tìm thấy GRADE_COLS");
const ctx = vm.createContext({});
vm.runInContext(`const GRADE_COLS = ${cols[1]};\nconst gradeDec = () => 2;\n${grab("gradeStat")}\n${grab("fmtAvg")}\n${grab("gradeStatus")}\n${grab("parseScore")}\n` +
  "this.api = { gradeStat, fmtAvg, gradeStatus, parseScore, GRADE_COLS };", ctx);
const { gradeStat, fmtAvg, gradeStatus, parseScore, GRADE_COLS } = ctx.api;
const cur = (...vals) => new Map(vals.map((v, i) => [i + 1, v]));

test("có đủ 36 cột điểm (30 bài, 4 KTTX, GK, CK)", () => assert.equal(GRADE_COLS, 36));

test("parseScore: số hợp lệ, dấu phẩy thành dấu chấm", () => {
  assert.equal(parseScore("8").value, 8);
  assert.equal(parseScore(" 7,5 ").value, 7.5);
  assert.equal(parseScore("10").value, 10);
  assert.equal(parseScore("10.00").value, 10);
  assert.equal(parseScore("0").value, 0);
});

test("parseScore: ô trống là null (chưa nhập), KHÔNG phải điểm 0", () => {
  assert.equal(parseScore("").value, null);
  assert.equal(parseScore("   ").value, null);
  assert.equal(parseScore("0").value, 0);
  assert.notEqual(parseScore("0").value, null);
});

test("parseScore: từ chối giá trị sai", () => {
  for (const bad of ["abc", "-1", "11", "10.5", "7.555", "7..5", "7,5,5", "1e1", "+5", "100"]) {
    assert.ok(parseScore(bad).error, "phải báo lỗi với: " + bad);
    assert.equal(parseScore(bad).value, undefined);
  }
});

test("điểm trung bình: cộng các ô ĐÃ NHẬP, ô trống bỏ qua, điểm 0 vẫn tính", () => {
  assert.equal(fmtAvg(gradeStat(cur(8, 6))), "7.00");
  assert.equal(fmtAvg(gradeStat(cur(10, 0))), "5.00");
  assert.equal(fmtAvg(gradeStat(new Map())), "");
});

test("làm tròn đúng theo số chữ số thập phân, không lỗi số thực", () => {
  assert.equal(fmtAvg(gradeStat(cur(7, 7, 8)), 2), "7.33");
  assert.equal(fmtAvg(gradeStat(cur(7, 7, 8)), 1), "7.3");
  assert.equal(fmtAvg(gradeStat(cur(7.25)), 1), "7.3"); // đúng nửa thì làm tròn lên
  assert.equal(fmtAvg(gradeStat(cur(7.24)), 1), "7.2");
  assert.equal(fmtAvg(gradeStat(cur(8.1, 8.2, 8.3)), 2), "8.20"); // 8.1+8.2+8.3 không bị lệch do số thực
  assert.equal(fmtAvg(gradeStat(cur(0.1, 0.2)), 2), "0.15");
});

test("trạng thái bảng điểm theo số ô đã nhập", () => {
  assert.equal(gradeStatus(0), "Chưa có điểm");
  assert.equal(gradeStatus(1), "Chưa hoàn thành");
  assert.equal(gradeStatus(35), "Chưa hoàn thành");
  assert.equal(gradeStatus(36), "Đã đủ điểm");
});
