// Applies the stored theme before first paint so there is no flash.
(function () {
  try {
    var t = localStorage.getItem("styca-theme");
    if (t === "light" || t === "dark") document.documentElement.dataset.theme = t;
  } catch (e) {}
})();
