// Thin wrapper around the Supabase client from the CDN.
// Every page module calls sb() to get the shared client.

(function () {
  let client = null;

  // True when the student has replaced the placeholders in config.js.
  function isConfigured() {
    return (
      typeof SUPABASE_URL === "string" &&
      SUPABASE_URL.startsWith("https://") &&
      typeof SUPABASE_ANON_KEY === "string" &&
      SUPABASE_ANON_KEY.length > 20 &&
      !SUPABASE_ANON_KEY.includes("PASTE_")
    );
  }

  // Create (once) and return the shared Supabase client.
  function sb() {
    if (!isConfigured()) throw new Error("Supabase is not configured. Fill js/config.js first.");
    if (!client) {
      client = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
    }
    return client;
  }

  // Friendly message for Supabase/Auth errors.
  function friendlyError(err) {
    const msg = (err && (err.message || err.error_description || err.msg)) || "Something went wrong.";
    if (/invalid login credentials/i.test(msg)) return "Wrong email or password.";
    if (/failed to fetch|networkerror/i.test(msg)) return "Cannot reach Supabase. Check your internet connection.";
    return msg;
  }

  window.CCSB = { sb, isConfigured, friendlyError };
})();