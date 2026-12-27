(function () {
  var KEY = "docassistant.theme";
  var saved = null;
  try { saved = localStorage.getItem(KEY); } catch (e) { /* storage unavailable */ }
  var prefersDark = window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches;
  document.documentElement.setAttribute("data-theme", saved || (prefersDark ? "dark" : "light"));

  window.addEventListener("DOMContentLoaded", function () {
    var themeBtn = document.getElementById("themeBtn");
    var navToggle = document.getElementById("navToggle");
    var sidebar = document.getElementById("sidebar");

    function currentTheme() {
      return document.documentElement.getAttribute("data-theme");
    }
    function label() {
      if (themeBtn) themeBtn.textContent = currentTheme() === "dark" ? "Light mode" : "Dark mode";
    }

    if (themeBtn) {
      label();
      themeBtn.addEventListener("click", function () {
        var next = currentTheme() === "dark" ? "light" : "dark";
        document.documentElement.setAttribute("data-theme", next);
        try { localStorage.setItem(KEY, next); } catch (e) { /* ignore */ }
        label();
      });
    }

    if (navToggle && sidebar) {
      navToggle.addEventListener("click", function () {
        var open = sidebar.classList.toggle("nav-open");
        navToggle.setAttribute("aria-expanded", open ? "true" : "false");
      });
    }
  });
})();
