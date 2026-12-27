// Hòa Giang AI – khung chat (Giai đoạn 2). Chỉ gọi Edge Function "hoa-giang-ai"; khóa OpenAI KHÔNG ở trình duyệt.
// Hội thoại chỉ giữ trong bộ nhớ trang: tải lại trang hoặc đăng xuất là mất. Không lưu ở máy hay ở database.
// Dùng `db`, `SUPABASE_URL`, `SUPABASE_KEY` có sẵn từ app.js và config.js.
(function () {
  const $ = (id) => document.getElementById(id);
  const fab = $("ai-fab"), panel = $("ai-panel");
  if (!fab || !panel) return;
  // Chỉ bật khi quản trị đã deploy cổng AI và thêm dòng `const AI_ENABLED = true;` vào config.js.
  // Chưa bật thì xóa nút và khung chat, người dùng không thấy gì.
  if (typeof AI_ENABLED === "undefined" || AI_ENABLED !== true) { fab.remove(); panel.remove(); return; }
  fab.hidden = false;
  // Máy tính: đặt nút trên thanh trên (không đè nội dung); điện thoại: nút tròn nổi trên thanh dưới.
  const slot = document.querySelector("header .head-buttons");
  const wide = window.matchMedia("(min-width: 701px)");
  function place() {
    if (wide.matches && slot) { slot.prepend(fab); fab.classList.add("in-head"); }
    else { panel.before(fab); fab.classList.remove("in-head"); }
  }
  place();
  (wide.addEventListener ? wide.addEventListener("change", place) : wide.addListener(place));

  const MAX_CHARS = 8000, KEEP = 400, FULL = 12, CLIENT_TIMEOUT_MS = 58000; // KEEP: số tin tối đa mang theo; FULL: số tin gần nhất gửi nguyên văn, tin cũ hơn gửi bản rút gọn (máy chủ gom thành ghi chú ngữ cảnh)
  const endpoint = () => String(SUPABASE_URL).replace(/\/$/, "") + "/functions/v1/hoa-giang-ai";
  let messages = []; // {role, content}
  let busy = false;
  let lastFailed = null; // câu hỏi cuối cùng bị lỗi, để "Thử lại"
  let scope = null; // phạm vi đang nói tới (khoảng ngày, lớp, mã HS) do máy chủ trả về, gửi lại để hiểu câu hỏi nối tiếp; chỉ nằm trong bộ nhớ trang
  let currentUser; // đổi tài khoản/đăng xuất thì xóa sạch hội thoại và phạm vi, không trộn giữa các tài khoản
  const PAGES = { dashboard: "Tổng quan", stats: "Thống kê", students: "Học sinh" }; // chỉ chuyển trang, không thao tác dữ liệu

  const log = $("ai-log"), input = $("ai-input"), sendBtn = $("ai-send"), statusEl = $("ai-status"), suggest = $("ai-suggest"), count = $("ai-count");

  function setStatus(text, tone) {
    statusEl.textContent = text;
    statusEl.dataset.tone = tone || "";
  }

  // Hiển thị an toàn: chỉ dùng textContent (không innerHTML). Hỗ trợ "- mục", **đậm**, khối mã ```...```, và lũy thừa x^2 → x²
  const POW = /([A-Za-z0-9)\]])\^(\([^()]*\)|-?[A-Za-z0-9]+(?:[./][A-Za-z0-9]+)*)/g;
  function mathText(node, text, full) {
    if (full) text = text.replace(/\bsqrt\(/g, "√(").replace(/\bpi\b/g, "π").replace(/<=/g, "≤").replace(/>=/g, "≥").replace(/ln\|/g, "ln|");
    let last = 0; let m;
    POW.lastIndex = 0;
    while ((m = POW.exec(text))) {
      if (m.index > last) node.append(document.createTextNode(text.slice(last, m.index)));
      node.append(document.createTextNode(m[1]));
      const sup = document.createElement("sup"); sup.textContent = m[2].replace(/^\((.*)\)$/, "$1"); node.append(sup);
      last = m.index + m[0].length;
    }
    if (last < text.length) node.append(document.createTextNode(text.slice(last)));
  }
  // Gemini đôi khi vẫn viết LaTeX ($...$, \\frac...). Chuyển sang ký tự thường dễ đọc (không hiển thị mã thô).
  function unTex(t) {
    if (!/[$\\]/.test(t)) return t;
    let s = t.replace(/\$\$/g, "").replace(/\$/g, "");
    s = s.replace(/\\lim\s*_\{([^}]*)\}/g, "lim ($1)").replace(/\\(left|right|,|;|!|quad)/g, " ");
    for (let i = 0; i < 4; i++) s = s.replace(/\\d?frac\{([^{}]*)\}\{([^{}]*)\}/g, "($1)/($2)").replace(/\\sqrt\{([^{}]*)\}/g, "√($1)");
    const MAP = { to: "→", infty: "∞", cdot: "·", times: "×", pm: "±", le: "≤", leq: "≤", ge: "≥", geq: "≥", neq: "≠", ne: "≠", pi: "π", alpha: "α", beta: "β", theta: "θ", Delta: "Δ", approx: "≈", Rightarrow: "⇒", rightarrow: "→", in: "∈", cup: "∪", cap: "∩", perp: "⊥", parallel: "∥", angle: "∠", circ: "°" };
    s = s.replace(/\\([A-Za-z]+)/g, (m, n) => (MAP[n] !== undefined ? MAP[n] : n));
    s = s.replace(/\^\{([^{}]*)\}/g, "^($1)").replace(/_\{([^{}]*)\}/g, "_($1)").replace(/\s{2,}/g, " ");
    return s;
  }
  function inline(node, text, full) {
    text = unTex(text);
    text.split(/(\*\*[^*]+\*\*|`[^`]+`|(?<![*\w])\*[^*\s][^*]*\*(?![*\w]))/).forEach((part) => {
      if (/^\*\*[^*]+\*\*$/.test(part)) { const b = document.createElement("strong"); mathText(b, part.slice(2, -2), full); node.append(b); }
      else if (/^`[^`]+`$/.test(part)) { const c = document.createElement("code"); c.textContent = part.slice(1, -1); node.append(c); }
      else if (/^\*[^*\s][^*]*\*$/.test(part)) { const e = document.createElement("em"); mathText(e, part.slice(1, -1), full); node.append(e); }
      else if (part) mathText(node, part, full);
    });
  }
  function renderText(box, text, full) {
    let ul = null; let code = null; let tbl = [];
    const flushTable = () => {
      if (!tbl.length) return;
      const rows = tbl.filter((r) => !/^[\s|:\-]+$/.test(r)).map((r) => r.trim().replace(/^\||\|$/g, "").split("|").map((c) => c.trim()));
      tbl = [];
      if (!rows.length) return;
      const wrap = document.createElement("div"); wrap.className = "ai-table";
      const table = document.createElement("table");
      rows.forEach((cells, ri) => {
        const tr = document.createElement("tr");
        cells.forEach((c) => { const td = document.createElement(ri === 0 ? "th" : "td"); inline(td, c, full); tr.append(td); });
        table.append(tr);
      });
      wrap.append(table); box.append(wrap);
    };
    String(text).split("\n").forEach((line) => {
      if (/^\s*```/.test(line)) {
        flushTable();
        if (code) { code = null; } else { ul = null; const pre = document.createElement("pre"); code = document.createElement("code"); pre.append(code); box.append(pre); }
        return;
      }
      if (code) { code.append(document.createTextNode((code.textContent ? "\n" : "") + line)); return; }
      if (/^\s*\|.*\|\s*$/.test(line)) { ul = null; tbl.push(line); return; }
      flushTable();
      const hd = /^\s*#{1,6}\s+(.*)$/.exec(line);
      if (hd) { ul = null; const p = document.createElement("p"); p.className = "ai-h"; const b = document.createElement("strong"); inline(b, hd[1].replace(/\*\*/g, ""), full); p.append(b); box.append(p); return; }
      const m = /^\s*[-*•]\s+(.*)$/.exec(line);
      if (m) {
        if (!ul) { ul = document.createElement("ul"); box.append(ul); }
        const li = document.createElement("li"); inline(li, m[1], full); ul.append(li);
      } else {
        ul = null;
        if (!line.trim()) return;
        const p = document.createElement("p"); inline(p, line, full); box.append(p);
      }
    });
    flushTable();
  }

  function bubble(kind, text, full) {
    const row = document.createElement("div");
    row.className = "ai-msg " + kind;
    const body = document.createElement("div");
    body.className = "ai-body";
    if (kind === "bot") renderText(body, text, full); else body.textContent = text;
    row.append(body);
    log.append(row);
    // câu trả lời dài hơn khung nhìn: cuộn tới ĐẦU câu trả lời (không bỏ lỡ phần mở đầu); ngắn thì cuộn xuống cuối
    if (kind === "bot" && row.offsetHeight > log.clientHeight * 0.8) log.scrollTop = row.getBoundingClientRect().top - log.getBoundingClientRect().top + log.scrollTop - 8; else log.scrollTop = log.scrollHeight;
    return row;
  }

  function showWelcome() {
    log.textContent = "";
    const w = document.createElement("div");
    w.className = "ai-welcome";
    const h = document.createElement("b"); h.textContent = "Xin chào, mình là Hòa Giang AI";
    const p = document.createElement("p"); p.textContent = "Hỏi mình cách dùng website, số liệu điểm danh hoặc giải đáp về đạo Công giáo. AI có thể sai: hãy đối chiếu hoặc hỏi cha xứ.";
    w.append(h, p);
    log.append(w);
    suggest.hidden = false;
  }

  // Dưới mỗi câu trả lời: nguồn số liệu + ngày tính, nút mở trang liên quan, nút sao chép
  function decorate(row, body) {
    const bar = document.createElement("div");
    bar.className = "ai-actions";
    const tag = (txt, cls) => { const el = document.createElement("small"); el.className = "ai-src " + cls; el.textContent = txt; bar.append(el); };
    if (body.source === "general") tag("Kiến thức chung của AI, không phải số liệu của hệ thống. Có thể sai, hãy kiểm tra lại khi quan trọng.", "general");
    else if (body.source === "faith") tag("Giải đáp đạo do AI soạn, có thể sai. Hãy đối chiếu Kinh Thánh, Sách Giáo Lý Hội Thánh Công Giáo hoặc hỏi cha xứ.", "general");
    else if (body.source === "math") tag("Máy giải toán nội bộ (không phải AI đoán), có kiểm tra độc lập.", "math");
    else if (body.source === "none") tag("Chế độ kiến thức chung đang tắt.", "general");
    if (Array.isArray(body.tools) && body.tools.length && typeof body.as_of === "string") {
      const src = document.createElement("small");
      src.className = "muted";
      const [y, m, d] = body.as_of.split("-");
      src.textContent = `Số liệu thật từ hệ thống, tính đến ${d}/${m}/${y}`;
      bar.append(src);
    }
    (Array.isArray(body.pages) ? body.pages : []).filter((p) => PAGES[p]).forEach((p) => {
      const b = document.createElement("button");
      b.type = "button"; b.className = "ghost small"; b.textContent = "Mở trang " + PAGES[p];
      b.addEventListener("click", () => {
        const tab = document.querySelector(`#sidebar [data-tab="${p}"]`);
        if (!tab || tab.hidden) return setStatus("Bạn chưa có quyền mở trang này", "err");
        tab.click();
        if (!wide.matches) openPanel(false);
      });
      bar.append(b);
    });
    const copy = document.createElement("button");
    copy.type = "button"; copy.className = "ghost small"; copy.textContent = "Sao chép";
    copy.addEventListener("click", async () => {
      try { await navigator.clipboard.writeText(row.querySelector(".ai-body").innerText); copy.textContent = "Đã chép"; } catch { copy.textContent = "Không chép được"; }
      setTimeout(() => (copy.textContent = "Sao chép"), 1500);
    });
    bar.append(copy);
    row.append(bar);
  }

  function newChat() {
    if (busy) return;
    messages = []; lastFailed = null; scope = null;
    showWelcome();
    setStatus("Sẵn sàng", "ok");
    input.value = ""; autosize(); input.focus();
  }

  function autosize() {
    const atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40; // ô nhập cao lên thì giữ nguyên chỗ đang đọc ở cuối hội thoại
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 120) + "px";
    if (atBottom) log.scrollTop = log.scrollHeight;
    count.hidden = input.value.length < MAX_CHARS - 150;
    count.textContent = input.value.length + "/" + MAX_CHARS;
    sendBtn.disabled = busy || !input.value.trim();
  }

  function errorMessage(status, body) {
    if (body && typeof body.message === "string") return body.message + (body.ref ? ` (mã ${body.ref})` : "");
    return "Có lỗi khi gọi trợ lý AI. Thử lại sau.";
  }

  // Toàn bộ cuộc trò chuyện vẫn nằm ở trình duyệt; mỗi lần hỏi gửi kèm: tin cũ rút gọn (để máy chủ giữ ngữ cảnh) + FULL tin gần nhất nguyên văn
  function history() {
    const list = messages.slice(-KEEP); const cut = Math.max(0, list.length - FULL);
    return list.map((m, i) => (i < cut ? { role: m.role, content: m.content.slice(0, 300) } : m.role === "assistant" && m.content.length > 3800 ? { role: m.role, content: m.content.slice(0, 3800) } : m));
  }

  async function ask() {
    // gọi máy chủ với toàn bộ hội thoại hiện có (đã có câu hỏi mới ở cuối)
    busy = true; autosize(); setStatus("Đang suy nghĩ…", "busy");
    const typing = bubble("bot typing", "");
    typing.querySelector(".ai-body").textContent = "Đang suy nghĩ…";
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), CLIENT_TIMEOUT_MS);
    try {
      const { data } = await db.auth.getSession();
      if (!data.session) throw Object.assign(new Error("no-session"), { friendly: "Phiên đăng nhập đã hết hạn. Hãy đăng nhập lại." });
      const res = await fetch(endpoint(), {
        method: "POST", signal: ctl.signal,
        headers: { "Content-Type": "application/json", Authorization: "Bearer " + data.session.access_token, apikey: SUPABASE_KEY },
        body: JSON.stringify({ messages: history(), ...(scope ? { scope } : {}) }),
      });
      let body = null;
      try { body = await res.json(); } catch { /* không phải JSON */ }
      typing.remove();
      if (!res.ok || !body || typeof body.reply !== "string") {
        lastFailed = true;
        showError(errorMessage(res.status, body), res.status !== 401 && res.status !== 403 && res.status !== 400 && res.status !== 413);
        setStatus(res.status === 429 || res.status === 503 ? "Tạm thời bận" : "Có lỗi", "err");
      } else {
        lastFailed = null;
        messages.push({ role: "assistant", content: body.reply });
        if (body.scope && typeof body.scope === "object") scope = body.scope;
        decorate(bubble("bot", body.reply, body.source === "math"), body);
        setStatus("Sẵn sàng", "ok");
      }
    } catch (e) {
      typing.remove();
      lastFailed = true;
      const aborted = e && e.name === "AbortError";
      showError(e && e.friendly ? e.friendly : aborted ? "Trợ lý AI phản hồi quá lâu. Thử lại." : "Mất kết nối. Kiểm tra mạng rồi thử lại.", !(e && e.friendly));
      setStatus(aborted ? "Quá thời gian" : "Mất kết nối", "err");
    } finally {
      clearTimeout(timer);
      busy = false; autosize();
      { const last = log.lastElementChild; if (!(last && last.classList.contains("bot") && last.offsetHeight > log.clientHeight * 0.8)) log.scrollTop = log.scrollHeight; }
    }
  }

  function showError(text, canRetry) {
    const row = bubble("err", text);
    if (canRetry) {
      const retry = document.createElement("button");
      retry.type = "button"; retry.className = "ghost small"; retry.textContent = "Thử lại";
      retry.addEventListener("click", () => { if (busy) return; row.remove(); ask(); });
      row.append(retry);
    }
  }

  function submit(text) {
    text = String(text).trim();
    if (!text || busy) return;
    if (text.length > MAX_CHARS) return setStatus(`Tối đa ${MAX_CHARS} ký tự`, "err");
    // câu lỗi trước đó (nếu có) được thay bằng câu hỏi mới: bỏ câu user cuối chưa được trả lời để không gửi 2 câu user liền nhau
    if (lastFailed && messages.length && messages[messages.length - 1].role === "user") messages.pop();
    lastFailed = null;
    log.querySelectorAll(".ai-msg.err").forEach((n) => n.remove());
    suggest.hidden = true;
    log.querySelector(".ai-welcome")?.remove();
    messages.push({ role: "user", content: text });
    bubble("user", text);
    input.value = ""; autosize();
    input.focus();
    ask();
  }

  function openPanel(open) {
    panel.hidden = !open;
    fab.setAttribute("aria-expanded", String(open));
    document.body.classList.toggle("ai-open", open);
    if (open) { if (!log.childElementCount) showWelcome(); setTimeout(() => input.focus(), 0); }
    else fab.focus();
  }

  fab.addEventListener("click", () => openPanel(panel.hidden));
  $("ai-close").addEventListener("click", () => openPanel(false));
  $("ai-new").addEventListener("click", newChat);
  $("ai-form").addEventListener("submit", (e) => { e.preventDefault(); submit(input.value); });
  input.addEventListener("input", autosize);
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); submit(input.value); }
  });
  // Esc đóng khung chat dù đang focus ở đâu (kể cả khi nút vừa bấm bị ẩn đi)
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !panel.hidden) { e.stopPropagation(); openPanel(false); } }, true);
  suggest.addEventListener("click", (e) => { const b = e.target.closest("button[data-q]"); if (b) submit(b.dataset.q); });
  window.addEventListener("offline", () => setStatus("Mất kết nối", "err"));
  window.addEventListener("online", () => { if (!busy) setStatus("Sẵn sàng", "ok"); });
  db.auth.onAuthStateChange((_ev, session) => {
    const id = session && session.user ? session.user.id : null;
    if (currentUser === undefined) { currentUser = id; return; }
    if (id === currentUser) return;
    currentUser = id;
    messages = []; lastFailed = null; scope = null;
    log.textContent = "";
    if (!panel.hidden) showWelcome();
  });
  autosize();
})();
