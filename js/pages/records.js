// Records tab: monthly per-employee summary + day-by-day verification detail.

(function () {
  const { $, $$, toast, escapeHtml, monthName, downloadCSV, openModal, closeModal, state } = CCUtil;
  let month, year, category = "all";

  async function render() {
    const now = new Date();
    month = now.getMonth() + 1;
    year = now.getFullYear();
    const host = $("#page-records");
    host.innerHTML = `
      <div class="page-head">
        <div><h2>Records</h2><p class="muted">Monthly attendance summary per crew member.</p></div>
        <button class="btn btn-outline" id="rec-export">Export CSV</button>
      </div>
      <div class="toolbar">
        <select id="rec-month" aria-label="Month"></select>
        <select id="rec-year" aria-label="Year"></select>
        <select id="rec-category" aria-label="Category"></select>
      </div>
      <div id="rec-summary"><p class="muted pad">Loading…</p></div>`;

    $("#rec-month").innerHTML = Array.from({ length: 12 }, (_, i) =>
      `<option value="${i + 1}" ${i + 1 === month ? "selected" : ""}>${monthName(i + 1)}</option>`).join("");
    const years = [];
    for (let y = now.getFullYear(); y >= now.getFullYear() - 5; y--) years.push(y);
    $("#rec-year").innerHTML = years.map((y) => `<option value="${y}" ${y === year ? "selected" : ""}>${y}</option>`).join("");

    $("#rec-month").onchange = (e) => { month = Number(e.target.value); load(); };
    $("#rec-year").onchange = (e) => { year = Number(e.target.value); load(); };
    $("#rec-category").onchange = (e) => { category = e.target.value; load(); };
    $("#rec-export").onclick = exportCSV;

    try {
      if (!state.employees.length) await state.loadEmployees();
      const cats = ["all", ...new Set(state.employees.map((e) => e.category || "General"))];
      $("#rec-category").innerHTML = cats.map((c) => `<option value="${escapeHtml(c)}">${c === "all" ? "All categories" : escapeHtml(c)}</option>`).join("");
      await load();
    } catch (err) {
      $("#rec-summary").innerHTML = `<p class="form-error pad">Could not load: ${escapeHtml(CCSB.friendlyError(err))}</p>`;
    }
  }

  async function fetchMonth() {
    const from = `${year}-${String(month).padStart(2, "0")}-01`;
    const to = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
    const { data, error } = await CCSB.sb()
      .from("attendance_records")
      .select("employee_id,date,status,overtime_hours")
      .gte("date", from)
      .lt("date", to);
    if (error) throw error;
    return data || [];
  }

  function summarize(recs) {
    const map = {}; // employee_id -> counts
    recs.forEach((r) => {
      const s = map[r.employee_id] || (map[r.employee_id] = { present: 0, absent: 0, leave: 0, half_day: 0, ot: 0, days: {} });
      if (s[r.status] !== undefined) s[r.status]++;
      s.ot += Number(r.overtime_hours) || 0;
      s.days[r.date] = r;
    });
    return map;
  }

  async function load() {
    const host = $("#rec-summary");
    host.innerHTML = `<p class="muted pad">Loading…</p>`;
    try {
      const recs = await fetchMonth();
      const sum = summarize(recs);
      const emps = state.employees.filter((e) => category === "all" || (e.category || "General") === category);
      if (!emps.length) { host.innerHTML = `<div class="empty"><p>No employees in this category.</p></div>`; return; }
      const withData = emps.filter((e) => sum[e.id]);
      if (!withData.length) {
        host.innerHTML = `<div class="empty"><p>No attendance recorded for ${monthName(month)} ${year} yet.</p><p class="muted">Mark attendance on the Today tab first.</p></div>`;
        return;
      }
      host.innerHTML = `
        <div class="table-wrap"><table class="table">
          <thead><tr><th>Name</th><th>Category</th><th>Present</th><th>Half days</th>
          <th>Absent</th><th>Leave</th><th>OT hours</th><th>Days worked</th><th></th></tr></thead>
          <tbody>
            ${withData.map((e) => {
              const s = sum[e.id];
              const worked = s.present + s.half_day * 0.5;
              return `<tr>
                <td class="cell-strong">${escapeHtml(e.name)}</td>
                <td>${escapeHtml(e.category || "General")}</td>
                <td class="num">${s.present}</td>
                <td class="num">${s.half_day}</td>
                <td class="num">${s.absent}</td>
                <td class="num">${s.leave}</td>
                <td class="num">${s.ot}</td>
                <td class="num">${worked}</td>
                <td><button class="btn btn-sm" data-detail="${e.id}">View days</button></td>
              </tr>`;
            }).join("")}
          </tbody>
        </table></div>`;
      $$("[data-detail]", host).forEach((b) => (b.onclick = () => showDetail(b.dataset.detail, sum[b.dataset.detail])));
    } catch (err) {
      host.innerHTML = `<p class="form-error pad">Could not load records: ${escapeHtml(CCSB.friendlyError(err))}</p>`;
    }
  }

  const LABEL = { present: "Present", absent: "Absent", half_day: "Half day", leave: "Leave" };
  function showDetail(empId, s) {
    const emp = state.employees.find((e) => e.id === empId);
    const dates = Object.keys(s.days).sort();
    openModal(`
      <h3>${escapeHtml(emp ? emp.name : "Employee")} — ${monthName(month)} ${year}</h3>
      <div class="table-wrap modal-table"><table class="table">
        <thead><tr><th>Date</th><th>Status</th><th>OT hrs</th></tr></thead>
        <tbody>${dates.map((d) => {
          const r = s.days[d];
          return `<tr><td>${d}</td>
            <td><span class="badge badge-${r.status === "present" ? "green" : r.status === "absent" ? "red" : r.status === "half_day" ? "amber" : "blue"}">${LABEL[r.status] || r.status}</span></td>
            <td>${r.overtime_hours || 0}</td></tr>`;
        }).join("")}</tbody>
      </table></div>
      <div class="modal-actions"><button class="btn" id="det-close">Close</button></div>`);
    $("#det-close").onclick = closeModal;
  }

  function exportCSV() {
    const recs = lastRecs || [];
    if (!recs.length) { toast("Nothing to export for this month.", "error"); return; }
    const sum = summarize(recs);
    const rows = [["Name", "Category", "Present", "Half days", "Absent", "Leave", "Overtime hours", "Days worked"]];
    state.employees.forEach((e) => {
      const s = sum[e.id];
      if (!s) return;
      if (category !== "all" && (e.category || "General") !== category) return;
      rows.push([e.name, e.category || "General", s.present, s.half_day, s.absent, s.leave, s.ot, s.present + s.half_day * 0.5]);
    });
    downloadCSV(`crewclock-records-${year}-${String(month).padStart(2, "0")}.csv`, rows);
    toast("Records CSV downloaded");
  }

  // keep the last fetched records for CSV export
  let lastRecs = null;
  const _fetchMonth = fetchMonth;
  fetchMonth = async function () { const r = await _fetchMonth(); lastRecs = r; return r; };

  window.CrewPages = window.CrewPages || {};
  CrewPages.records = { render };
})();