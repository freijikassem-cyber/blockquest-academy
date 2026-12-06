// Light theme by default (easy on the eyes); a 🌙 / ☀️ button in the top bar switches to dark and back.
// Loaded in <head> so the saved choice applies before the page paints.
(function () {
  var KEY = "bq_theme";
  function saved() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function apply(t) {
    if (t === "dark") document.documentElement.setAttribute("data-theme", "dark");
    else document.documentElement.removeAttribute("data-theme");
  }
  apply(saved());
  function isAr() { return document.documentElement.lang === "ar" || (window.I18N && window.I18N.lang === "ar"); }
  function label(btn) {
    var dark = document.documentElement.getAttribute("data-theme") === "dark";
    btn.textContent = dark ? "☀️" : "🌙";
    var t = dark ? (isAr() ? "الوضع الفاتح" : "Light mode") : (isAr() ? "الوضع الداكن" : "Dark mode");
    btn.title = t; btn.setAttribute("aria-label", t);
  }
  function addButton() {
    var bar = document.querySelector(".topbar");
    if (!bar || bar.querySelector(".theme-btn")) return;
    var btn = document.createElement("button");
    btn.type = "button"; btn.className = "theme-btn";
    label(btn);
    btn.addEventListener("click", function () {
      var next = document.documentElement.getAttribute("data-theme") === "dark" ? "light" : "dark";
      apply(next);
      try { localStorage.setItem(KEY, next); } catch (e) {}
      label(btn);
    });
    bar.appendChild(btn);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", addButton); else addButton();
})();
