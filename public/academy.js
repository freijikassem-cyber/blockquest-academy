// Sign in with a Freiji Academy account (freijiacademy.com). The academy page bq-bridge.html, loaded in a hidden
// frame, hands this page the visitor's sign-in token (same site, so it can read its own session).
window.Academy = (function () {
  const local = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  const HOME = local ? "http://localhost:8788" : "https://freijiacademy.com";
  let frame = null, loaded = null;
  function token() {
    return new Promise((resolve) => {
      let tm;
      const done = (v) => { window.removeEventListener("message", on); clearTimeout(tm); resolve(v); };
      const on = (e) => { if (e.origin === HOME && e.data && e.data.type === "fa-token") done(e.data.token ? e.data : null); };
      window.addEventListener("message", on);
      tm = setTimeout(() => done(null), 8000);
      if (!frame) {
        frame = document.createElement("iframe");
        frame.hidden = true; frame.title = ""; frame.setAttribute("aria-hidden", "true");
        loaded = new Promise((ok) => frame.addEventListener("load", ok, { once: true }));
        frame.src = HOME + "/bq-bridge.html";
        document.body.appendChild(frame);
      }
      loaded.then(() => frame.contentWindow.postMessage({ type: "fa-token?" }, HOME));
    });
  }
  // send the visitor to the academy's sign-in page; it brings them back here afterwards
  function signIn(back) {
    const lang = (window.I18N && window.I18N.lang) || "en";
    location.href = HOME + "/account.html?lang=" + (lang === "ar" ? "ar" : "en") + "&next=" + encodeURIComponent(back || location.href);
  }
  return { HOME, token, signIn };
})();
