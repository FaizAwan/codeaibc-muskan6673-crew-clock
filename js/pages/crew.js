// Crew tab: add / edit / deactivate employees, search, category filter, pagination.

(function () {
  const { $, $$, toast, openModal, closeModal, confirmDialog, escapeHtml, money } = CCUtil;
  const PAGE_SIZE = 25;
  let search = "";
  let category = "all";
  let page = 1;

  async function render() {
    const host = $("#page-crew");
    host.innerHTML = `
      <div class="page-head">
        <div>
          <h2>Crew</h2>
          <p class="muted" id="crew-count">Loading…</p>
        </div>
        <button class="btn btn-primary" id="add-emp-btn">+ Add employee</button>
      </div>
      <div class="toolbar">
        <input type="search" id="crew-search" placeholder="Search name, job title or phone…" value="${escapeHtml(search)}" />
        <select id="crew-category" aria-label="Filter by category"></select>
      </div>
      <div class="table-wrap" id="crew-table-wrap">
        <p class="muted pad">Loading crew…</p>
      </div>
      <div class="pager" id="crew-pager"></div>`;

    $("#add-emp-btn").onclick = () => openForm(null);
    $("#crew-search").oninput = (e) => { search = e.target.value.trim().toLowerCase(); page = 1; drawTable(); };
    $("#crew-category").onchange = (e) => { category = e.target.value; page = 1; drawTable(); };
    await refresh();
  }

  async function refresh() {
    try {
      await CCUtil.state.loadEmployees();
      const cats = ["all", ...new Set(CCUtil.state.employees.map((e) => e.category || "General"))];
      $("#crew-category").innerHTML = cats.map((c) => `<option value="${escapeHtml(c)}" ${c === category ? "selected" : ""}>${c === "all" ? "All categories" : escapeHtml(c)}</option>`).join("");
      drawTable();
    } catch (err) {
      $("#crew-table-wrap").innerHTML = `<p class="form-error pad">Could not load crew: ${escapeHtml(CCSB.friendlyError(err))}</p>`;
    }
  }

  function filtered() {
    return CCUtil.state.employees.filter((e) => {
      if (category !== "all" && (e.category || "General") !== category) return false;
      if (!search) return true;
      return [e.name, e.job_title, e.phone].some((v) => (v || "").toLowerCase().includes(search));
    });
  }

  function drawTable() {
    const rows = filtered();
    const activeCount = CCUtil.state.employees.filter((e) => e.active).length;
    $("#crew-count").textContent = `${CCUtil.state.employees.length} employees · ${activeCount} active`;

    const pages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
    if (page > pages) page = pages;
    const slice = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

    const wrap = $("#crew-table-wrap");
    if (!rows.length) {
      wrap.innerHTML = `<div class="empty"><p>No employees yet.</p><p class="muted">Add your first crew member with “+ Add employee”.</p></div>`;
    } else {
      wrap.innerHTML = `
        <table class="table">
          <thead><tr>
            <th>Name</th><th>Category</th><th>Job title</th><th>Phone</th>
            <th>Pay</th><th>OT rate</th><th>Status</th><th></th>
          </tr></thead>
          <tbody>
            ${slice.map((e) => `
              <tr class="${e.active ? "" : "row-inactive"}">
                <td class="cell-strong">${escapeHtml(e.name)}</td>
                <td>${escapeHtml(e.category || "General")}</td>
                <td>${escapeHtml(e.job_title || "")}</td>
                <td>${escapeHtml(e.phone || "")}</td>
                <td>${e.salary_type === "monthly"
                  ? `${money(e.monthly_salary)}/mo`
                  : `${money(e.daily_wage)}/day`}</td>
                <td>${money(e.overtime_rate)}/hr</td>
                <td><span class="badge ${e.active ? "badge-green" : "badge-gray"}">${e.active ? "Active" : "Inactive"}</span></td>
                <td class="cell-actions">
                  <button class="btn btn-sm" data-edit="${e.id}" aria-label="Edit ${escapeHtml(e.name)}">Edit</button>
                  <button class="btn btn-sm ${e.active ? "btn-ghost" : ""}" data-toggle="${e.id}">
                    ${e.active ? "Deactivate" : "Reactivate"}
                  </button>
                </td>
              </tr>`).join("")}
          </tbody>
        </table>`;
      $$("[data-edit]", wrap).forEach((b) => (b.onclick = () => openForm(CCUtil.state.employees.find((x) => x.id === b.dataset.edit))));
      $$("[data-toggle]", wrap).forEach((b) => (b.onclick = () => toggleActive(b.dataset.toggle)));
    }

    const pager = $("#crew-pager");
    if (pages <= 1) { pager.innerHTML = ""; return; }
    pager.innerHTML = `
      <button class="btn btn-sm" id="pg-prev" ${page === 1 ? "disabled" : ""}>‹ Prev</button>
      <span class="muted">Page ${page} of ${pages}</span>
      <button class="btn btn-sm" id="pg-next" ${page === pages ? "disabled" : ""}>Next ›</button>`;
    $("#pg-prev").onclick = () => { page--; drawTable(); };
    $("#pg-next").onclick = () => { page++; drawTable(); };
  }

  async function toggleActive(id) {
    const emp = CCUtil.state.employees.find((x) => x.id === id);
    const turningOff = emp.active;
    const ok = await confirmDialog(
      turningOff ? "Deactivate employee?" : "Reactivate employee?",
      turningOff
        ? `${emp.name} will stop appearing on the Today attendance list. Records and payroll history are kept.`
        : `${emp.name} will appear on the Today attendance list again.`,
      turningOff ? "Deactivate" : "Reactivate"
    );
    if (!ok) return;
    try {
      const { error } = await CCSB.sb().from("employees").update({ active: !turningOff }).eq("id", id);
      if (error) throw error;
      toast(turningOff ? "Employee deactivated" : "Employee reactivated");
      await refresh();
    } catch (err) { toast(CCSB.friendlyError(err), "error"); }
  }

  function openForm(emp) {
    const e = emp || {};
    openModal(`
      <h3>${emp ? "Edit employee" : "Add employee"}</h3>
      <form id="emp-form" novalidate>
        <label for="f-name">Full name *</label>
        <input id="f-name" required maxlength="120" value="${escapeHtml(e.name || "")}" />
        <label for="f-category">Category</label>
        <input id="f-category" maxlength="60" placeholder="e.g. Kitchen, Site A, Drivers" value="${escapeHtml(e.category || "General")}" />
        <label for="f-title">Job title</label>
        <input id="f-title" maxlength="120" value="${escapeHtml(e.job_title || "")}" />
        <label for="f-phone">Phone</label>
        <input id="f-phone" type="tel" maxlength="30" value="${escapeHtml(e.phone || "")}" />
        <label for="f-type">Salary type</label>
        <select id="f-type">
          <option value="monthly" ${e.salary_type !== "daily" ? "selected" : ""}>Monthly salary</option>
          <option value="daily" ${e.salary_type === "daily" ? "selected" : ""}>Daily wage</option>
        </select>
        <label for="f-monthly">Monthly salary</label>
        <input id="f-monthly" type="number" min="0" step="0.01" value="${e.monthly_salary ?? ""}" placeholder="0.00" />
        <label for="f-daily">Daily wage</label>
        <input id="f-daily" type="number" min="0" step="0.01" value="${e.daily_wage ?? ""}" placeholder="0.00" />
        <label for="f-ot">Overtime rate (per hour)</label>
        <input id="f-ot" type="number" min="0" step="0.01" value="${e.overtime_rate ?? ""}" placeholder="0.00" />
        <label for="f-join">Joining date</label>
        <input id="f-join" type="date" value="${e.joining_date || ""}" />
        <p id="emp-error" class="form-error hidden" role="alert"></p>
        <div class="modal-actions">
          <button type="button" class="btn" id="emp-cancel">Cancel</button>
          <button type="submit" class="btn btn-primary">${emp ? "Save changes" : "Add employee"}</button>
        </div>
      </form>`);

    $("#emp-cancel").onclick = closeModal;
    $("#emp-form").onsubmit = async (ev) => {
      ev.preventDefault();
      const errEl = $("#emp-error");
      errEl.classList.add("hidden");
      const payload = {
        name: $("#f-name").value.trim(),
        category: $("#f-category").value.trim() || "General",
        job_title: $("#f-title").value.trim() || null,
        phone: $("#f-phone").value.trim() || null,
        salary_type: $("#f-type").value,
        monthly_salary: Number($("#f-monthly").value) || 0,
        daily_wage: Number($("#f-daily").value) || 0,
        overtime_rate: Number($("#f-ot").value) || 0,
        joining_date: $("#f-join").value || null
      };
      if (!payload.name) { errEl.textContent = "Name is required."; errEl.classList.remove("hidden"); return; }
      try {
        const q = CCSB.sb().from("employees");
        const { error } = emp ? await q.update(payload).eq("id", emp.id) : await q.insert(payload);
        if (error) throw error;
        closeModal();
        toast(emp ? "Employee updated" : "Employee added");
        await refresh();
      } catch (err) {
        errEl.textContent = CCSB.friendlyError(err);
        errEl.classList.remove("hidden");
      }
    };
  }

  window.CrewPages = window.CrewPages || {};
  CrewPages.crew = { render };
})();