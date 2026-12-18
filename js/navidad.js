// Navidad en la portada: copos que caen por la página, un villancico y un adorno de «Feliz Navidad» en la cabecera.
// Solo lo carga index.html y se apaga solo después de Reyes. Los copos no se pueden pulsar, se paran con la
// pestaña oculta y no salen si el dispositivo pide menos movimiento (el adorno sí).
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
      var t = document.documentElement.lang === "en" ? ["Merry", "Christmas"] : ["Feliz", "Navidad"];
      lines[0].textContent = t[0]; lines[1].textContent = t[1]; lines[1].setAttribute("font-size", t[1].length > 7 ? 30 : 35);
      svg.setAttribute("aria-label", t.join(" "));
    };
    write(); new MutationObserver(write).observe(document.documentElement, { attributes: true, attributeFilter: ["lang"] });
  }

  // ---- Abeto de la portada ----
  // Dibujar las ramas y los adornos una sola vez. Las luces van en otra capa.
  function decorateTree(canvas) {
    var c = canvas.getContext("2d"), seed = 126, lights = [];
    function random() { seed = (1664525 * seed + 1013904223) >>> 0; return seed / 4294967296; }
    function circle(x, y, r, color) {
      c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = color; c.fill();
    }
    function glow(x, y, r, color) {
      var g = c.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, color); g.addColorStop(1, "rgba(255,169,32,0)");
      circle(x, y, r, g);
    }
    function polygon(points, color) {
      c.beginPath();
      points.forEach(function (p) { c.lineTo(p[0], p[1]); });
      c.closePath(); c.fillStyle = color; c.fill();
    }
    c.scale(2, 2); c.translate(150, 0);
    c.lineCap = "round";
    glow(0, 225, 150, "#ffb93430");
    c.fillStyle = "#884823"; c.fillRect(-10, 290, 20, 72);
    // Faldones superpuestos de ramas, con puntas de luz en las agujas.
    for (var layer = 7; layer >= 0; layer--) {
      var w = 22 + layer * 14, y = 94 + layer * 34;
      polygon([[0,y-57],[-w,y-1],[0,y+23],[w,y-1]], "#063728");
      for (var i = 0; i <= 36; i++) {
        var t = (i % 2 ? 1 : -1) * (1 - i / 36);
        var tx = t * w, ty = y + 23 * (1 - t*t) - random()*13;
        var x0 = tx * .47, y0 = y - 45 + random()*12;
        var color = ["#0b5845","#106c50","#083f34","#12583b","#157552"][i%5];
        polygon([[x0-10,y0],[x0+10,y0],[tx,ty]],color);
        for (var k = 0; k < 34; k++) {
          var u = k / 34, side = k%2 ? 1 : -1;
          var x = x0 + (tx-x0)*u, h = y0+(ty-y0)*u;
          var length = (5 + random()*10) * (1.15 - u*.55);
          c.beginPath(); c.moveTo(x,h);
          c.lineTo(x + (side*.8 + t*.85)*length, h + length*(1-random()*.55));
          c.lineWidth = .65 + random()*1.75;
          c.strokeStyle = random() < .18 ? "#6ab799" : random()<.5 ? color : "#042f29";
          c.stroke();
        }
        // Acumulaciones irregulares de nieve sobre las puntas de las ramas.
        if (i%3 !== 2 && layer > 0) {
          var dir = t < 0 ? -1 : 1, snow = 9+random()*11;
          for (var q=0; q<12; q++) {
            var u1 = q/12, sx = tx-dir*u1*snow;
            var sy = ty-3-u1*(6+Math.abs(t)*5)-Math.sin(u1*3)*2;
            var radius = (2+random()*1.8)*Math.sin(.3+u1*2.7);
            circle(sx,sy+1.6,radius+.6,"#89b9c9");
            circle(sx,sy,radius,"#f2fcff");
          }
        }
      }
    }
    var colors = [
      ["#ffddd0","#ff3544","#b10120","#510718"],
      ["#ffffff","#fff179","#ffab0c","#9f4708"],
      ["#ffffff","#f8ffff","#99daea","#39778e"]
    ];
    function ornament(x,y,r,palette) {
      var g = c.createRadialGradient(x-r*.36,y-r*.46,0,x,y,r);
      colors[palette].forEach(function (color,i) { g.addColorStop(i/3,color); });
      circle(x+1,y+2,r+1,"#001c2090");
      c.fillStyle = "#ffd573"; c.fillRect(x-r*.25,y-r-2,r*.5,4);
      circle(x,y,r,g);
      circle(x-.32*r,y-.45*r,r*.18,"#fff");
    }
    // Guirnaldas doradas con bombillas y bolas de cristal.
    for (var row=0; row<6; row++) {
      var span=20+row*18, base=85+row*42, sign=row%2 ? 1 : -1;
      for (var j=0; j<=span; j++) {
        var a=j/span*2-1, px=a*span, py=base+(1-a*a)*15+sign*a*10;
        circle(px,py+1,2.1,"#965011");
        circle(px,py,1.8,j%2 ? "#ffac27" : "#fff3a0");
        if (j%3===0) circle(px,py-1,.8,"#fffde0");
        if (j%9===2) {
          glow(px,py,13,"#ffb32a"); circle(px,py,2.4,"#fffbd6");
          lights.push([px+150,py,random()*6.28,row]);
        }
      }
      var count = row+2;
      for (var n=0; n<count; n++) {
        var f = (n+.5)/count*2-1;
        ornament(f*(span+12),base+22+(1-f*f)*14+sign*f*9,6.5+random()*3.5,(n+row*2)%5%3);
      }
    }
    // Estrella de cinco puntas facetada.
    glow(0,44,44,"#ffc039dc");
    function point(i) {
      var angle = i*Math.PI/5, radius=i%2 ? 14 : 33;
      return [Math.sin(angle)*radius,44-Math.cos(angle)*radius];
    }
    for (var m=0;m<10;m++) {
      polygon([[0,44],point(m),point(m+1)],["#ffed86","#fffad7","#ffb614","#ffc834","#d88008","#ffe971","#ffad18","#ffdb37","#fff8b6","#ffca27"][m]);
    }
    return lights;
  }

  // Los paquetes se posan uno tras otro y quedan en el dibujo de fondo.
  function drawGifts(c, elapsed) {
    var index = 0;
    c.save(); c.translate(150,0);
    function present(x,y,w,h,light,dark,ribbon) {
      var p = Math.min(1,(elapsed-1-index++*.68)/.7);
      if (p <= 0) return;
      c.save();
      c.globalAlpha = Math.min(1,p*3);
      c.translate(x+w/2,y+h-30*(1-p)*(1-p));
      var size = 1+2.7*Math.pow(p-1,3)+1.7*Math.pow(p-1,2);
      c.scale(size,size); c.translate(-x-w/2,-y-h);
      var g = c.createLinearGradient(x,y,x+w,y);
      g.addColorStop(0,light); g.addColorStop(.72,dark); g.addColorStop(1,light);
      c.fillStyle = "#07172555"; c.beginPath(); c.ellipse(x+w/2,y+h,w*.64,4,0,0,Math.PI*2); c.fill();
      c.fillStyle = g; c.fillRect(x,y,w,h);
      c.fillStyle = "#20132566"; c.fillRect(x,y+7,w,3);
      c.fillStyle = light; c.fillRect(x-2,y,w+4,7);
      c.fillStyle = ribbon; c.fillRect(x+w*.4,y,w*.18,h);
      c.strokeStyle = ribbon; c.lineWidth = 3.2;
      [-1,1].forEach(function (d) {
        var m = x+w/2;
        c.beginPath(); c.moveTo(m,y);
        c.bezierCurveTo(m+d*14,y-21,m+d*21,y-1,m,y); c.stroke();
      });
      c.restore();
    }
    present(-87,332,51,39,"#ff4140","#920e20","#ffdd65");
    present(38,325,47,45,"#ffd449","#cf7010","#d91c2c");
    present(-48,350,34,26,"#ffdd88","#d07f18","#c0122a");
    present(4,344,49,32,"#e4253a","#9b0a1a","#ffec92");
    c.restore();
  }

  // Bolas de cristal con anilla, casquillo estriado y motivos dorados.
  function drawBauble(canvas, index, angle) {
    var c = canvas.getContext("2d");
    c.save();
    c.clearRect(0,0,canvas.width,canvas.height);
    c.scale(canvas.width/300,canvas.height/390);
    var shades = [
      ["#ff8594","#e30831","#680520","#ff3a59"],
      ["#92edff","#1384db","#081d70","#42bcff"],
      ["#fff4ac","#ffb41b","#a14304","#ffe582"],
      ["#91ffdc","#00a77b","#003f36","#20dbab"],
      ["#eac0ff","#a338d7","#42136b","#ec85ff"]
    ][index%5];
    var gold = c.createLinearGradient(115,0,185,0);
    ["#a85b0b","#ffcf50","#fff9bf","#eaa024","#fff0a1","#9e5609"].forEach(function (color,i) {
      gold.addColorStop(i/5,color);
    });
    c.strokeStyle = gold; c.lineWidth = 9;
    c.beginPath(); c.ellipse(150,37,22,29,0,0,Math.PI*2); c.stroke();
    c.fillStyle = gold; c.fillRect(115,58,70,43);
    c.fillStyle = "#783d0e85";
    for (var x=119;x<185;x+=10) c.fillRect(x,64,3,28);
    c.fillStyle = gold; c.fillRect(111,55,78,9);
    c.translate(150,229);
    var shine = Math.sin(angle)*29;
    var glass = c.createRadialGradient(-52+shine,-65,0,0,0,141);
    [0,.45,.86,1].forEach(function (v,i) { glass.addColorStop(v,shades[i]); });
    c.fillStyle = glass; c.strokeStyle = "#fff3c994"; c.lineWidth = 3;
    c.beginPath(); c.arc(0,0,141,0,Math.PI*2); c.fill(); c.stroke(); c.clip();
    c.strokeStyle = "#ffeaa0"; c.lineCap = "round";
    if (index%2) {
      // Copo de seis puntas.
      c.save(); c.translate(70*Math.sin(angle),9); c.scale(.55+.45*Math.abs(Math.cos(angle)),1);
      c.lineWidth = 8; c.beginPath();
      for (var n=0;n<6;n++) {
        c.moveTo(0,0); c.lineTo(0,-83);
        c.moveTo(-24,-62); c.lineTo(0,-40); c.lineTo(24,-62);
        c.rotate(Math.PI/3);
      }
      c.stroke(); c.restore();
    } else {
      [-35,24].forEach(function (y) {
        c.lineWidth = 8; c.beginPath(); c.moveTo(-145,y);
        c.quadraticCurveTo(0,y+54,145,y); c.stroke();
      });
      c.fillStyle = "#fff6bf";
      for (var j=-5;j<=5;j++) {
        var a = j*.36 + angle%.36;
        if (Math.abs(a)>Math.PI/2) continue;
        c.save(); c.translate(141*Math.sin(a),27*Math.cos(a)-6);
        c.scale(Math.cos(a),1); c.rotate(Math.PI/4); c.fillRect(-10,-10,20,20); c.restore();
      }
    }
    c.fillStyle = "#ffffffa8"; c.beginPath();
    c.ellipse(-65+shine,-82,42,18,-.63,0,Math.PI*2); c.fill();
    c.fillStyle = "#fff"; c.beginPath(); c.arc(-96+shine,-43,7,0,Math.PI*2); c.fill();
    c.strokeStyle = "#fff9e394"; c.lineWidth = 5; c.beginPath();
    c.arc(0,0,124,.2+shine*.01,1.25+shine*.01); c.stroke();
    c.restore();
  }

  // Los dos mensajes se ven al inicio. El segundo coincide con la entrada de las voces.
  var greetingStart = 2, greetingLength = 12, lyricsStart = 15.9;

  function christmasGreeting(song) {
    var banner = document.createElement("div"), style = document.createElement("style");
    banner.className = "nv-greeting";
    banner.hidden = true;
    banner.lang = "es";
    banner.setAttribute("translate","no");
    banner.setAttribute("role","status");
    banner.innerHTML = '<div><strong>¡Felicidades!</strong> <span>Fuera rencores y que en estos días estemos todos más unidos.</span></div>';
    var sparks = document.createElement("div");
    sparks.className = "nv-sparks";
    sparks.setAttribute("aria-hidden","true");
    for (var i=0;i<24;i++) {
      var spark = document.createElement("i"), angle = i*Math.PI/12;
      spark.style.cssText = "left:"+ (50+49*Math.cos(angle)) +"%;top:"+ (50+50*Math.sin(angle)) +"%;"
        + "font-size:"+(i%3===0 ? 1.4 : i%2 ? .72 : 1)+"em";
      sparks.appendChild(spark);
    }
    banner.appendChild(sparks);
    style.textContent = `
      .nv-greeting {
        position:fixed; z-index:10; top:50%; left:50%; width:min(80vw,780px);
        transform:translate(-50%,-50%); pointer-events:none; text-align:center;
        color:#fff9df; filter:drop-shadow(0 10px 18px #21020dad);
      }
      .nv-greeting::before,.nv-greeting::after {
        content:""; position:absolute; width:15%; height:76%; top:22%; left:-11%;
        background:linear-gradient(100deg,#ce2134,#830620 54%,#490316 77%);
        border-block:3px solid #ffc95e;
        clip-path:polygon(0 0,100% 0,100% 100%,0 100%,25% 50%);
      }
      .nv-greeting::after { left:auto; right:-11%; transform:scaleX(-1) }
      .nv-greeting > div:first-child {
        position:relative; z-index:1; border-radius:18px; border:3px solid #ffdc80;
        padding:clamp(18px,3.8vh,38px) 5%; outline:1px solid #ffdf97; outline-offset:-9px;
        background:radial-gradient(ellipse at 50% 0%,#d12137,#990b25 60%,#68041c);
        box-shadow:inset 0 0 20px #4f041c,0 6px 12px #40011280;
      }
      .nv-greeting strong {
        display:block; white-space:nowrap; font:italic 700 clamp(38px,min(8.4vw,12vh),82px)/1.14 Georgia,serif;
        opacity:var(--title); transform:translateY(calc((1 - var(--title))*14px));
        color:#ffe189; background:linear-gradient(112deg,transparent 42%,#fff 50%,transparent 58%) var(--shine) 0/250% 100% no-repeat,
          linear-gradient(#fffde2 15%,#ffe793 42%,#ffb832 72%,#fff5b0 95%);
        background-clip:text; -webkit-text-fill-color:transparent; filter:drop-shadow(0 3px 1px #680218);
      }
      .nv-greeting strong::before,.nv-greeting strong::after {
        content:"✦"; font:normal .4em Georgia,serif; vertical-align:middle; margin:0 .42em;
        -webkit-text-fill-color:#fff1ac;
      }
      .nv-greeting span {
        display:block; margin:.38em auto 0; max-width:32ch; text-wrap:balance;
        opacity:var(--message); transform:translateY(calc((1 - var(--message))*14px));
        font:600 clamp(20px,min(3.6vw,5.3vh),36px)/1.25 Georgia,serif; text-shadow:0 2px 3px #59031b;
      }
      .nv-sparks {
        position:absolute; inset:0; z-index:2; color:#fff9ce; font-size:clamp(14px,2.1vw,30px);
        text-shadow:0 0 5px #ffbd24,0 0 12px #f68000; opacity:var(--glow);
        transform:scale(var(--spread));
      }
      .nv-sparks i { position:absolute; transform:translate(-50%,-50%); font-style:normal }
      .nv-sparks i::before { content:"✦" }
      @media(max-width:600px) {
        .nv-greeting { width:92vw; top:54% }
        .nv-greeting::before,.nv-greeting::after { display:none }
        .nv-greeting strong { font-size:10vw }
        .nv-greeting span { font-size:clamp(18px,5.4vw,25px) }
      }
      @media(max-height:440px) {
        .nv-greeting > div:first-child { padding:12px 4% }
        .nv-greeting strong { font-size:min(9vw,12vh) }
        .nv-greeting span { font-size:min(4vw,6vh) }
      }`;
    document.head.appendChild(style);
    document.body.appendChild(banner);
    function ramp(x) {
      x = Math.max(0,Math.min(1,x));
      return x*x*(3-2*x);
    }
    var resting = false;
    return function (reduced) {
      // Usar el reloj del MP3 para respetar pausas y repeticiones.
      var t = song.currentTime - greetingStart, duration = greetingLength;
      if (!(t >= 0 && t < duration) || song.error) {
        if (!banner.hidden) banner.hidden = true;
        resting = false;
        return;
      }
      if (banner.hidden) banner.hidden = false;
      var still = reduced || (t >= 2.8 && t <= duration-.8);
      if (still && resting) return;
      resting = still;
      var reveal = reduced ? 3 : t;
      var burst = ramp((reveal-.55)/1.9);
      var opening = 1-.94*Math.pow(1-Math.min(1,reveal/.95),3);
      banner.style.setProperty("--title",ramp((reveal-.42)/.55));
      banner.style.setProperty("--message",ramp((reveal-.85)/.64));
      banner.style.setProperty("--shine",(100-100*ramp((reveal-1)/1.75))+"%");
      banner.style.setProperty("--spread",.88+.4*burst);
      banner.style.setProperty("--glow",Math.sin(burst*Math.PI));
      var fade = reduced ? 1 : Math.min(1,t/.3,(duration-t)/.8);
      banner.style.opacity = fade;
      banner.style.transform = "translate(-50%,-50%) scaleX("+opening+") scale("+(1-.32*Math.pow(1-fade,2))+")";
    };
  }

  // Las dos celebraciones comparten una capa que se activa solo durante los mensajes.
  function celebration(song) {
    var card = document.createElement("div"), style = document.createElement("style");
    card.className = "nv-year"; card.hidden = true; card.lang = "es";
    card.setAttribute("role","status"); card.setAttribute("translate","no");
    card.innerHTML = '<div>¡Feliz Navidad y Próspero Año <b>2027!</b></div>'
      + '<p>Que nunca nos falten amigos, ilusión y una buena partida de ajedrez.</p>'
      + '<strong>APEJUPO CHESS CLUB</strong>';
    style.textContent = `
      .nv-year {
        position:fixed; z-index:10; left:50%; top:51%; width:min(92vw,730px);
        pointer-events:none; text-align:center; box-sizing:border-box;
        border:2px solid #ffda7c; border-radius:36px 8px; padding:clamp(22px,4vh,44px) 5px;
        outline:1px solid #ddaf55; outline-offset:-9px;
        background:radial-gradient(ellipse at 50% 0%,#14574c,#04382f 58%,#032322);
        color:#fff9dd; box-shadow:0 12px 38px #03141c99,0 0 32px #ffcd6359,inset 0 0 36px #001c23;
        font:italic 700 clamp(18px,min(5.05vw,5.9vh),41px)/1.15 Georgia,serif;
        text-wrap:balance; padding-inline:16px;
      }
      .nv-year b {
        display:block; font:700 clamp(62px,min(18vw,16vh),130px)/1 Georgia,serif;
        background:linear-gradient(112deg,transparent 42%,white 50%,transparent 58%) var(--shine) 0/250% 100% no-repeat,
          linear-gradient(#fffadd 5%,#ffe48e 46%,#ee9d2a 76%,#ffe9a8 95%);
        background-clip:text; -webkit-text-fill-color:transparent; filter:drop-shadow(0 3px 1px #021d16);
      }
      .nv-year p {
        font:normal clamp(17px,min(4.9vw,3.8vh),29px)/1.23 Georgia,serif;
        max-width:min(36ch,90%); text-wrap:balance; margin:.48em auto .8em; color:#fffaf0;
      }
      .nv-year strong {
        color:#ffdc81; letter-spacing:.18em; font:700 clamp(11px,min(3vw,2.1vh),17px)/1.2 Arial,sans-serif;
        display:flex; align-items:center; justify-content:center; gap:1em;
      }
      .nv-year strong::before,.nv-year strong::after {
        content:""; height:1px; width:10%; background:#dbb35f;
      }
      @media(max-height:460px){
        .nv-year {top:56%; padding:14px 16px; font-size:min(5.05vw,6vh)}
        .nv-year b {font-size:15vh} .nv-year p {font-size:4.7vh;max-width:90%}
      }`;
    document.head.appendChild(style); document.body.appendChild(card);
    var layer = document.createElement("canvas"), c = layer.getContext("2d");
    layer.setAttribute("aria-hidden","true"); layer.hidden = true;
    layer.style.cssText = "position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9";
    document.body.appendChild(layer);
    var width, height, lastTime = -1;
    var trails = Array.from({length:56},function (_,n) {
      var angle = n*2.4, speed = .45+Math.random()*.55;
      return [Math.cos(angle)*speed,Math.sin(angle)*speed,Math.random()*6.28];
    });
    function fireworks(t) {
      var radius = Math.min(width*.25,height*.25,202);
      for (var n=0;n<9;n++) {
        var age = t-.25-n*1.14;
        if (age<0 || age>2.65) continue;
        var x = width*(n%2 ? .84 : .16);
        var y = height*[.27,.23,.73,.77,.21,.76,.72,.26,.24][n];
        if (age<.55) {
          var lift = height-(height-y)*(1-Math.pow(1-age/.55,1.5));
          var tail = c.createLinearGradient(x,lift,x,lift+68);
          tail.addColorStop(0,"#fff4bf"); tail.addColorStop(1,"#ffaa2300");
          c.fillStyle = tail; c.fillRect(x-1,lift,3,68);
          continue;
        }
        var a = age-.55, dist = radius*(1-Math.exp(-2.2*a));
        c.save(); c.translate(x,y); c.lineCap = "round";
        trails.forEach(function (v,i) {
          var px = dist*v[0], py = dist*v[1]+a*a*radius*.2;
          c.globalAlpha = Math.max(0,1-a/2.1)*(.78+.22*Math.sin(v[2]+a*10));
          c.strokeStyle = i%3 ? "#ffcc58" : "#fff3c1";
          c.lineWidth = i%4 ? 1.5 : 2.6;
          c.beginPath(); c.moveTo(px,py);
          c.lineTo(px-v[0]*(radius-dist)*.26,py-v[1]*(radius-dist)*.26-a*5); c.stroke();
          c.fillStyle = "#fffbe1"; c.fillRect(px-1.4,py-1.4,2.8,2.8);
        });
        c.restore();
      }
    }
    var shower = Array.from({length:95},function (_,i) {
      return {x:Math.random(),y:Math.random(),speed:.09+Math.random()*.13,
        phase:Math.random()*6.28,size:Math.random(),symbol:i%5 ? "✦" : "♚♛♜♝♞♟"[i%6]};
    });
    function goldRain(t) {
      c.save();
      c.globalAlpha = Math.min(1,t,16-t);
      c.fillStyle = "#07132570"; c.fillRect(0,0,width,height);
      c.textAlign = "center"; c.textBaseline = "middle";
      shower.forEach(function (p,i) {
        var piece = i%5===0, sway = p.phase+t*.85;
        var x = width*p.x + Math.sin(sway)*24;
        var y = ((p.y+t*p.speed)%1)*(height+100)-50;
        var size = (piece ? 28+p.size*20 : 6+p.size*17)*Math.min(1,width/590+.3);
        c.save(); c.translate(x,y); c.rotate(piece ? .36*Math.sin(sway) : sway);
        c.globalAlpha *= piece ? .98 : .62+.36*Math.sin(sway*3);
        c.font = size+'px "Segoe UI Symbol",serif';
        var gold = c.createLinearGradient(0,-size/2,0,size/2);
        gold.addColorStop(0,"#fffadb"); gold.addColorStop(.52,"#ffdf77"); gold.addColorStop(1,"#e59319");
        c.fillStyle = gold; c.shadowColor = piece ? "#542301" : "#ffad30";
        c.shadowBlur = piece ? 3 : 7; c.fillText(p.symbol,0,0); c.restore();
      });
      c.restore();
    }
    return function (reduced) {
      var greetingTime = song.currentTime-greetingStart, yearTime = song.currentTime-lyricsStart;
      var showYear = yearTime>=0 && yearTime<16 && !song.error;
      if (showYear) {
        if (card.hidden) card.hidden = false;
        var alpha = reduced ? 1 : Math.min(1,yearTime/1.1,(16-yearTime)/1.25);
        card.style.opacity = alpha;
        card.style.transform = "translate(-50%,-50%) scale("+(.86+alpha*.14)+")";
        card.style.setProperty("--shine",reduced ? "0%" : (100-100*((yearTime/4)%1))+"%");
      } else if (!card.hidden) card.hidden = true;
      if (reduced || song.error || !(showYear || greetingTime>=0 && greetingTime<greetingLength)) {
        if (!layer.hidden) layer.hidden = true;
        lastTime = -1; return;
      }
      if (Math.abs(song.currentTime-lastTime)<.032 && width===innerWidth && height===innerHeight) return;
      lastTime = song.currentTime;
      if (width!==innerWidth || height!==innerHeight) {
        var ratio = Math.min(1.5,devicePixelRatio || 1);
        width = innerWidth; height = innerHeight;
        layer.width = width*ratio; layer.height = height*ratio; c.setTransform(ratio,0,0,ratio,0,0);
      }
      if (layer.hidden) layer.hidden = false;
      c.clearRect(0,0,width,height);
      if (showYear) goldRain(yearTime);
      else fireworks(greetingTime);
    };
  }

  // Frases en carteles que bajan como los adornos y vuelven a empezar (traducciones en data/i18n/en.json).
  var phrases = [
    ["♚", "¡Jaque a la tristeza!", "Que estas fiestas las gane la alegría."],
    ["♛", "Tu mejor jugada", "Compartir estos días con quien más quieres."],
    ["♞", "En el tablero, rivales", "Fuera de él, siempre amigos."],
    ["♜", "Deja correr el reloj", "Hoy no hay apuros de tiempo."],
    ["♝", "Gracias, socios", "Cada partida es mejor con vosotros."],
    ["♞", "Siempre hay un tablero para ti", "en Apejupo."],
    ["★", "Por los que están y por los que nos faltan", "Esta partida va por ellos."],
    ["♛", "Este año, ni un mate en contra…", "salvo el de la sobremesa."],
    ["♚", "Queridos Reyes Magos:", "más ELO y menos piezas colgadas."]
  ];
  function fallingPhrases(song) {
    var layer = document.createElement("div"), style = document.createElement("style");
    layer.className = "nv-phrases"; layer.hidden = true;
    layer.setAttribute("aria-hidden","true");
    style.textContent = `
      .nv-phrases { position:fixed; inset:0; z-index:8; overflow:hidden; pointer-events:none; transition:opacity .8s }
      .nv-phrase {
        --a:#d32840; --b:#8d0d26; --c:#560317;
        position:absolute; left:0; top:0; width:min(80vw,340px); padding-top:74px; box-sizing:border-box;
        text-align:center; transform-origin:50% 0; will-change:transform;
      }
      .nv-phrase:nth-child(even) { --a:#1c7a5c; --b:#07493a; --c:#02251f }
      .nv-phrase::before {
        content:""; position:absolute; left:50%; top:0; width:2px; height:34px; margin-left:-1px;
        background:linear-gradient(#ffe9a800,#ffdc81);
      }
      .nv-phrase i {
        position:absolute; z-index:1; left:50%; top:30px; width:60px; height:60px; margin-left:-30px; box-sizing:border-box;
        display:grid; place-items:center; border:3px solid #fff0b4; border-radius:50%;
        font:normal 35px/1 "Segoe UI Symbol","Noto Sans Symbols 2",serif; color:#5a2a03;
        background:radial-gradient(circle at 35% 28%,#fffbe0,#ffd767 45%,#d88a18);
        box-shadow:0 3px 8px #0007,inset 0 -3px 6px #9d570c80;
      }
      .nv-phrase div {
        position:relative; padding:28px 22px 22px; border:3px solid #ffdc80; border-radius:30px 8px;
        outline:1px solid #ffdf97b0; outline-offset:-10px;
        background:radial-gradient(ellipse at 50% 0%,var(--a),var(--b) 62%,var(--c));
        box-shadow:0 10px 24px #0008,0 0 22px #ffcd6350,inset 0 0 22px #0005;
      }
      .nv-phrase div::before,.nv-phrase div::after {
        content:"✦"; position:absolute; top:12px; left:20px; color:#ffe9a3; font:15px/1 serif; text-shadow:0 0 8px #ffbd24;
      }
      .nv-phrase div::after { left:auto; right:20px; top:auto; bottom:12px }
      .nv-phrase strong {
        display:block; font:italic 700 27px/1.16 Georgia,serif; text-wrap:balance;
        color:#ffe189; background:linear-gradient(#fffde2 10%,#ffe793 50%,#ffc04a 95%);
        background-clip:text; -webkit-background-clip:text; -webkit-text-fill-color:transparent; filter:drop-shadow(0 2px 1px #0008);
      }
      .nv-phrase span {
        display:block; margin-top:8px; font:600 19px/1.28 Georgia,serif; color:#fffaf0; text-wrap:balance; text-shadow:0 1px 3px #000a;
      }
      @media(max-width:600px) { .nv-phrase { width:min(76vw,300px) } .nv-phrase strong { font-size:24px } .nv-phrase span { font-size:18px } }
      @media(max-height:460px) { .nv-phrase { padding-top:40px } .nv-phrase::before { height:6px } .nv-phrase i { top:2px; width:50px; height:50px; margin-left:-25px; font-size:28px }
        .nv-phrase div { padding:18px 18px 12px } .nv-phrase strong { font-size:20px } .nv-phrase span { font-size:16px; margin-top:4px } }`;
    document.head.appendChild(style);
    phrases.forEach(function (text) {
      var card = document.createElement("div");
      card.className = "nv-phrase"; card.hidden = true;
      card.innerHTML = "<i>"+text[0]+"</i><div><strong>"+text[1]+"</strong><span>"+text[2]+"</span></div>";
      layer.appendChild(card);
    });
    document.body.appendChild(layer);
    // Cada cartel tarda «fall» segundos en bajar y sale uno cada «gap»: nunca hay más de dos a la vez.
    var gap = 10, fall = 19, clock = 0, before = 0;
    return function (now, reduced) {
      // Los dos mensajes centrales tienen prioridad: mientras se ven, los carteles se apartan y esperan.
      var busy = song.currentTime < lyricsStart+16;
      if (!busy) clock += Math.min(.1,Math.max(0,now-before));
      before = now;
      var off = reduced || !clock;
      if (layer.hidden !== off) layer.hidden = off;
      layer.style.opacity = busy ? 0 : 1;
      if (off || busy) return;
      Array.prototype.forEach.call(layer.children,function (card,i) {
        var age = clock-i*gap, cycle = gap*phrases.length;
        if (age >= 0) age %= cycle;
        var out = age < 0 || age > fall;
        if (card.hidden !== out) card.hidden = out;
        if (out) return;
        var w = card.offsetWidth, h = card.offsetHeight, side = i%2 ? 1 : -1;
        // En pantallas anchas alternan a los lados del árbol; en el móvil, casi centrados.
        var x = innerWidth/2 + side*Math.max(0,Math.min(innerWidth*.32,(innerWidth-w)/2-34)) + Math.sin(age*.55+i)*Math.min(14,innerWidth*.02);
        var y = -h + (innerHeight+h+20)*age/fall;
        card.style.transform = "translate3d("+(x-w/2)+"px,"+y+"px,0) rotate("+(Math.sin(age*.9+i)*3)+"deg)";
      });
    };
  }

  function addChristmasTrees(song) {
    var start = lyricsStart, descent = 30, count = 10;
    var reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    var updateGreeting = christmasGreeting(song), updateCelebration = celebration(song);
    var sky = document.createElement("div"), falling = [];
    sky.className = "nv-trees";
    sky.setAttribute("aria-hidden", "true");
    sky.style.cssText = "position:fixed;inset:0;pointer-events:none;overflow:hidden;z-index:8;"
      + "background:radial-gradient(ellipse at 50% 45%,#011c26a3,#03142685 65%,#05102069)";
    sky.hidden = true;
    document.body.appendChild(sky);
    var movePhrases = fallingPhrases(song); // por delante de los árboles

    // Reutilizar el dibujo de alta resolución para los diez abetos y el final.
    var tree = document.createElement("div"), lights, giftsReady = false;
    tree.className = "nv-tree";
    tree.style.cssText = "position:absolute;left:50%;top:50%;width:min(88vw,64vh,640px);aspect-ratio:300/390;"
      + "transform:translate(-50%,-50%);filter:drop-shadow(0 10px 14px #0006)";
    tree.hidden = true;
    sky.appendChild(tree);
    var fir = document.createElement("canvas"), stars = document.createElement("canvas");
    [fir,stars].forEach(function (layer) {
      layer.width = 600; layer.height = 780;
      layer.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
      tree.appendChild(layer);
    });
    var ctx = stars.getContext("2d");
    ctx.scale(2,2);
    function prepare() {
      if (lights) return;
      lights = decorateTree(fir);
      for (var i = 0; i < count*2; i++) {
        var ball = i >= count, slot = i%count;
        var copy = document.createElement("canvas");
        copy.className = ball ? "nv-bauble" : "nv-fir";
        copy.width = ball ? 160 : 300; copy.height = ball ? 208 : 390;
        copy.style.cssText = "position:absolute;left:0;top:0;width:min(12vw,14vh,130px);height:auto";
        if (ball) drawBauble(copy,slot,slot);
        else {
          var small = copy.getContext("2d");
          small.drawImage(fir,0,0,300,390);
          drawGifts(small,4);
        }
        sky.insertBefore(copy, tree);
        // Parejas separadas media vuelta dentro de cada tipo de adorno.
        var partner = slot >= count/2 ? falling[i-count/2] : null;
        var period = partner ? partner.period : 23.2+Math.random()*4.4;
        // Alternar las bolas con los abetos vecinos en la primera bajada.
        var duration = descent-((slot*3)%5)*1.5;
        if (ball ? !partner : partner) duration -= period/2;
        falling.push({
          canvas: copy, design: ball ? slot : -1, painted: -1,
          lane: (slot+(ball ? .78 : .32)+(Math.random()-.5)*.38)/count,
          size: ball ? .37+Math.random()*.23 : .62+Math.random()*.55,
          phase: Math.random()*Math.PI*2,
          duration: duration, period: period,
          drift: .22 + Math.random()*.4, entry: .15 + Math.random()*.8
        });
      }
    }
    function moveDecorations(t) {
      var base = Math.min(innerWidth*.12,innerHeight*.14,130);
      falling.forEach(function (item) {
        if (item.canvas.hidden !== reduced.matches) item.canvas.hidden = reduced.matches;
        if (reduced.matches) return;
        var w = base*item.size, h = w*1.3, wave = t*item.drift+item.phase;
        if (item.design >= 0 && Math.abs(t-item.painted) >= .065) {
          drawBauble(item.canvas,item.design,item.phase+t*(.66+item.drift));
          item.painted = t;
        }
        var x = item.lane*innerWidth + Math.sin(wave)*w*.55;
        // Reiniciar cada adorno por encima del borde superior a su propia velocidad.
        var margin = w*.08, travel = innerHeight + h + 2*margin;
        var entry = (h*item.entry + margin)/travel;
        var progress = t < item.duration
          ? entry + (1-entry)*t/item.duration
          : ((t-item.duration)%item.period)/item.period;
        var y = progress*travel - h - margin;
        x = Math.max(w*.4,Math.min(innerWidth-w*.4,x));
        item.canvas.style.transform = "translate3d("+(x-base/2)+"px,"+(y+(h-base*1.3)/2)+"px,0)"
          + " scale("+item.size+") rotate("+(Math.sin(wave*.8)*9)+"deg)";
        item.canvas.style.opacity = Math.min(1,.2+t*2);
      });
    }
    var colors = ["#ff244d","#ffcb21","#45faff","#86ff54","#ff509c","#fff6ad"];
    function sparkle(x,y,r) {
      ctx.beginPath(); ctx.moveTo(x,y-r);
      ctx.quadraticCurveTo(x,y,x+r*.7,y); ctx.quadraticCurveTo(x,y,x,y+r);
      ctx.quadraticCurveTo(x,y,x-r*.7,y); ctx.quadraticCurveTo(x,y,x,y-r);
      ctx.fill();
    }
    function twinkle(time) {
      ctx.clearRect(0,0,300,390);
      if (!giftsReady) {
        if (time >= 3.75 || reduced.matches) {
          var base = fir.getContext("2d");
          base.save(); base.setTransform(2,0,0,2,0,0);
          drawGifts(base,4); base.restore(); giftsReady = true;
        } else drawGifts(ctx,time);
      }
      // Pulso medido en el MP3. Cambiar los colores por tramos de guirnalda.
      var beat = reduced.matches ? 0 : (song.currentTime-.164)*123/60;
      var accent = Math.pow(.5+.5*Math.cos(beat*Math.PI*2),3);
      lights.forEach(function (p,i) {
        var pulse = .68*Math.pow(.5+.5*Math.sin(time*3.25+p[2]),2)+.32*accent;
        var shift = Math.floor((beat+p[3])/2);
        var color = colors[(i+shift+colors.length)%colors.length];
        var halo = ctx.createRadialGradient(p[0],p[1],0,p[0],p[1],16);
        halo.addColorStop(0,color); halo.addColorStop(.33,color+"bd"); halo.addColorStop(1,color+"00");
        ctx.globalAlpha = .12+.88*pulse;
        ctx.fillStyle = halo; ctx.fillRect(p[0]-16,p[1]-16,32,32);
        ctx.fillStyle = color; ctx.beginPath(); ctx.arc(p[0],p[1],4,0,Math.PI*2); ctx.fill();
        ctx.fillStyle = "#fff"; ctx.globalAlpha = pulse;
        sparkle(p[0],p[1],3+pulse*8);
      });
      ctx.save();
      ctx.translate(150,44);
      ctx.rotate(.14*Math.sin(time*.85));
      var aura = ctx.createRadialGradient(0,0,2,0,0,43);
      aura.addColorStop(0,"#fffde0"); aura.addColorStop(.4,"#ffe474aa"); aura.addColorStop(1,"#ffca4600");
      ctx.fillStyle = aura; ctx.globalAlpha = .65+.25*accent;
      ctx.fillRect(-44,-44,88,88);
      for (var ray=0;ray<12;ray++) {
        ctx.rotate(Math.PI/6); ctx.beginPath(); ctx.moveTo(-2,3);
        ctx.lineTo(0,ray%2 ? 31 : 48+6*accent); ctx.lineTo(2,3); ctx.fill();
      }
      ctx.fillStyle = "#fffce7"; ctx.shadowColor = "#ffb315"; ctx.shadowBlur = 20;
      ctx.globalAlpha = .85;
      ctx.rotate(.18*Math.sin(time*1.8));
      sparkle(0,0,19+7*Math.sin(time*2.7)+5*accent);
      ctx.restore();
    }

    // Tras la primera vuelta, la animación continúa aunque se repita la canción.
    var finale = false, settled = false, began = 0, fallTime = 0, last = -Infinity, raf = 0;
    function tick() {
      cancelAnimationFrame(raf);
      if (document.hidden) return;
      updateGreeting(reduced.matches);
      updateCelebration(reduced.matches);
      var t = song.currentTime - start, now = performance.now()/1000;
      movePhrases(now,reduced.matches);
      if (!finale && t >= descent) {
        finale = true; began = now; fallTime = t;
        tree.hidden = false;
      }
      if (finale) {
        prepare();
        if (sky.hidden) sky.hidden = false;
        var elapsed = now-began, p = reduced.matches ? 1 : Math.min(1,elapsed/1.1);
        moveDecorations(fallTime + elapsed);
        if (!settled) {
          settled = p === 1;
          tree.style.opacity = Math.min(1,p*2);
          tree.style.transform = "translate(-50%,-50%) scale("+(1-.76*Math.pow(1-p,3))+")";
        }
        if (now-last > .05) { twinkle(reduced.matches ? 0 : elapsed); last = now; }
        if (!reduced.matches) raf = requestAnimationFrame(tick);
        return;
      }
      if (t >= -1.5 && !reduced.matches) prepare();
      sky.hidden = t < 0 || reduced.matches || !!song.error;
      if (!sky.hidden) moveDecorations(t);
      if (!song.paused && !song.error && !reduced.matches && song.currentTime >= greetingStart-.6) raf = requestAnimationFrame(tick);
    }
    function syncTrees() { if (!finale || reduced.matches) tick(); }
    ["timeupdate","playing","pause","seeked","error"].forEach(function (event) {
      song.addEventListener(event,syncTrees);
    });
    document.addEventListener("visibilitychange",tick);
    if (reduced.addEventListener) reduced.addEventListener("change",tick);
    window.addEventListener("resize",syncTrees);
  }

  // ---- Villancico ----
  // Siempre que la música no suena, un altavoz grande en el centro invita a ponerla (vale pulsar cualquier
  // punto de la portada). En cuanto suena, desaparece.
  (function () {
    if (!window.Audio || !actions) return;
    var song = new Audio();
    song.preload = "none";
    song.loop = true;
    song.src = "assets/feliz-navidad.mp3";
    addChristmasTrees(song);
    var b = document.createElement("button"), style = document.createElement("style");
    style.textContent = ".nv-son{position:fixed;z-index:9;left:50%;top:50%;width:88px;height:88px;margin:-44px 0 0 -44px;display:grid;place-items:center;padding:0;border:4px solid #f2b632;border-radius:50%;background:#b3202c;color:#fff;cursor:pointer;box-shadow:0 0 0 6px #f2b63255,0 10px 30px #000a}.nv-son:focus-visible{outline:3px solid #3b82f6;outline-offset:2px}";
    document.head.appendChild(style);
    b.type = "button";
    b.className = "nv-son";
    b.title = "Escuchar el villancico";
    b.setAttribute("aria-label", b.title);
    b.innerHTML = '<svg viewBox="0 0 24 24" width="44" height="44" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11 5 6 9H3v6h3l5 4z"/><path d="m16 9 6 6M22 9l-6 6"/></svg>';
    var sounding = false;
    function show() { if (!sounding && !document.hidden && !b.isConnected) document.body.appendChild(b); }
    song.addEventListener("playing", function () { sounding = true; b.remove(); });
    ["pause", "error"].forEach(function (type) {
      song.addEventListener(type, function () { sounding = false; show(); });
    });
    function sync() {
      if (document.hidden) { song.pause(); return; }
      if (song.paused) {
        var p = song.play();
        if (p && p.catch) p.catch(show); // bloqueado: se reintenta al interactuar
      }
    }
    ["click", "touchend", "keydown"].forEach(function (type) {
      document.addEventListener(type, sync, { capture: true, passive: true });
    });
    document.addEventListener("visibilitychange", function () { sync(); setTimeout(show, 700); });
    addEventListener("pagehide", function () { song.pause(); });
    addEventListener("pageshow", function (e) { if (e.persisted) sync(); });
    sync();
    setTimeout(show, 700); // margen para no enseñarlo un instante si la música arranca sola
  })();

  // ---- Copos ----
  var calm = window.matchMedia("(prefers-reduced-motion: reduce)");
  var canvas = document.createElement("canvas"), g = canvas.getContext("2d");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:9;pointer-events:none"; // bajo la cabecera (10), para no tapar el menú
  document.body.appendChild(canvas);
  var W = 0, H = 0, flakes = [], frame = 0, last = 0, sprite = document.createElement("canvas");
  // Un solo dibujo para todos los copos: blanco con borde azulado, para que se vea sobre fondo oscuro y claro.
  (function () {
    var p = sprite.getContext("2d"); sprite.width = sprite.height = 40; p.scale(.625, .625); p.translate(32, 32); p.lineCap = "round";
    [["#5f86b8", 6.5], ["#ffffff", 3.2]].forEach(function (pen) {
      p.strokeStyle = pen[0]; p.lineWidth = pen[1]; p.beginPath();
      for (var i = 0; i < 6; i++) {
        p.moveTo(0, 0); p.lineTo(0, -27); p.moveTo(-7, -24); p.lineTo(0, -17); p.lineTo(7, -24); p.moveTo(-6, -15); p.lineTo(0, -9); p.lineTo(6, -15); p.rotate(Math.PI / 3);
      }
      p.stroke();
    });
  })();
  function flake(anywhere) {
    var depth = Math.pow(Math.random(),1.7), size = 4+depth*21;
    return { x: Math.random() * W, y: anywhere ? Math.random() * H : -26, size: size,
      speed: 13+depth*55+Math.random()*9, sway: 5+depth*24, phase: Math.random()*6.28,
      turn: (Math.random()-.5)*1.3, alpha: .28+depth*.65 };
  }
  function resize() {
    var ratio = Math.min(2, window.devicePixelRatio || 1), w = innerWidth, h = innerHeight;
    if (W) flakes.forEach(function (f) { f.x *= w / W; });
    W = w; H = h; canvas.width = W * ratio; canvas.height = H * ratio; g.setTransform(ratio, 0, 0, ratio, 0, 0); g.imageSmoothingQuality = "high";
    var count = Math.round(Math.max(24, Math.min(84, W * H / 16500)));
    while (flakes.length < count) flakes.push(flake(true));
    flakes.length = count;
  }
  function draw(now) {
    frame = requestAnimationFrame(draw);
    var dt = Math.min(.05, (now - last) / 1000), s = now / 1000; last = now;
    g.clearRect(0, 0, W, H);
    for (var i = 0; i < flakes.length; i++) {
      var f = flakes[i]; f.y += f.speed * dt;
      if (f.y > H + 20) f = flakes[i] = flake(false);
      g.save(); g.globalAlpha = f.alpha; g.translate(f.x + Math.sin(s * .7 + f.phase) * f.sway, f.y); g.rotate(f.phase + s * f.turn);
      g.drawImage(sprite, -f.size / 2, -f.size / 2, f.size, f.size); g.restore();
    }
  }
  function update() {
    cancelAnimationFrame(frame); g.clearRect(0, 0, W, H);
    if (!calm.matches && !document.hidden) { last = performance.now(); frame = requestAnimationFrame(draw); }
  }
  addEventListener("resize", resize); document.addEventListener("visibilitychange", update);
  if (calm.addEventListener) calm.addEventListener("change", update);
  resize(); update();
  window.ApejupoNieve = true;
})();
