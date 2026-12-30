// Año nuevo en la portada: solo el adorno de «Feliz año 2027» en la cabecera.
// Solo lo carga index.html y se apaga solo después de Reyes.
(function () {
  "use strict";
  if (Date.now() >= Date.parse("2027-01-07T00:00:00+01:00")) return;

  // ---- Adorno: acebo, bolas, campanas y lazo ----
  var actions = document.querySelector(".hero-home .hero-actions");
  if (actions) {
    var css = document.createElement("style");
    // A la izquierda de la cabecera; en el móvil, en su propia fila bajo los botones. Con sitio, ocupa el margen de la página.
    css.textContent = ".hero-home .hero-actions{align-items:center}.hero-home .nv{display:block;width:208px;height:auto;margin:4px 0 0;filter:drop-shadow(0 4px 10px #0007)}"
      + "@media(min-width:761px){.hero-home .hero-grid{position:relative;min-height:224px;padding-left:288px;align-content:center}.hero-home .nv{position:absolute;left:16px;top:50%;width:244px;margin:0;transform:translateY(-50%)}}"
      + "@media(min-width:761px) and (max-width:1099px){.home-with-daily .hero-home p,.home-with-daily .hero-actions{grid-column:1/-1}}"
      + "@media(min-width:1270px){.hero-home .hero-grid{padding-left:164px}.hero-home .nv{left:-108px}}";
    document.head.appendChild(css);
    var leaf = '<path d="M0 0c5-3 6-9 12-9 1 4 6 4 9 2 1 5 6 6 10 7-4 1-9 2-10 7-3-2-8-2-9 2C6 9 5 3 0 0Z" fill="#1f8a4c" stroke="#0d4f2a" stroke-width="1"/><path d="M2 0h25" stroke="#7fd39c" stroke-width="1"/>';
    var at = function (x, y, r, s) { return '<g transform="translate(' + x + " " + y + ") rotate(" + r + ") scale(" + s + ')">' + leaf + "</g>"; };
    var ball = function (x, y, r, c, d) { return '<circle cx="' + x + '" cy="' + y + '" r="' + r + '" fill="' + c + '" stroke="' + d + '"/><circle cx="' + (x - r / 3) + '" cy="' + (y - r / 3) + '" r="' + r / 4 + '" fill="#fff" opacity=".75"/>'; };
    var bell = function (x, r) { return '<g transform="translate(' + x + " 108) rotate(" + r + ')"><circle cy="27" r="4" fill="#a86a10"/><path d="M-13 24c4-4 3-18 13-20 10 2 9 16 13 20Z" fill="#f2b632" stroke="#a86a10"/><path d="M-6 20c1-5 1-10 5-13" stroke="#fff3c4" stroke-width="2" fill="none" stroke-linecap="round"/></g>'; };
    var grid = actions.closest(".hero-grid");
    grid.insertAdjacentHTML("beforeend", '<svg class="nv" viewBox="0 0 160 146" role="img" translate="no">'
      + '<path d="m80 1 3.6 8.4 9.1.8-6.9 6 2.1 8.9L80 20.400l-7.900 4.700 2.100-8.900-6.900-6 9.100-.8Z" fill="#ffd257" stroke="#b97a12"/>'
      + at(72, 20, 190, .9) + at(88, 20, -10, .9) + at(48, 25, 165, .8) + at(112, 25, 15, .8)
      + ball(64, 21, 3.5, "#e02f3c", "#8d1019") + ball(96, 21, 3.5, "#e02f3c", "#8d1019")
      + '<g font-family="Georgia,\'Times New Roman\',serif" font-style="italic" font-weight="700" text-anchor="middle" paint-order="stroke" stroke-linejoin="round">'
      + '<text x="80" y="59" font-size="36" fill="#ff4d55" stroke="#5c0a10" stroke-width="4"></text><text x="80" y="91" font-size="35" fill="#4fcf83" stroke="#08391e" stroke-width="4"></text></g>'
      + at(66, 108, 178, 1.35) + at(94, 108, 2, 1.35) + at(64, 114, 150, 1.1) + at(96, 114, 30, 1.1)
      + ball(38, 116, 10, "#e02f3c", "#8d1019") + ball(122, 116, 10, "#2f9e5b", "#0d4f2a")
      + bell(70, 14) + bell(90, -14)
      + '<path d="M80 106C66 92 54 96 55 105s14 9 25 1c11 8 24 8 25-1s-11-13-25 1Z" fill="#e02f3c" stroke="#8d1019"/><circle cx="80" cy="105" r="5" fill="#ff5a62" stroke="#8d1019"/></svg>');
    var svg = grid.querySelector(".nv"), lines = svg.querySelectorAll("text");
    var write = function () {
      var t = document.documentElement.lang === "en" ? ["Happy New", "Year 2027"] : ["Feliz", "año 2027"];
      lines[0].textContent = t[0]; lines[1].textContent = t[1]; lines[0].setAttribute("font-size", t[0].length > 7 ? 24 : 36); lines[1].setAttribute("font-size", t[1].length > 8 ? 28 : 31);
      svg.setAttribute("aria-label", t.join(" "));
    };
    write(); new MutationObserver(write).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  }
})();
