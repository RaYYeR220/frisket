/* Frisket "commission me" button.
 *   <script src="https://YOUR-FRISKET-HOST/embed.js" data-desk="component_…" async></script>
 * Renders a link to the artist's public desk with its live, on-chain completed-commission count. */
(function () {
  var scripts = document.querySelectorAll('script[data-desk][src$="embed.js"]');
  Array.prototype.forEach.call(scripts, function (s) {
    if (s.__frisket) return;
    s.__frisket = true;
    var desk = s.getAttribute("data-desk");
    if (!/^component_[0-9a-f]{64}$/.test(desk || "")) return;
    var origin = new URL(s.src).origin;
    var a = document.createElement("a");
    a.href = origin + "/desk/" + desk;
    a.target = "_blank";
    a.rel = "noopener";
    a.style.cssText =
      "display:inline-flex;align-items:center;gap:10px;padding:10px 16px;border-radius:999px;" +
      "background:#1d2bd6;color:#f4f6ff;font:500 14px/1.2 system-ui,-apple-system,Segoe UI,sans-serif;" +
      "text-decoration:none;border:1px solid rgba(255,255,255,.18)";
    var dot = document.createElement("span");
    dot.style.cssText = "width:8px;height:8px;border-radius:50%;background:#c8f560;flex:none";
    var label = document.createElement("span");
    label.textContent = s.getAttribute("data-label") || "Commission me";
    var meta = document.createElement("span");
    meta.style.cssText = "opacity:.72;font-size:12px";
    meta.textContent = "escrow on Tari";
    a.appendChild(dot);
    a.appendChild(label);
    a.appendChild(meta);
    s.parentNode.insertBefore(a, s.nextSibling);
    fetch(origin + "/api/desk/" + desk)
      .then(function (r) { return r.ok ? r.json() : null; })
      .then(function (d) {
        if (!d) return;
        meta.textContent = d.stats.completed + " delivered · " + (d.open ? "open" : "closed");
        dot.style.background = d.open ? "#c8f560" : "#9aa3c7";
      })
      .catch(function () {});
  });
})();
