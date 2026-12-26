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

  const MAX_CHARS = 1000, KEEP = 12, CLIENT_TIMEOUT_MS = 58000;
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

  // Hiển thị an toàn: chỉ dùng textContent, hỗ trợ "- mục" và **đậm**
  function inline(node, text) {
    text.split(/(\*\*[^*]+\*\*)/).forEach((part) => {
      if (/^\*\*[^*]+\*\*$/.test(part)) { const b = document.createElement("strong"); b.textContent = part.slice(2, -2); node.append(b); }
      else if (part) node.append(document.createTextNode(part));
    });
  }
  function renderText(box, text) {
    let ul = null;
    String(text).split("\n").forEach((line) => {
      const m = /^\s*[-*•]\s+(.*)$/.exec(line);
      if (m) {
        if (!ul) { ul = document.createElement("ul"); box.append(ul); }
        const li = document.createElement("li"); inline(li, m[1]); ul.append(li);
      } else {
        ul = null;
        if (!line.trim()) return;
        const p = document.createElement("p"); inline(p, line); box.append(p);
      }
    });
  }

  function bubble(kind, text) {
    const row = document.createElement("div");
    row.className = "ai-msg " + kind;
    const body = document.createElement("div");
    body.className = "ai-body";
    if (kind === "bot") renderText(body, text); else body.textContent = text;
    row.append(body);
    log.append(row);
    log.scrollTop = log.scrollHeight;
    return row;
  }

  function showWelcome() {
    log.textContent = "";
    const w = document.createElement("div");
    w.className = "ai-welcome";
    const h = document.createElement("b"); h.textContent = "Xin chào, mình là Hòa Giang AI";
    const p = document.createElement("p"); p.textContent = "Mình hướng dẫn cách dùng website và có thể tra số liệu điểm danh, chuyên cần (chỉ đọc, không sửa dữ liệu). Số liệu luôn kèm phạm vi và quy tắc tính; điểm giáo lý mình chưa tra được. Hãy kiểm lại ở trang Thống kê nếu cần chắc chắn.";
    w.append(h, p);
    log.append(w);
    suggest.hidden = false;
  }

  // Dưới mỗi câu trả lời: nguồn số liệu + ngày tính, nút mở trang liên quan, nút sao chép
  function decorate(row, body) {
    const bar = document.createElement("div");
    bar.className = "ai-actions";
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
    input.style.height = "auto";
    input.style.height = Math.min(input.scrollHeight, 120) + "px";
    count.hidden = input.value.length < MAX_CHARS - 150;
    count.textContent = input.value.length + "/" + MAX_CHARS;
    sendBtn.disabled = busy || !input.value.trim();
  }

  function errorMessage(status, body) {
    if (body && typeof body.message === "string") return body.message + (body.ref ? ` (mã ${body.ref})` : "");
    return "Có lỗi khi gọi trợ lý AI. Thử lại sau.";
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
        body: JSON.stringify({ messages: messages.slice(-KEEP).map((m) => (m.role === "assistant" && m.content.length > 1800 ? { role: m.role, content: m.content.slice(0, 1800) } : m)), ...(scope ? { scope } : {}) }),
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
        decorate(bubble("bot", body.reply), body);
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
      busy = false; autosize(); log.scrollTop = log.scrollHeight;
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
