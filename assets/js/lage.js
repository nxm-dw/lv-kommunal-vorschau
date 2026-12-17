/* LV Kommunal – Einsatzlage als Winterkarte (17.12.2026).
   Zeigt, ob gerade ein Einsatz läuft, wie viele Fahrzeuge wo unterwegs sind und
   wie wahrscheinlich ein Einsatz in den nächsten Nächten ist.

   Datenquelle: kleine JSON-Datei. In der Vorschau Beispieldaten aus
   assets/daten/lage.json. Live liefert später ein Skript auf dem Server dieselbe
   Struktur (z. B. lage.php), das die App von LV abfragt. Der Schlüssel bleibt
   auf dem Server.

   WICHTIG: Verzögern und Runden passiert auf dem Server, nie hier im Browser.
   Was in dieser Datei ankommt, kann jeder Besucher im Klartext lesen. Deshalb
   keine genauen Koordinaten, Kennzeichen, Fahrernamen oder Fahrzeugnummern
   ausliefern und die Standorte in zufälliger Reihenfolge schicken.

   Format:
   { "stand": ISO-Zeit der gezeigten Daten, "demo": true|false,
     "verzoegerung": 15,                          (Minuten, nur für den Hinweistext)
     "einsatz": "laeuft" | "bereitschaft" | "keiner", "seit": "02:40",
     "fahrzeuge": { "unterwegs": 17, "gesamt": 29 },
     "gebiete": [ { "name": "Taunusstein", "unterwegs": 4 }, ... ],
     "standorte": [ [50.14, 8.16], ... ],         (Breite auf 0,02°, Länge auf 0,03° gerundet, rund 2 km)
     "prognose": [ { "tag": "Heute Nacht", "prozent": 80, "text": "Reifglätte ab 3 Uhr" }, ... ] }

   Karte: assets/img/lage-relief.webp (Höhendaten) und assets/daten/lage-karte.json
   (Straßen und Flüsse aus OpenStreetMap), beides liegt auf dem eigenen Server.
   Jedes Fahrzeug wird auf die nächste größere Straße gesetzt und pendelt dort
   im Rahmen der Rundung. Die Bewegung ist also angedeutet, keine Ortung. */
