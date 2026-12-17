// Today tab: pick a date, group photo + headcount, fast attendance marking with upsert.

(function () {
  const { $, $$, toast, escapeHtml, todayISO, state } = CCUtil;
  let date = todayISO();
  let search = "";
  let category = "all";
  let records = {}; // employee_id -> {status, overtime_hours, note}
  let dayRow = null; // attendance_days row

  const STATUS = [
    { key: "present", label: "P", cls: "st-present", full: "Present" },
    { key: "absent", label: "A", cls: "st-absent", full: "Absent" },
    { key: "half_day", label: "H", cls: "st-half", full: "Half day" },
    { key: "leave", label: "L", cls: "st-leave", full: "Leave" }
  ];

  async function render() {
    const host = $("#page-today");
    host.innerHTML = `
      <div class="page-head">
        <div><h2>Today</h2><p class="muted">Mark attendance, keep the group photo as proof.</p></div>
        <input type="date" id="today-date" value="${date}" aria-label="Attendance date" />
      </div>
      <div id="today-status"></div>
      <div class="card day-card">
        <div class="day-grid">
          <div>
            <label for="photo-input">Group photo (proof of the day)</label>
            <input type="file" id="photo-input" accept="image/*" capture="environment" />
            <div id="photo-preview" class="photo-preview"></div>
          </div>
          <div>
            <label for="headcount">Headcount on site</label>
            <input type="number" id="headcount" min="0" placeholder="e.g. 42" />
            <label for="day-notes">Notes for the day</label>
            <textarea id="day-notes" rows="3" placeholder="Anything worth remembering about today…"></textarea>
            <button class="btn" id="save-day-btn">Save day info</button>
          </div>
        </div>
      </div>
      <div class="toolbar">
        <input type="search" id="att-search" placeholder="Search crew…" />
        <select id="att-category" aria-label="Filter by category"></select>
        <button class="btn btn-outline" id="mark-all-btn">Mark all shown as Present</button>
        <button class="btn btn-primary" id="save-att-btn">Save attendance</button>
      </div>
      <div id="att-list" class="att-list"><p class="muted pad">Loading…</p></div>`;

    $("#today-date").onchange = (e) => { date = e.target.value || todayISO(); loadDay(); };
    $("#photo-input").onchange = onPhoto;
    $("#save-day-btn").onclick = saveDay;
    $("#att-search").oninput = (e) => { search = e.target.value.trim().toLowerCase(); drawList(); };
    $("#att-category").onchange = (e) => { category = e.target.value; drawList(); };
    $("#mark-all-btn").onclick = markAllPresent;
    $("#save-att-btn").onclick = saveAttendance;

    try {
      if (!state.employees.length) await state.loadEmployees();
      const cats = ["all", ...new Set(state.employees.filter((e) => e.active).map((e) => e.category || "General"))];
      $("#att-category").innerHTML = cats.map((c) => `<option value="${escapeHtml(c)}" ${c === category ? "selected" : ""}>${c === "all" ? "All categories" : escapeHtml(c)}</option>`).join("");
      await loadDay();
    } catch (err) {
      $("#att-list").innerHTML = `<p class="form-error pad">Could not load: ${escapeHtml(CCSB.friendlyError(err))}</p>`;
    }
  }

  async function loadDay() {
    $("#att-list").innerHTML = `<p class="muted pad">Loading…</p>`;
    try {
      const sb = CCSB.sb();
      const [dayRes, recRes] = await Promise.all([
        sb.from("attendance_days").select("*").eq("date", date).maybeSingle(),
        sb.from("attendance_records").select("employee_id,status,overtime_hours,note").eq("date", date)
      ]);
      if (dayRes.error) throw dayRes.error;
      if (recRes.error) throw recRes.error;
      dayRow = dayRes.data;
      records = {};
      (recRes.data || []).forEach((r) => { records[r.employee_id] = r; });
      $("#headcount").value = dayRow ? dayRow.headcount ?? "" : "";
      $("#day-notes").value = dayRow ? dayRow.notes || "" : "";
      drawPhoto();
      drawList();
      const marked = Object.keys(records).length;
      $("#today-status").innerHTML = marked
        ? `<p class="muted">${marked} record(s) already saved for ${date}.</p>`
        : "";
    } catch (err) {
      $("#att-list").innerHTML = `<p class="form-error pad">Could not load day: ${escapeHtml(CCSB.friendlyError(err))}</p>`;
    }
  }

  function drawPhoto() {
    const box = $("#photo-preview");
    box.innerHTML = dayRow && dayRow.photo_data
      ? `<img src="${dayRow.photo_data}" alt="Group photo for ${date}" />`
      : `<div class="photo-empty">No photo yet</div>`;
  }

  // Compress in the browser so we do not push huge images into the database.
  function onPhoto(ev) {
    const file = ev.target.files && ev.target.files[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { toast("Please choose an image file.", "error"); return; }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const max = 1000;
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const canvas = document.createElement("canvas");
        canvas.width = Math.round(img.width * scale);
        canvas.height = Math.round(img.height * scale);
        canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL("image/jpeg", 0.7);
        dayRow = Object.assign({}, dayRow, { date, photo_data: dataUrl });
        drawPhoto();
        toast("Photo ready — press “Save day info” to store it.");
      };
      img.onerror = () => toast("Could not read that image.", "error");
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  }

  async function saveDay() {
    const btn = $("#save-day-btn");
    btn.disabled = true;
    try {
      const payload = {
        date,
        photo_data: dayRow ? dayRow.photo_data : null,
        headcount: $("#headcount").value === "" ? null : Number($("#headcount").value),
        notes: $("#day-notes").value.trim() || null
      };
      const { error } = await CCSB.sb().from("attendance_days").upsert(payload, { onConflict: "date" });
      if (error) throw error;
      toast("Day info saved");
    } catch (err) { toast(CCSB.friendlyError(err), "error"); }
    btn.disabled = false;
  }

  function visibleEmployees() {
    return state.employees.filter((e) => {
      if (!e.active) return false;
      if (category !== "all" && (e.category || "General") !== category) return false;
      if (search && !e.name.toLowerCase().includes(search)) return false;
      return true;
    });
  }

  function drawList() {
    const list = visibleEmployees();
    const host = $("#att-list");
    if (!state.employees.filter((e) => e.active).length) {
      host.innerHTML = `<div class="empty"><p>No active crew yet.</p><p class="muted">Add employees in the Crew tab first.</p></div>`;
      return;
    }
    if (!list.length) { host.innerHTML = `<p class="muted pad">No crew matches this search or filter.</p>`; return; }
    host.innerHTML = list.map((e) => {
      const r = records[e.id] || {};
      return `
        <div class="att-row" data-emp="${e.id}">
          <div class="att-name">
            <strong>${escapeHtml(e.name)}</strong>
            <span class="muted">${escapeHtml(e.category || "General")}${e.job_title ? " · " + escapeHtml(e.job_title) : ""}</span>
          </div>
          <div class="att-status" role="group" aria-label="Status for ${escapeHtml(e.name)}">
            ${STATUS.map((s) => `
              <button class="status-btn ${s.cls} ${r.status === s.key ? "active" : ""}"
                data-status="${s.key}" title="${s.full}" aria-label="${s.full}">${s.label}</button>`).join("")}
          </div>
          <label class="att-ot">
            <span>OT hrs</span>
            <input type="number" min="0" step="0.5" value="${r.overtime_hours ?? ""}" data-ot="${e.id}" />
          </label>
        </div>`;
    }).join("");

    $$(".att-row", host).forEach((row) => {
      const id = row.dataset.emp;
      $$("[data-status]", row).forEach((b) => {
        b.onclick = () => {
          const cur = records[id] || { overtime_hours: 0 };
          records[id] = Object.assign({}, cur, { status: b.dataset.status });
          $$("[data-status]", row).forEach((x) => x.classList.toggle("active", x === b));
        };
      });
    });
    $$("[data-ot]", host).forEach((inp) => {
      inp.onchange = () => {
        const cur = records[idOf(inp)] || { status: "present" };
        records[idOf(inp)] = Object.assign({}, cur, { overtime_hours: Math.max(0, Number(inp.value) || 0) });
      };
      function idOf(i) { return i.dataset.ot; }
    });
  }

  function markAllPresent() {
    const list = visibleEmployees();
    if (!list.length) { toast("No crew matches the current filter.", "error"); return; }
    list.forEach((e) => {
      const cur = records[e.id] || {};
      records[e.id] = Object.assign({}, cur, { status: "present" });
    });
    drawList();
    toast(`${list.length} marked present — press “Save attendance”.`);
  }

  async function saveAttendance() {
    const entries = Object.entries(records);
    if (!entries.length) { toast("Nothing to save yet — mark some statuses first.", "error"); return; }
    const btn = $("#save-att-btn");
    btn.disabled = true;
    try {
      const rows = entries.map(([employee_id, r]) => ({
        employee_id,
        date,
        status: r.status || "present",
        overtime_hours: Number(r.overtime_hours) || 0,
        note: r.note || null
      }));
      // Upsert on (employee_id, date) so saving twice never duplicates.
      const { error } = await CCSB.sb().from("attendance_records").upsert(rows, { onConflict: "employee_id,date" });
      if (error) throw error;
      toast(`Attendance saved for ${rows.length} crew member(s)`);
      $("#today-status").innerHTML = `<p class="muted">${rows.length} record(s) saved for ${date}.</p>`;
    } catch (err) { toast(CCSB.friendlyError(err), "error"); }
    btn.disabled = false;
  }

  window.CrewPages = window.CrewPages || {};
  CrewPages.today = { render };
})();