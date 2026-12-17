// App shell: auth (login/logout), tab routing, shared boot logic.

(function () {
  const { $, $$, toast } = CCUtil;
  let currentTab = "today";

  // ---------- boot ----------
  document.addEventListener("DOMContentLoaded", async () => {
    if (!CCSB.isConfigured()) {
      $("#setup-view").classList.remove("hidden");
      return;
    }
    try {
      const { data } = await CCSB.sb().auth.getSession();
      if (data && data.session) enterApp(data.session.user.email);
      else showLogin();
    } catch {
      showLogin();
    }
    wireLogin();
  });

  function showLogin() {
    $("#login-view").classList.remove("hidden");
    $("#app-view").classList.add("hidden");
  }

  function wireLogin() {
    $("#login-form").addEventListener("submit", async (e) => {
      e.preventDefault();
      const btn = $("#login-btn");
      const errEl = $("#login-error");
      errEl.classList.add("hidden");
      btn.disabled = true;
      btn.textContent = "Signing in…";
      try {
        const { data, error } = await CCSB.sb().auth.signInWithPassword({
          email: $("#login-email").value.trim(),
          password: $("#login-password").value
        });
        if (error) throw error;
        $("#login-password").value = "";
        enterApp(data.user.email);
      } catch (err) {
        errEl.textContent = CCSB.friendlyError(err);
        errEl.classList.remove("hidden");
      }
      btn.disabled = false;
      btn.textContent = "Sign in";
    });

    $("#logout-btn").addEventListener("click", async () => {
      try { await CCSB.sb().auth.signOut(); } catch (_) { /* local sign-out even if network fails */ }
      $("#app-view").classList.add("hidden");
      showLogin();
      toast("Signed out");
    });
  }

  // ---------- app shell ----------
  function enterApp(email) {
    $("#login-view").classList.add("hidden");
    $("#app-view").classList.remove("hidden");
    $("#user-email").textContent = email || "";
    switchTab("today");
  }

  function switchTab(tab) {
    currentTab = tab;
    $$(".tab").forEach((b) => {
      const on = b.dataset.tab === tab;
      b.classList.toggle("active", on);
      b.setAttribute("aria-selected", on ? "true" : "false");
    });
    $$(".page").forEach((p) => p.classList.add("hidden"));
    $("#page-" + tab).classList.remove("hidden");
    const mod = CrewPages[tab];
    if (mod && typeof mod.render === "function") {
      // Render inside try/catch so one failing tab never freezes the app.
      Promise.resolve().then(mod.render).catch((err) => {
        $("#page-" + tab).innerHTML =
          `<p class="form-error pad">Could not load this section: ${CCUtil.escapeHtml(CCSB.friendlyError(err))}</p>`;
      });
    }
  }

  $$(".tab").forEach((b) => {
    b.addEventListener("click", () => switchTab(b.dataset.tab));
  });
})();