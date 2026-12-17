// Payroll tab: generate a monthly run from attendance, edit deductions, verify, mark paid,
// CSV export and a print-friendly salary sheet.

(function () {
  const { $, $$, toast, escapeHtml, confirmDialog, money, monthName, daysInMonth, downloadCSV, state } = CCUtil;
  let month, year, run = null, lines = [];

  async function render() {
    const now = new Date();
    month = now.getMonth() + 1;
    year = now.getFullYear();
    $("#page-payroll").innerHTML = `
      <div class="page-head">
        <div><h2>Payroll</h2><p class="muted">Generate salary from verified attendance, then mark paid.</p></div>
        <div class="btn-row">
          <button class="btn btn-outline" id="pay-export" disabled>Export CSV</button>
          <button class="btn btn-outline" id="pay-print" disabled>Print salary sheet</button>
        </div>
      </div>
      <div class="toolbar">
        <select id="pay-month" aria-label="Month"></select>
        <select id="pay-year" aria-label="Year"></select>
        <button class="btn btn-primary" id="pay-generate">Generate payroll</button>
      </div>
      <div id="pay-body"><p class="muted pad">Choose a month and press “Generate payroll”.</p></div>`;

    $("#pay-month").innerHTML = Array.from({ length: 12 }, (_, i) =>
      `<option value="${i + 1}" ${i + 1 === month ? "selected" : ""}>${monthName(i + 1)}</option>`).join("");
    const years = [];
    for (let y = now.getFullYear(); y >= now.getFullYear() - 5; y--) years.push(y);
    $("#pay-year").innerHTML = years.map((y) => `<option value="${y}" ${y === year ? "selected" : ""}>${y}</option>`).join("");

    $("#pay-month").onchange = (e) => { month = Number(e.target.value); run = null; resetBody(); };
    $("#pay-year").onchange = (e) => { year = Number(e.target.value); run = null; resetBody(); };
    $("#pay-generate").onclick = generate;
    $("#pay-export").onclick = exportCSV;
    $("#pay-print").onclick = printSheet;
  }

  function resetBody() {
    $("#pay-body").innerHTML = `<p class="muted pad">Press “Generate payroll” for ${monthName(month)} ${year}.</p>`;
    $("#pay-export").disabled = true;
    $("#pay-print").disabled = true;
  }

  // Payroll math: monthly salary pro-rated on days worked; daily wage x days worked;
  // half day = 0.5 day; overtime = hours x rate.
  function computeLine(emp, s) {
    const worked = s.present + s.half_day * 0.5;
    const dim = daysInMonth(year, month);
    const base = emp.salary_type === "monthly"
      ? (Number(emp.monthly_salary) || 0) * (worked / dim)
      : (Number(emp.daily_wage) || 0) * worked;
    const otAmount = s.ot * (Number(emp.overtime_rate) || 0);
    return {
      employee_id: emp.id,
      present_days: s.present,
      half_days: s.half_day,
      absent_days: s.absent,
      leave_days: s.leave,
      overtime_hours: s.ot,
      base_amount: Math.round(base * 100) / 100,
      overtime_amount: Math.round(otAmount * 100) / 100,
      deductions: 0,
      net_amount: Math.round((base + otAmount) * 100) / 100
    };
  }

  async function generate() {
    const btn = $("#pay-generate");
    btn.disabled = true;
    $("#pay-body").innerHTML = `<p class="muted pad">Generating from attendance…</p>`;
    try {
      if (!state.employees.length) await state.loadEmployees();
      const sb = CCSB.sb();
      const from = `${year}-${String(month).padStart(2, "0")}-01`;
      const to = month === 12 ? `${year + 1}-01-01` : `${year}-${String(month + 1).padStart(2, "0")}-01`;
      const { data: recs, error: rErr } = await sb.from("attendance_records")
        .select("employee_id,status,overtime_hours").gte("date", from).lt("date", to);
      if (rErr) throw rErr;

      // aggregate per employee
      const sum = {};
      (recs || []).forEach((r) => {
        const s = sum[r.employee_id] || (sum[r.employee_id] = { present: 0, absent: 0, leave: 0, half_day: 0, ot: 0 });
        if (s[r.status] !== undefined) s[r.status]++;
        s.ot += Number(r.overtime_hours) || 0;
      });

      // find or create the run for this month/year (unique month, year)
      let { data: existing, error: runErr } = await sb.from("payroll_runs")
        .select("*").eq("month", month).eq("year", year).maybeSingle();
      if (runErr) throw runErr;
      if (existing && existing.status === "paid") {
        $("#pay-body").innerHTML = `<div class="empty"><p>${monthName(month)} ${year} is already marked PAID.</p><p class="muted">Paid runs are locked.</p></div>`;
        btn.disabled = false;
        return;
      }
      if (!existing) {
        const { data: created, error: cErr } = await sb.from("payroll_runs").insert({ month, year }).select().single();
        if (cErr) throw cErr;
        existing = created;
      }
      run = existing;

      // keep any previously saved deductions
      const { data: oldLines, error: lErr } = await sb.from("payroll_lines")
        .select("employee_id,deductions").eq("payroll_run_id", run.id);
      if (lErr) throw lErr;
      const oldDed = {};
      (oldLines || []).forEach((l) => (oldDed[l.employee_id] = Number(l.deductions) || 0));

      lines = state.employees
        .filter((e) => sum[e.id])
        .map((e) => {
          const line = computeLine(e, sum[e.id]);
          line.deductions = oldDed[e.employee_id] || 0;
          line.net_amount = Math.round((line.base_amount + line.overtime_amount - line.deductions) * 100) / 100;
          return line;
        });

      if (!lines.length) {
        $("#pay-body").innerHTML = `<div class="empty"><p>No attendance for ${monthName(month)} ${year}.</p><p class="muted">Mark attendance first, then generate payroll.</p></div>`;
        btn.disabled = false;
        return;
      }
      await persistLines();
      drawTable();
      toast(`Payroll generated: ${lines.length} crew member(s)`);
    } catch (err) {
      $("#pay-body").innerHTML = `<p class="form-error pad">Could not generate: ${escapeHtml(CCSB.friendlyError(err))}</p>`;
    }
    btn.disabled = false;
  }

  async function persistLines() {
    const sb = CCSB.sb();
    // replace lines for this run (run row stays, so status/deductions flow stays simple)
    const del = await sb.from("payroll_lines").delete().eq("payroll_run_id", run.id);
    if (del.error) throw del.error;
    const ins = await sb.from("payroll_lines").insert(lines.map((l) => Object.assign({ payroll_run_id: run.id }, l)));
    if (ins.error) throw ins.error;
  }

  function drawTable() {
    const totals = lines.reduce((t, l) => ({
      base: t.base + l.base_amount, ot: t.ot + l.overtime_amount,
      ded: t.ded + l.deductions, net: t.net + l.net_amount
    }), { base: 0, ot: 0, ded: 0, net: 0 });
    const locked = run.status === "paid";

    $("#pay-body").innerHTML = `
      <div class="run-status">
        <span class="badge ${run.status === "draft" ? "badge-amber" : run.status === "verified" ? "badge-blue" : "badge-green"}">${run.status.toUpperCase()}</span>
        <span class="muted">${monthName(month)} ${year}</span>
        <div class="btn-row">
          <button class="btn" id="pay-save" ${locked ? "disabled" : ""}>Save deductions</button>
          <button class="btn btn-outline" id="pay-verify" ${run.status !== "draft" ? "disabled" : ""}>Verify run</button>
          <button class="btn btn-success" id="pay-paid" ${run.status !== "verified" ? "disabled" : ""}>Mark paid</button>
        </div>
      </div>
      <div class="table-wrap"><table class="table">
        <thead><tr><th>Name</th><th>Days</th><th>Half</th><th>Absent</th><th>OT hrs</th>
        <th>Base</th><th>Overtime</th><th>Deductions</th><th>Net pay</th></tr></thead>
        <tbody>
          ${lines.map((l, i) => {
            const emp = state.employees.find((e) => e.id === l.employee_id) || {};
            return `<tr>
              <td class="cell-strong">${escapeHtml(emp.name || "—")}</td>
              <td class="num">${l.present_days}</td>
              <td class="num">${l.half_days}</td>
              <td class="num">${l.absent_days}</td>
              <td class="num">${l.overtime_hours}</td>
              <td class="num">${money(l.base_amount)}</td>
              <td class="num">${money(l.overtime_amount)}</td>
              <td class="num"><input type="number" min="0" step="0.01" class="ded-input" data-i="${i}"
                value="${l.deductions}" ${locked ? "disabled" : ""} aria-label="Deductions for ${escapeHtml(emp.name)}" /></td>
              <td class="num cell-strong" data-net="${i}">${money(l.net_amount)}</td>
            </tr>`;
          }).join("")}
        </tbody>
        <tfoot><tr>
          <td colspan="5">Totals</td>
          <td class="num">${money(totals.base)}</td>
          <td class="num">${money(totals.ot)}</td>
          <td class="num">${money(totals.ded)}</td>
          <td class="num cell-strong">${money(totals.net)}</td>
        </tr></tfoot>
      </table></div>`;

    $("#pay-export").disabled = false;
    $("#pay-print").disabled = false;

    $$(".ded-input").forEach((inp) => {
      inp.onchange = () => {
        const i = Number(inp.dataset.i);
        lines[i].deductions = Math.max(0, Number(inp.value) || 0);
        lines[i].net_amount = Math.round((lines[i].base_amount + lines[i].overtime_amount - lines[i].deductions) * 100) / 100;
        $(`[data-net="${i}"]`).textContent = money(lines[i].net_amount);
      };
    });
    $("#pay-save").onclick = saveDeductions;
    $("#pay-verify").onclick = verifyRun;
    $("#pay-paid").onclick = markPaid;
  }

  async function saveDeductions() {
    try {
      await persistLines();
      toast("Deductions saved");
    } catch (err) { toast(CCSB.friendlyError(err), "error"); }
  }

  async function verifyRun() {
    try {
      await persistLines();
      const { error } = await CCSB.sb().from("payroll_runs").update({ status: "verified" }).eq("id", run.id);
      if (error) throw error;
      run.status = "verified";
      drawTable();
      toast("Payroll verified");
    } catch (err) { toast(CCSB.friendlyError(err), "error"); }
  }

  async function markPaid() {
    const total = lines.reduce((t, l) => t + l.net_amount, 0);
    const ok = await confirmDialog(
      "Mark payroll as PAID?",
      `This locks the ${monthName(month)} ${year} run (total net ${money(total)}). You will not be able to edit it afterwards.`,
      "Mark paid"
    );
    if (!ok) return;
    try {
      const { error } = await CCSB.sb().from("payroll_runs").update({ status: "paid" }).eq("id", run.id);
      if (error) throw error;
      run.status = "paid";
      drawTable();
      toast("Payroll marked paid");
    } catch (err) { toast(CCSB.friendlyError(err), "error"); }
  }

  function exportCSV() {
    if (!lines.length) { toast("Generate the payroll first.", "error"); return; }
    const rows = [[
      "Name", "Category", "Present days", "Half days", "Absent", "Leave",
      "Overtime hours", "Base", "Overtime amount", "Deductions", "Net pay"
    ]];
    lines.forEach((l) => {
      const emp = state.employees.find((e) => e.id === l.employee_id) || {};
      rows.push([emp.name, emp.category || "General", l.present_days, l.half_days, l.absent_days,
        l.leave_days, l.overtime_hours, l.base_amount, l.overtime_amount, l.deductions, l.net_amount]);
    });
    downloadCSV(`crewclock-payroll-${year}-${String(month).padStart(2, "0")}.csv`, rows);
    toast("Payroll CSV downloaded");
  }

  function printSheet() {
    if (!lines.length) { toast("Generate the payroll first.", "error"); return; }
    const total = lines.reduce((t, l) => t + l.net_amount, 0);
    $("#print-sheet").innerHTML = `
      <h1>CrewClock — Salary Sheet</h1>
      <p>${monthName(month)} ${year} · Status: ${run.status.toUpperCase()}</p>
      <table>
        <thead><tr><th>Name</th><th>Days</th><th>Half</th><th>OT hrs</th>
        <th>Base</th><th>Overtime</th><th>Deductions</th><th>Net pay</th></tr></thead>
        <tbody>${lines.map((l) => {
          const emp = state.employees.find((e) => e.id === l.employee_id) || {};
          return `<tr><td>${escapeHtml(emp.name || "")}</td><td>${l.present_days}</td><td>${l.half_days}</td>
            <td>${l.overtime_hours}</td><td>${money(l.base_amount)}</td><td>${money(l.overtime_amount)}</td>
            <td>${money(l.deductions)}</td><td>${money(l.net_amount)}</td></tr>`;
        }).join("")}</tbody>
        <tfoot><tr><td colspan="7">Total net pay</td><td>${money(total)}</td></tr></tfoot>
      </table>`;
    window.print();
  }

  window.CrewPages = window.CrewPages || {};
  CrewPages.payroll = { render };
})();