(function () {
  "use strict";
  var box = document.getElementById("lage");
  if (!box && !document.getElementById("hero-live")) return;
  var QUELLE = (box && box.getAttribute("data-quelle")) || "assets/daten/lage.json";
  var heimat = box ? (box.getAttribute("data-gebiet") || "") : "";
  var $ = function (id) { return document.getElementById(id); };

  function esc(t) {
    return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  var STUFE = {
    laeuft:       { schl: "erhoeht", wort: "Einsatz läuft", hero: "Winterdienst im Einsatz" },
    bereitschaft: { schl: "gering",  wort: "Bereitschaft",  hero: "Winterdienst in Bereitschaft" },
    keiner:       { schl: "keins",   wort: "Kein Einsatz",  hero: "Aktuell kein Einsatz" }
  };
  /* Name, Breite, Länge */
  var ORTE = [
    ["Taunusstein", 50.1430, 8.1530], ["Idstein", 50.2189, 8.2704], ["Bad Schwalbach", 50.1408, 8.0703],
    ["Bad Camberg", 50.2985, 8.2669], ["Wiesbaden", 50.0826, 8.2400], ["Limburg", 50.3833, 8.0667],
    ["Mainz", 49.9929, 8.2473], ["Frankfurt", 50.1109, 8.6821], ["Offenbach", 50.0956, 8.7761]
  ];

  function uhrzeit(iso) {
    var d = new Date(iso);
    return isNaN(d) ? "–" : d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) + " Uhr";
  }

  /* ------------------------------------------------------------ Texte */
  function zeigeHero(d, s) {
    var kasten = $("hero-live"), punkt = $("hero-live-punkt"), text = $("hero-live-text");
    if (!kasten || !punkt || !text) return;
    var zusatz = d.einsatz === "laeuft" ? d.fahrzeuge.unterwegs + " Fahrzeuge unterwegs"
      : (d.prognose && d.prognose[0] ? d.prognose[0].tag + " " + d.prognose[0].prozent + " % Einsatzwahrscheinlichkeit" : "");
    punkt.setAttribute("data-stufe", s.schl);
    text.innerHTML = esc(s.hero) + (zusatz ? '<span class="hero-live-ort"> · ' + esc(zusatz) + "</span>" : "");
    kasten.setAttribute("data-da", "true");
  }

  function zeige(d) {
    var s = STUFE[d.einsatz] || STUFE.keiner;
    d.fahrzeuge = d.fahrzeuge || { unterwegs: 0, gesamt: 0 };
    d.gebiete = d.gebiete || [];
    zeigeHero(d, s);
    if (!box) return;

    $("lage-status").innerHTML = '<span class="radar-punkt" data-stufe="' + s.schl + '"></span><strong>' + esc(s.wort) + "</strong>" +
      (d.seit && d.einsatz === "laeuft" ? "<span>seit " + esc(d.seit) + "&nbsp;Uhr</span>" : "");
    $("lage-zahl").innerHTML = '<span class="lage-gross">' + esc(d.fahrzeuge.unterwegs) + "</span><span>von " + esc(d.fahrzeuge.gesamt) +
      " Fahrzeugen sind&nbsp;unterwegs</span>";
    $("lage-orte").innerHTML = d.gebiete.map(function (g) {
      return '<li><button type="button" data-ort="' + esc(g.name) + '" aria-pressed="false"' + (g.unterwegs ? "" : ' class="ist-leer"') + "><span>" +
        esc(g.name) + "</span><b>" + esc(g.unterwegs) + "</b></button></li>";
    }).join("");
    $("lage-prognose").innerHTML = (d.prognose || []).map(function (p) {
      var stufe = p.prozent >= 70 ? "hoch" : p.prozent >= 40 ? "mittel" : "niedrig";
      return '<li data-stufe="' + stufe + '"><span class="lage-prozent">' + esc(p.prozent) + '<small>&nbsp;%</small></span>' +
        '<span class="lage-tag">' + esc(p.tag) + '</span><span class="lage-text-klein">' + esc(p.text || "") + "</span>" +
        '<span class="lage-balken" aria-hidden="true"><span data-breite="' + Math.max(0, Math.min(100, p.prozent)) + '"></span></span></li>';
    }).join("");
    box.querySelectorAll("[data-breite]").forEach(function (e) { e.style.width = e.getAttribute("data-breite") + "%"; });
    $("lage-stand").innerHTML = "Stand " + esc(uhrzeit(d.stand)) + (d.verzoegerung ? ", rund " + esc(d.verzoegerung) + " Minuten zeitversetzt" : "") +
      (d.demo ? ". Beispieldaten, die Anbindung an unsere GPS-App&nbsp;folgt" : "") + ".";
    starteKarte(d);
  }

  /* ------------------------------------------------------------ Karte */
  function starteKarte(d) {
    var huelle = $("lage-karte"), leinwand = $("lage-canvas"), marken = $("lage-marken");
    if (!huelle || !leinwand || !leinwand.getContext) return;
    var gestartet = false;
    function los() {
      if (gestartet) return; gestartet = true;
      var bild = new Image();
      var bildDa = new Promise(function (ok, nein) { bild.onload = ok; bild.onerror = nein; });
      bild.src = "assets/img/lage-relief.webp";
      Promise.all([fetch("assets/daten/lage-karte.json").then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); }), bildDa])
        .then(function (a) { baue(a[0], bild); })
        .catch(function () { huelle.setAttribute("data-fehlt", "true"); });
    }
    if ("IntersectionObserver" in window) {
      var io = new IntersectionObserver(function (e) { if (e[0].isIntersecting) { io.disconnect(); los(); } }, { rootMargin: "700px" });
      io.observe(huelle);
    } else los();

    function baue(k, bild) {
      var B = 100000, ctx = leinwand.getContext("2d");
      var sparsam = matchMedia("(prefers-reduced-motion: reduce)").matches;
      var mX = function (lon) { return (lon + 180) / 360; };
      var mY = function (lat) { return (1 - Math.asinh(Math.tan(lat * Math.PI / 180)) / Math.PI) / 2; };
      var f = B / (mX(k.e) - mX(k.w));
      var welt = function (lat, lon) { return { x: (mX(lon) - mX(k.w)) * f, y: (mY(lat) - mY(k.n)) * f }; };
      var BH = (mY(k.s) - mY(k.n)) * f;

      function punkte(a) {
        var r = [], x = 0, y = 0;
        for (var i = 0; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; r.push({ x: x, y: y }); }
        return r;
      }
      function pfad(listen) {
        var p = new Path2D();
        listen.forEach(function (l) { l.forEach(function (q, i) { if (i) p.lineTo(q.x, q.y); else p.moveTo(q.x, q.y); }); });
        return p;
      }
      var autobahn = k.autobahn.map(function (a) { return { ref: a[0], p: punkte(a[1]) }; });
      var netz = { trunk: k.strassen.trunk.map(punkte), primary: k.strassen.primary.map(punkte), secondary: k.strassen.secondary.map(punkte) };
      var P = { autobahn: pfad(autobahn.map(function (a) { return a.p; })), trunk: pfad(netz.trunk), primary: pfad(netz.primary), secondary: pfad(netz.secondary) };
      var fluss = {}; k.fluesse.forEach(function (a) { (fluss[a[0]] = fluss[a[0]] || []).push(punkte(a[1])); });
      var BREIT = { Rhein: 6.5, Main: 4.2, Lahn: 2.6 };
      var fluesse = Object.keys(fluss).map(function (n) { return { p: pfad(fluss[n]), b: BREIT[n] || 1.3 }; });

      var orte = ORTE.map(function (o) {
        var g = d.gebiete.filter(function (x) { return x.name === o[0]; })[0];
        var w = welt(o[1], o[2]); return { name: o[0], x: w.x, y: w.y, n: g ? g.unterwegs : 0 };
      });

      /* --- Fahrzeuge auf die nächste größere Straße setzen */
      var wege = autobahn.map(function (a) { return { p: a.p, g: 1.15 }; })
        .concat(netz.trunk.map(function (p) { return { p: p, g: 1 }; }), netz.primary.map(function (p) { return { p: p, g: 1 }; }), netz.secondary.map(function (p) { return { p: p, g: 1.1 }; }));
      wege.forEach(function (w) {
        w.l = [0];
        for (var i = 1; i < w.p.length; i++) w.l.push(w.l[i - 1] + Math.hypot(w.p[i].x - w.p[i - 1].x, w.p[i].y - w.p[i - 1].y));
        w.lang = w.l[w.l.length - 1];
      });
      function auf(w, s) {
        s = Math.max(0, Math.min(w.lang, s));
        var a = 0, b = w.l.length - 1;
        while (b - a > 1) { var m = (a + b) >> 1; if (w.l[m] <= s) a = m; else b = m; }
        var t = (s - w.l[a]) / ((w.l[b] - w.l[a]) || 1), p = w.p[a], q = w.p[b];
        return { x: p.x + (q.x - p.x) * t, y: p.y + (q.y - p.y) * t };
      }
      var wagen = [];
      (d.standorte || []).forEach(function (st, nr) {
        var z = welt(st[0], st[1]), best = null;
        wege.forEach(function (w) {
          if (w.lang < 3 * k.km) return;
          for (var i = 1; i < w.p.length; i++) {
            var a = w.p[i - 1], b = w.p[i], dx = b.x - a.x, dy = b.y - a.y;
            var t = Math.max(0, Math.min(1, ((z.x - a.x) * dx + (z.y - a.y) * dy) / ((dx * dx + dy * dy) || 1)));
            var x = a.x + dx * t, y = a.y + dy * t, e = Math.hypot(x - z.x, y - z.y) * w.g;
            /* Abstand zu schon gesetzten Fahrzeugen halten */
            wagen.forEach(function (v) { var n = Math.hypot(x - v.mx, y - v.my); if (n < 5 * k.km) e += (5 * k.km - n) * 1.6; });
            if (!best || e < best.e) best = { e: e, w: w, s: w.l[i - 1] + t * (w.l[i] - w.l[i - 1]), x: x, y: y };
          }
        });
        if (!best) return;
        var r = 1.3 * k.km, von = Math.max(0, best.s - r), bis = Math.min(best.w.lang, best.s + r);
        wagen.push({ w: best.w, von: von, bis: bis, mx: best.x, my: best.y, takt: 15000 + (nr * 2713) % 7000, vers: (nr * 0.381) % 1 });
      });
      /* Ort im Streckenabschnitt: hin, kurz stehen, zurück */
      function ort(v, zeit) {
        var u = (zeit / v.takt + v.vers) % 1, hin = u < 0.5, t = (hin ? u : u - 0.5) / 0.5;
        t = Math.max(0, Math.min(1, (t - 0.04) / 0.92)); t = t * t * (3 - 2 * t) * 0.35 + t * 0.65;
        return { s: hin ? v.von + (v.bis - v.von) * t : v.bis - (v.bis - v.von) * t, r: hin ? 1 : -1, start: hin ? v.von : v.bis };
      }

      /* --- Kamera */
      var W = 0, H = 0, dpr = 1, kam = { x: 0, y: 0, z: 0.01 }, ziel = null, fokus = heimat || null, ruhe = null, kanvasRuhe = document.createElement("canvas");
      function breit() { return getComputedStyle(huelle).position === "absolute"; }
      /* rechte Kante der Textspalte: links davon soll nichts Wichtiges liegen */
      function textrand() { return $("lage-orte").getBoundingClientRect().right - huelle.getBoundingClientRect().left; }
      function wagenmass() { return !breit() ? .66 : W < 1200 ? .78 : 1; }
      function rahmen() {
        return breit() ? { l: textrand() + 80, r: W - 70, o: 80, u: H - 210 } : { l: 62, r: W - 58, o: 46, u: H - 62 };
      }
      function ansicht(name) {
        var r = rahmen(), b = r.r - r.l, h = r.u - r.o, z, cx, cy;
        var xs = orte.map(function (o) { return o.x; }), ys = orte.map(function (o) { return o.y; });
        var x0 = Math.min.apply(0, xs), x1 = Math.max.apply(0, xs), y0 = Math.min.apply(0, ys), y1 = Math.max.apply(0, ys);
        z = Math.min(b / (x1 - x0), h / (y1 - y0)); cx = (x0 + x1) / 2; cy = (y0 + y1) / 2;
        var o = name && orte.filter(function (q) { return q.name === name; })[0];
        if (o) { z *= 1.9; cx = o.x; cy = o.y; }
        /* Auf breiten Schirmen darf die Karte erst hinter der Textspalte beginnen, dort ist es ohnehin dunkel */
        var frei = breit() ? textrand() * .55 : 0;
        z = Math.max(z, (W - frei) / B, H / BH);
        var k2 = { z: z, x: cx - (r.l + b / 2) / z, y: cy - (r.o + h / 2) / z };
        k2.x = Math.max(-frei / z, Math.min(B - W / z, k2.x)); k2.y = Math.max(0, Math.min(BH - H / z, k2.y));
        return k2;
      }
      function groesse() {
        var q = huelle.getBoundingClientRect();
        if (!q.width) return;
        W = q.width; H = q.height; dpr = Math.min(2, window.devicePixelRatio || 1);
        leinwand.width = kanvasRuhe.width = Math.round(W * dpr); leinwand.height = kanvasRuhe.height = Math.round(H * dpr);
        kam = ansicht(fokus); ziel = null; ruhe = null; setzeMarken(); male(performance.now());
      }

      function grund(c) {
        var z = kam.z * dpr, g = breit() ? 1 : 0.72;
        c.setTransform(1, 0, 0, 1, 0, 0); c.fillStyle = "#0A1822"; c.fillRect(0, 0, leinwand.width, leinwand.height);
        c.setTransform(z, 0, 0, z, -kam.x * z, -kam.y * z);
        c.imageSmoothingQuality = "high"; c.drawImage(bild, 0, 0, B, BH);
        c.lineCap = c.lineJoin = "round";
        var strich = function (p, farbe, b) { c.strokeStyle = farbe; c.lineWidth = b * g / kam.z; c.stroke(p); };
        fluesse.forEach(function (w) { strich(w.p, "rgba(6,20,30,.55)", w.b + 2); });
        fluesse.forEach(function (w) { strich(w.p, "#1E86B8", w.b); });
        strich(P.secondary, "rgba(232,244,251,.30)", 0.9);
        strich(P.primary, "rgba(6,20,30,.45)", 2.8); strich(P.primary, "rgba(232,244,251,.55)", 1.3);
        strich(P.trunk, "rgba(6,20,30,.5)", 3.8); strich(P.trunk, "rgba(240,248,252,.75)", 1.9);
        strich(P.autobahn, "rgba(6,20,30,.65)", 5.6); strich(P.autobahn, "#FFFFFF", 3);
        if (kam.x < 0) {
          c.setTransform(dpr, 0, 0, dpr, 0, 0);
          var x0 = -kam.x * kam.z, v = c.createLinearGradient(x0, 0, x0 + 260, 0);
          v.addColorStop(0, "#0A1822"); v.addColorStop(1, "rgba(10,24,34,0)");
          c.fillStyle = "#0A1822"; c.fillRect(0, 0, x0 + 1, H); c.fillStyle = v; c.fillRect(x0, 0, 260, H);
        }
        schilder(c, g);
        /* Ortspunkte liegen unter den Fahrzeugen, damit sie keines verdecken */
        c.setTransform(dpr, 0, 0, dpr, 0, 0);
        orte.forEach(function (o) {
          if (knoepfe[orte.indexOf(o)].hidden) return;
          var x = (o.x - kam.x) * kam.z, y = (o.y - kam.y) * kam.z, q = o.name === fokus ? 7 : 5;
          [[q + 2, "#0A1822"], [q + .6, "#FFFFFF"], [q - 1.6, "#0B7FC4"]].forEach(function (a) { c.fillStyle = a[1]; c.beginPath(); c.arc(x, y, a[0], 0, 7); c.fill(); });
        });
      }
      var SCHILD = [["A 3", 50.335, 8.16], ["A 66", 50.072, 8.43], ["A 3", 50.06, 8.5], ["A 5", 50.24, 8.66], ["A 61", 49.97, 7.95], ["A 45", 50.4, 8.75]];
      function schilder(c, g) {
        c.setTransform(dpr, 0, 0, dpr, 0, 0); c.font = "700 " + 10.5 * Math.max(g, .86) + "px " + getComputedStyle(box).fontFamily; c.textAlign = "center"; c.textBaseline = "middle";
        schildLage().forEach(function (q) {
          var w = c.measureText(q.t).width + 11, x = q.x, y = q.y;
          c.fillStyle = "#FFFFFF"; rund(c, x - w / 2 - 1.5, y - 9.5, w + 3, 19, 5); c.fill();
          c.fillStyle = "#0A4E9B"; rund(c, x - w / 2, y - 8, w, 16, 3.5); c.fill();
          c.fillStyle = "#FFFFFF"; c.fillText(q.t, x, y + .5);
        });
      }
      function schildLage() {
        var r = [];
        SCHILD.forEach(function (s) {
          var z = welt(s[1], s[2]), b = null;
          autobahn.forEach(function (a) {
            if (a.ref.replace(/\s/g, "") !== s[0].replace(/\s/g, "")) return;
            a.p.forEach(function (q) { var e = Math.hypot(q.x - z.x, q.y - z.y); if (!b || e < b.e) b = { e: e, x: q.x, y: q.y }; });
          });
          if (!b || b.e > 9 * k.km) return;
          var x = (b.x - kam.x) * kam.z, y = (b.y - kam.y) * kam.z;
          if (breit() && x < textrand() + 30) return;
          r.push({ t: s[0], x: x, y: y });
        });
        return r;
      }
      function rund(c, x, y, w, h, r) {
        c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
        c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
      }

      /* Räumfahrzeug von oben, Front nach rechts */
      function zeichneWagen(c, blink) {
        var l = c.createLinearGradient(15, 0, 46, 0); l.addColorStop(0, "rgba(255,238,196,.55)"); l.addColorStop(1, "rgba(255,238,196,0)");
        c.fillStyle = l; c.beginPath(); c.moveTo(15, -4); c.lineTo(46, -14); c.lineTo(46, 14); c.lineTo(15, 4); c.closePath(); c.fill();
        c.fillStyle = "rgba(4,11,17,.5)"; rund(c, -17, -5.5, 33, 14, 3); c.fill();
        c.lineWidth = 1.2; c.strokeStyle = "#04121B";
        c.fillStyle = "#009EE0"; rund(c, -17, -6.5, 21, 13, 2); c.fill(); c.stroke();
        c.fillStyle = "#BFE6F8"; rund(c, -14, -2.6, 15, 5.2, 1.2); c.fill();
        c.fillStyle = "#FFFFFF"; rund(c, 4.5, -6.2, 9.5, 12.4, 2.4); c.fill(); c.stroke();
        c.fillStyle = "#16303F"; c.fillRect(10, -4.6, 2.6, 9.2);
        c.strokeStyle = "#04121B"; c.lineWidth = 5; c.beginPath(); c.moveTo(16, -10.5); c.quadraticCurveTo(21, 0, 18.5, 10.5); c.stroke();
        c.strokeStyle = "#22A7F0"; c.lineWidth = 3; c.stroke();
        c.fillStyle = blink ? "#FFB01F" : "#8A5A00"; c.beginPath(); c.arc(7, 0, 2.3, 0, 7); c.fill();
      }

      function male(zeit) {
        if (ziel) {
          var t = Math.min(1, (zeit - ziel.ab) / 1100), e = t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
          var z = ziel.a.z * Math.pow(ziel.b.z / ziel.a.z, e), n = ziel.a.z === ziel.b.z ? e : (1 / z - 1 / ziel.a.z) / (1 / ziel.b.z - 1 / ziel.a.z);
          kam = { z: z, x: ziel.a.x + (ziel.b.x - ziel.a.x) * n, y: ziel.a.y + (ziel.b.y - ziel.a.y) * n };
          ruhe = null; if (t >= 1) { kam = ziel.b; ziel = null; }
          setzeMarken();
        }
        if (ziel) grund(ctx);
        else {
          if (!ruhe) { grund(kanvasRuhe.getContext("2d")); ruhe = true; }
          ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(kanvasRuhe, 0, 0);
        }
        var g = wagenmass(), s2 = dpr * g;
        wagen.forEach(function (v, i) {
          var o = ort(v, zeit), p = auf(v.w, o.s), q = auf(v.w, o.s + o.r * 0.22 * k.km), h = auf(v.w, o.s - o.r * 0.22 * k.km);
          /* Geräumte Spur hinter dem Fahrzeug */
          var lang = Math.min(Math.abs(o.s - o.start), 3 * k.km), st = 14;
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.lineCap = "round";
          for (var j = 0; j < st; j++) {
            var a = auf(v.w, o.s - o.r * lang * j / st), b = auf(v.w, o.s - o.r * lang * (j + 1) / st);
            ctx.strokeStyle = "rgba(34,167,240," + (0.95 * (1 - j / st)).toFixed(3) + ")"; ctx.lineWidth = 5 * g;
            ctx.beginPath(); ctx.moveTo((a.x - kam.x) * kam.z, (a.y - kam.y) * kam.z); ctx.lineTo((b.x - kam.x) * kam.z, (b.y - kam.y) * kam.z); ctx.stroke();
          }
          var ziel2 = Math.atan2(q.y - h.y, q.x - h.x);
          if (v.wk == null || sparsam) v.wk = ziel2;
          var dw = Math.atan2(Math.sin(ziel2 - v.wk), Math.cos(ziel2 - v.wk)); v.wk += dw * .12;
          ctx.setTransform(s2, 0, 0, s2, (p.x - kam.x) * kam.z * dpr, (p.y - kam.y) * kam.z * dpr); ctx.rotate(v.wk);
          zeichneWagen(ctx, sparsam || Math.floor(zeit / 420 + i * .37) % 2 === 0);
        });
      }

      /* --- Ortsmarken: echte Knöpfe über der Karte */
      marken.innerHTML = orte.map(function (o) {
        var n = o.n + (o.n === 1 ? " Fahrzeug" : " Fahrzeuge");
        return '<button type="button" class="lage-marke" data-ort="' + esc(o.name) + '" aria-pressed="false" aria-label="' +
          esc(o.name) + ", " + n + '"><em></em><span>' + esc(o.name) + "<b>" + n + "</b></span></button>";
      }).join("");
      var knoepfe = marken.querySelectorAll("button");
      function setzeMarken() {
        orte.forEach(function (o, i) {
          var x = (o.x - kam.x) * kam.z, y = (o.y - kam.y) * kam.z;
          knoepfe[i].style.transform = "translate(" + x.toFixed(1) + "px," + y.toFixed(1) + "px)";
          knoepfe[i].hidden = x < 4 || x > W - 4 || y < 12 || y > (breit() ? H - 130 : H - 8);
        });
        marken.toggleAttribute("data-faehrt", !!ziel);
        if (!ziel) ordneSchilder();
      }
      /* Sucht für jedes Ortsschild einen Platz, an dem auf der ganzen Fahrstrecke kein
         Fahrzeug darunter durchfährt. Reicht der Platz am Punkt nicht, rückt das
         Schild ab und eine Linie zeigt auf den Ort. */
      function ordneSchilder() {
        var g = wagenmass(), wege2 = [], sperre = [], k0 = huelle.getBoundingClientRect(), treffer = 0;
        wagen.forEach(function (v) {
          for (var j = 0; j <= 8; j++) { var p = auf(v.w, v.von + (v.bis - v.von) * j / 8); wege2.push({ x: (p.x - kam.x) * kam.z, y: (p.y - kam.y) * kam.z, r: 23 * g }); }
        });
        if (breit()) box.querySelectorAll(".lage-innen > *, .lage-fuss").forEach(function (e) {
          var q = e.getBoundingClientRect(); if (q.width) sperre.push({ l: q.left - k0.left, r: q.right - k0.left + 14, o: q.top - k0.top - 6, u: q.bottom - k0.top + 6 });
        });
        box.querySelectorAll(".lage-knopf:not([hidden])").forEach(function (e) {
          var q = e.getBoundingClientRect(); sperre.push({ l: q.left - k0.left - 6, r: q.right - k0.left + 6, o: q.top - k0.top - 6, u: q.bottom - k0.top + 6 });
        });
        var tafeln = schildLage().map(function (q) { return { l: q.x - 21, r: q.x + 21, o: q.y - 12, u: q.y + 12 }; });
        var schneidet = function (a, b, m) { return a.l < b.r + m && a.r > b.l - m && a.o < b.u + m && a.u > b.o - m; };
        var gesetzt = [];
        orte.map(function (o, i) { return { o: o, i: i }; }).sort(function (a, b) { return (b.o.name === fokus) - (a.o.name === fokus) || b.o.n - a.o.n; }).forEach(function (e) {
          var kn = knoepfe[e.i]; if (kn.hidden) return;
          var sp = kn.querySelector("span"), w = sp.offsetWidth, h = sp.offsetHeight, x = (e.o.x - kam.x) * kam.z, y = (e.o.y - kam.y) * kam.z, best = null;
          [11, 24, 38, 54, 72, 92, 115].forEach(function (ab, stufe) {
            for (var n = 0; n < 16; n++) {
              var wi = n * Math.PI / 8, cx = Math.cos(wi), cy = Math.sin(wi);
              /* Mitte des Schildes so, dass sein Rand genau „ab“ Pixel vom Punkt entfernt ist */
              var mx = cx * (ab + w / 2), my = cy * (ab + h / 2), q = { l: x + mx - w / 2, r: x + mx + w / 2, o: y + my - h / 2, u: y + my + h / 2 };
              var kosten = stufe * 3 + (Math.abs(cy) > .1 ? 1 : 0) + (cx < 0 ? .5 : 0), fz = 0;
              if (q.l < 6 || q.r > W - 6 || q.o < 6 || q.u > H - 6 || sperre.some(function (z) { return schneidet(q, z, 0); })) continue;
              if (gesetzt.some(function (z) { return schneidet(q, z, 6); })) continue;
              tafeln.forEach(function (z) { if (schneidet(q, z, 0)) kosten += 20; });
              wege2.forEach(function (z) { var dx = Math.max(q.l - z.x, 0, z.x - q.r), dy = Math.max(q.o - z.y, 0, z.y - q.u); if (dx * dx + dy * dy < z.r * z.r) fz++; });
              orte.forEach(function (z) { var zx = (z.x - kam.x) * kam.z, zy = (z.y - kam.y) * kam.z; if (zx > q.l - 7 && zx < q.r + 7 && zy > q.o - 7 && zy < q.u + 7) kosten += 40; });
              kosten += fz * 25;
              if (!best || kosten < best.k) best = { k: kosten, q: q, fz: fz, mx: mx, my: my };
            }
          });
          if (!best) { kn.hidden = true; return; }
          treffer += best.fz; gesetzt.push(best.q);
          sp.style.transform = "translate(" + (best.mx - w / 2).toFixed(1) + "px," + (best.my - h / 2).toFixed(1) + "px)";
          /* Linie vom Punkt zum nächstgelegenen Rand des Schildes */
          var rx = Math.max(best.q.l + 6, Math.min(x, best.q.r - 6)) - x, ry = Math.max(best.q.o, Math.min(y, best.q.u)) - y;
          if (ry === 0) rx = (rx > 0 ? best.q.l : best.q.r) - x;
          var em = kn.querySelector("em"), lang = Math.hypot(rx, ry);
          em.style.width = (lang > 14 ? lang : 0) + "px"; em.style.transform = "rotate(" + Math.atan2(ry, rx) + "rad)";
        });
        marken.setAttribute("data-treffer", treffer);
      }
      function waehle(name) {
        fokus = fokus === name ? null : name;
        ruhe = null; zeigeWahl();
        var b = ansicht(fokus);
        if (sparsam) { kam = b; ruhe = null; setzeMarken(); male(0); }
        else { ziel = { a: kam, b: b, ab: performance.now() }; if (!laeuft) einzeln(); }
      }
      function zeigeWahl() {
        box.querySelectorAll("[data-ort]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-ort") === fokus)); });
        $("lage-alles").hidden = !fokus;
      }
      box.addEventListener("click", function (e) { var b = e.target.closest("[data-ort]"); if (b) waehle(b.getAttribute("data-ort")); });
      $("lage-alles").addEventListener("click", function () { if (fokus) waehle(fokus); });

      /* --- Ablauf: nur zeichnen, wenn sichtbar und nicht angehalten */
      var laeuft = false, sichtbar = true, halt = sparsam, uhr = 0, letzte = 0;
      function bild2(t) {
        if (!laeuft) return;
        uhr += Math.min(60, t - letzte); letzte = t;
        if (ziel) ziel.ab -= 0;
        zeichneMitUhr(t); requestAnimationFrame(bild2);
      }
      function zeichneMitUhr(t) { /* Kamera nach echter Zeit, Fahrzeuge nach eigener Uhr */
        if (ziel) { var v = ziel.ab; ziel.ab = uhr - (t - v); male(uhr); if (ziel) ziel.ab = v; } else male(uhr);
      }
      function einzeln() { requestAnimationFrame(function n(t) { zeichneMitUhr(t); if (ziel && !laeuft) requestAnimationFrame(n); }); }
      function pruefe() {
        var soll = sichtbar && !halt && !document.hidden;
        if (soll && !laeuft) { laeuft = true; letzte = performance.now(); requestAnimationFrame(bild2); }
        if (!soll) laeuft = false;
      }
      var stopp = $("lage-stopp");
      function zeigeStopp() { stopp.textContent = halt ? "Bewegung starten" : "Bewegung anhalten"; stopp.setAttribute("aria-pressed", String(halt)); }
      if (sparsam) stopp.hidden = true;
      stopp.addEventListener("click", function () { halt = !halt; zeigeStopp(); pruefe(); });
      if ("IntersectionObserver" in window) new IntersectionObserver(function (e) { sichtbar = e[0].isIntersecting; pruefe(); }).observe(huelle);
      document.addEventListener("visibilitychange", pruefe);
      new ResizeObserver(groesse).observe(huelle);
      groesse(); zeigeWahl(); zeigeStopp(); pruefe();
      huelle.setAttribute("data-da", "true");
    }
  }

  fetch(QUELLE, { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(zeige)
    .catch(function () {
      var s = $("lage-status");
      if (s) s.innerHTML = '<span class="fehler">Die Einsatzlage ist gerade nicht abrufbar. Rufen Sie uns gern an:&nbsp;0800&nbsp;811&nbsp;88&nbsp;00.</span>';
    });
})();
