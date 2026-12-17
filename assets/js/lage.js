/* LV Kommunal – Einsatzlage (ersetzt das Glätte-Radar, 24.11.2026).
   Liest eine kleine JSON-Datei mit dem Stand aus der GPS-App und dem
   Winterdienst-Wetterdienst und zeigt daraus:
     - ob gerade ein Einsatz läuft,
     - wie viele Fahrzeuge unterwegs sind, nach Orten,
     - wo sie ungefähr sind (Karte ohne Zoom, seit 17.12.2026),
     - die Einsatzwahrscheinlichkeit der nächsten Nächte.
   In der Vorschau kommen Beispieldaten aus assets/daten/lage.json. Live liefert
   später ein Skript auf dem Server dieselbe Struktur (z. B. lage.php), das die
   App abfragt. Der API-Schlüssel bleibt dabei auf dem Server.

   WICHTIG: Verzögern und Runden passiert auf dem Server, nie hier im Browser.
   Was in dieser Datei ankommt, kann jeder Besucher im Klartext lesen. Deshalb
   keine genauen Koordinaten, Kennzeichen, Fahrernamen oder Fahrzeugnummern
   ausliefern und die Standorte in zufälliger Reihenfolge schicken.

   Format:
   { "stand": ISO-Zeit der gezeigten Daten, "demo": true|false,
     "verzoegerung": 15,                          (Minuten, nur für den Hinweistext)
     "einsatz": "laeuft" | "bereitschaft" | "keiner", "seit": "02:40",
     "fahrzeuge": { "unterwegs": 17, "gesamt": 29 },
     "gebiete": [ { "name": "Taunusstein", "unterwegs": 5 }, ... ],
     "standorte": [ [50.14, 8.16], ... ],         (Breite auf 0,02°, Länge auf 0,03° gerundet, rund 2 km)
     "prognose": [ { "tag": "Heute Nacht", "prozent": 80, "text": "Reifglätte ab 3 Uhr" }, ... ] } */
