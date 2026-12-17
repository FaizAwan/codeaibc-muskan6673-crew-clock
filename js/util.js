// Shared helpers: toasts, confirm dialog, modal, money, dates, CSV.

(function () {
  const $ = (sel, root) => (root || document).querySelector(sel);
  const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  // ---------- toasts ----------
  function toast(message, type) {
    const box = $("#toasts");
    const el = document.createElement("div");
    el.className = "toast " + (type || "success");
    el.textContent = message;
    box.appendChild(el);
    setTimeout(() => el.classList.add("show"), 10);
    setTimeout(() => {
      el.classList.remove("show");
      setTimeout(() => el.remove(), 300);
    }, 3200);
  }

  // ---------- modal ----------
  function openModal(html) {
    const backdrop = $("#modal-backdrop");
    $("#modal").innerHTML = html;
    backdrop.classList.remove("hidden");
    const first = $("#modal input, #modal select, #modal textarea, #modal button");
    if (first) first.focus();
  }
  function closeModal() {
    $("#modal-backdrop").classList.add("hidden");
    $("#modal").innerHTML = "";
  }
  document.addEventListener("click", (e) => {
    if (e.target && e.target.id === "modal-backdrop") closeModal();
  });

  // Confirmation dialog. Returns a Promise<boolean>.
  function confirmDialog(title, text, confirmLabel) {
    return new Promise((resolve) => {
      openModal(`
        <h3>${escapeHtml(title)}</h3>
        <p class="muted">${escapeHtml(text)}</p>
        <div class="modal-actions">
          <button class="btn" id="cf-no">Cancel</button>
          <button class="btn btn-danger" id="cf-yes">${escapeHtml(confirmLabel || "Confirm")}</button>
        </div>`);
      $("#cf-no").onclick = () => { closeModal(); resolve(false); };
      $("#cf-yes").onclick = () => { closeModal(); resolve(true); };
    });
  }

  // ---------- formatting ----------
  function money(n) {
    const v = Number(n) || 0;
    return v.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function escapeHtml(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, (c) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])
    );
  }

  // ---------- dates ----------
  function todayISO() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }
  function daysInMonth(year, month) {
    return new Date(year, month, 0).getDate(); // month is 1-based
  }
  function monthName(m) {
    return ["January","February","March","April","May","June","July","August","September","October","November","December"][m - 1] || "";
  }

  // ---------- CSV ----------
  function downloadCSV(filename, rows) {
    const csv = rows
      .map((r) => r.map((cell) => {
        const s = String(cell == null ? "" : cell);
        return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
      }).join(","))
      .join("\n");
    const blob = new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---------- shared client-side state ----------
  const state = {
    employees: [],       // cached employee rows
    user: null,
    async loadEmployees() {
      const { data, error } = await CCSB.sb().from("employees").select("*").order("name");
      if (error) throw error;
      this.employees = data || [];
      return this.employees;
    }
  };

  window.CCUtil = { $, $$, toast, openModal, closeModal, confirmDialog, money, escapeHtml, todayISO, daysInMonth, monthName, downloadCSV, state };
})();