(function () {
  "use strict";
  var box = document.getElementById("lage");
  var aus = document.getElementById("lage-inhalt");
  var standEl = document.getElementById("lage-stand");
  var QUELLE = (box && box.getAttribute("data-quelle")) || "assets/daten/lage.json";
  var gebiet = box ? (box.getAttribute("data-gebiet") || "") : "";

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

  function uhrzeit(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return "–";
    return d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) + " Uhr";
  }

  /* Karte mit festem Ausschnitt. Absichtlich ohne Straßen und ohne Zoom, damit
     niemand einen Standort genauer ablesen kann, als er geliefert wird. */
  var ORTE = [                                /* Name, Breite, Länge, Seite der Beschriftung */
    ["Taunusstein", 50.1430, 8.1530, "rechts"], ["Idstein", 50.2189, 8.2704, "rechts"], ["Bad Schwalbach", 50.1408, 8.0703, "unten"],
    ["Bad Camberg", 50.2985, 8.2669, "rechts"], ["Wiesbaden", 50.0826, 8.2400, "rechts"], ["Limburg", 50.3833, 8.0667, "rechts"],
    ["Mainz", 49.9929, 8.2473, "rechts"], ["Frankfurt", 50.1109, 8.6821, "oben"], ["Offenbach", 50.0956, 8.7761, "unten"]
  ];
  var RHEIN = [[49.96, 7.89], [50.0, 7.96], [50.0281, 8.05], [50.04, 8.14], [50.035, 8.21], [50.0, 8.27], [49.93, 8.34]];
  var KB = 520, KH = 450, M = 900;            /* Breite, Höhe, Pixel je Breitengrad */
  function pos(lat, lon) {
    return { x: KB / 2 + (lon - 8.405) * 0.641 * M, y: KH / 2 - (lat - 50.185) * M };
  }
  var WAGEN = '<rect x="-12" y="-8.5" width="24" height="17" rx="5.5" fill="#FFB01F" stroke="#0A1822" stroke-width="1.5"/>' +
    '<path d="M-8 -3.5h8v6h-8zM1.5 -1.5h3.2l2.3 2.2v1.8h-5.5z" fill="#0A1822"/>' +
    '<circle cx="-5" cy="3.6" r="1.7" fill="#0A1822"/><circle cx="4" cy="3.6" r="1.7" fill="#0A1822"/>';

  function karte(d) {
    if (!d.standorte || !d.standorte.length) return "";
    var svg = '<svg class="lage-karte" viewBox="0 0 ' + KB + " " + KH + '" role="img" aria-label="Übersichtskarte zwischen Limburg, Mainz und Offenbach mit ' +
      d.standorte.length + ' Fahrzeugen an ungefähren Standorten. Die Anzahl je Ort steht in der Liste darunter.">' +
      '<path d="' + RHEIN.map(function (p, i) { var q = pos(p[0], p[1]); return (i ? "L" : "M") + q.x.toFixed(1) + " " + q.y.toFixed(1); }).join(" ") +
      '" fill="none" stroke="#5CC8F2" stroke-opacity=".22" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>';
    ORTE.forEach(function (o) {
      var q = pos(o[1], o[2]), rechts = o[3] === "rechts";
      svg += '<circle cx="' + q.x.toFixed(1) + '" cy="' + q.y.toFixed(1) + '" r="4.5" fill="#5CC8F2"/>' +
        '<text x="' + (q.x + (rechts ? 11 : 0)).toFixed(1) + '" y="' + (q.y + (rechts ? 5 : o[3] === "oben" ? -12 : 23)).toFixed(1) +
        '" text-anchor="' + (rechts ? "start" : "middle") + '" fill="' + (o[0] === gebiet ? "#5CC8F2" : "#FFFFFF") + '">' + esc(o[0]) + "</text>";
    });
    return svg + d.standorte.map(function () { return "<g>" + WAGEN + "</g>"; }).join("") + "</svg>";
  }

  /* Fahrzeuge setzen. Sie weichen Ortspunkten, Namen und einander aus, die
     Standorte sind ohnehin nur ungefähr. */
  function setzeFahrzeuge(wurzel, standorte) {
    var fest = [];
    wurzel.querySelectorAll(".lage-karte > text").forEach(function (t) {   /* Namen im Rahmen halten */
      var b = t.getBBox(), x = +t.getAttribute("x");
      if (b.x < 8) t.setAttribute("x", x + 8 - b.x);
      else if (b.x + b.width > KB - 8) t.setAttribute("x", x - (b.x + b.width - KB + 8));
    });
    wurzel.querySelectorAll(".lage-karte > circle, .lage-karte > text").forEach(function (e) {
      var b = e.getBBox();
      if (b.width) fest.push({ x: b.x + b.width / 2, y: b.y + b.height / 2, w: b.width / 2, h: b.height / 2 });
    });
    function frei(x, y) {
      return x >= 16 && x <= KB - 16 && y >= 13 && y <= KH - 13 && !fest.some(function (f) {
        return Math.abs(f.x - x) < f.w + 13 && Math.abs(f.y - y) < f.h + 10;
      });
    }
    /* Je Fahrzeug der nächste freie Platz, in wachsenden Kreisen gesucht */
    var ps = standorte.map(function (s) {
      var q = pos(s[0], s[1]), p = null;
      for (var r = 0; r <= 160 && !p; r += 3) {
        for (var w = 0; w < (r ? 24 : 1) && !p; w++) {
          var x = q.x + r * Math.cos(w * Math.PI / 12), y = q.y + r * Math.sin(w * Math.PI / 12);
          if (frei(x, y)) p = { x: x, y: y };
        }
      }
      p = p || q;
      fest.push({ x: p.x, y: p.y, w: 13, h: 9 });
      return p;
    });
    wurzel.querySelectorAll(".lage-karte > g").forEach(function (g, i) {
      g.setAttribute("transform", "translate(" + ps[i].x.toFixed(1) + " " + ps[i].y.toFixed(1) + ")");
    });
  }

  function zeige(d) {
    var s = STUFE[d.einsatz] || STUFE.keiner;
    var f = d.fahrzeuge || { unterwegs: 0, gesamt: 0 };
    var gebiete = d.gebiete || [];
    var k = karte(d);
    var aktiv = gebiete.filter(function (g) { return g.unterwegs > 0; }).length;
    var html =
      '<div class="radar-stufe">' +
        '<span class="radar-punkt" data-stufe="' + s.schl + '"></span>' +
        '<span class="radar-wort">' + esc(s.wort) + "</span>" +
        (d.seit && d.einsatz === "laeuft" ? '<span class="radar-ort">seit ' + esc(d.seit) + " Uhr</span>" : "") +
      "</div>" +
      '<dl class="radar-werte">' +
        '<div class="radar-wert"><dt>Fahrzeuge unterwegs</dt><dd>' + esc(f.unterwegs) + ' <small>von ' + esc(f.gesamt) + "</small></dd></div>" +
        '<div class="radar-wert"><dt>Orte aktiv</dt><dd>' + aktiv + ' <small>von ' + gebiete.length + "</small></dd></div>" +
      "</dl>";
    if (k) {
      html += '<div class="lage-karte-rahmen">' + k + "</div>" +
        '<p class="lage-karte-text">Ungefähre Standorte' + (d.verzoegerung ? ", rund " + esc(d.verzoegerung) + " Minuten&nbsp;zeitversetzt" : "") + "</p>";
    }
    if (gebiete.length) {
      html += '<ul class="lage-gebiete">' + gebiete.map(function (g) {
        var hier = gebiet && g.name === gebiet;
        return '<li' + (hier ? ' class="ist-hier"' : "") + '><span class="lage-name">' + esc(g.name) + (hier ? " <small>Ihr Ort</small>" : "") + "</span>" +
          '<span class="lage-zahl">' + esc(g.unterwegs) + "</span></li>";
      }).join("") + "</ul>";
    }
    if (d.prognose && d.prognose.length) {
      html += '<p class="lage-kopf">Einsatzwahrscheinlichkeit</p><ol class="lage-prognose">' + d.prognose.map(function (p) {
        var stufe = p.prozent >= 70 ? "hoch" : p.prozent >= 40 ? "mittel" : "niedrig";
        return '<li data-stufe="' + stufe + '"><span class="lage-tag">' + esc(p.tag) + "</span>" +
          '<span class="lage-prozent">' + esc(p.prozent) + " %</span>" +
          '<span class="lage-balken" aria-hidden="true"><span style="width:' + Math.max(0, Math.min(100, p.prozent)) + '%"></span></span>' +
          '<span class="lage-text">' + esc(p.text || "") + "</span></li>";
      }).join("") + "</ol>";
    }
    if (d.demo) html += '<p class="lage-demo">Vorschau mit Beispieldaten. Die Anbindung an unsere GPS-App&nbsp;folgt.</p>';
    if (aus) {
      aus.innerHTML = html;
      if (k) setzeFahrzeuge(aus, d.standorte);
    }
    if (standEl) standEl.textContent = uhrzeit(d.stand);

    /* Lebendzeichen im Hero der Winterdienst-Startseite */
    var kasten = document.getElementById("hero-live");
    var punkt = document.getElementById("hero-live-punkt");
    var text = document.getElementById("hero-live-text");
    if (kasten && punkt && text) {
      var zusatz = d.einsatz === "laeuft" ? f.unterwegs + " Fahrzeuge unterwegs"
        : (d.prognose && d.prognose[0] ? d.prognose[0].tag + " " + d.prognose[0].prozent + " % Einsatzwahrscheinlichkeit" : "");
      punkt.setAttribute("data-stufe", s.schl);
      text.innerHTML = esc(s.hero) + (zusatz ? '<span class="hero-live-ort"> · ' + esc(zusatz) + "</span>" : "");
      kasten.setAttribute("data-da", "true");
    }
  }

  if (!box && !document.getElementById("hero-live")) return;
  fetch(QUELLE, { cache: "no-store" })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(zeige)
    .catch(function () {
      if (aus) aus.innerHTML = '<p class="fehler">Die Einsatzlage ist gerade nicht abrufbar. Rufen Sie uns gern an:&nbsp;0800&nbsp;811&nbsp;88&nbsp;00.</p>';
    });
})();
