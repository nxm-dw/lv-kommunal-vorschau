/* Einsatzgebiet festlegen: LV Kommunal hakt je Ort an, welche Leistung dort
   gemacht wird. Karte und Liste zeigen denselben Stand, jede Änderung geht
   sofort an den Speicher (Worker „lv-einsatzgebiet“). */
(function () {
  "use strict";
  var lokal = /^(127\.0\.0\.1|localhost)$/.test(location.hostname);
  var API = lokal ? "http://127.0.0.1:8797" : "https://lv-einsatzgebiet.andreas-bind.workers.dev";
  var L5 = [["g", "Gehwege", "Gehwege"], ["f", "Gewerbeflächen", "Gewerbe"], ["s", "Straßen und Autobahn", "Straßen"], ["m", "Mäharbeiten", "Mähen"], ["v", "Verkehrssicherung", "Sichern"]];
  var FARBE = { g: "#2F7A3A", f: "#B35F00", s: "#0077A8", m: "#6A3FC4", v: "#BF2F35", mehr: "#0B4A68" };
  var $ = function (id) { return document.getElementById(id); };
  var el = function (art, klasse, text) { var e = document.createElement(art); if (klasse) e.className = klasse; if (text) e.textContent = text; return e; };
  var schluessel = (/[#&]k=([\w-]+)/.exec(location.hash) || [])[1] || "";
  /* eigener Zwischenspeicher je Link, falls das Netz weg ist oder das Fenster zugeht */
  var PUFFER = "lv-gebiet-offen-" + schluessel.slice(0, 6);

  var daten, werte = {}, aktiv = ["g"], offen = { "06439": true }, verlauf = [], formen = {}, namen = {}, karte;

  /* ---------------------------------------------------------------- Speichern */
  var warte = { werte: {}, feld: {} }, laeuft = false, uhr = 0, versuch = 0;
  function melde(art, text) { var s = $("stand"); s.dataset.art = art; if (s.textContent !== text) s.textContent = text; }
  function istOffen() { return Object.keys(warte.werte).length + Object.keys(warte.feld).length > 0; }
  function puffern() { try { istOffen() ? localStorage.setItem(PUFFER, JSON.stringify(warte)) : localStorage.removeItem(PUFFER); } catch (e) { /* dann ohne */ } }
  function merke() { puffern(); melde("laeuft", "Speichert"); clearTimeout(uhr); uhr = setTimeout(sende, 350); }
  function ruf(pfad, koerper) {
    return fetch(API + pfad, { method: koerper ? "POST" : "GET", keepalive: !!koerper, headers: koerper ? { "content-type": "application/json", "x-schluessel": schluessel } : { "x-schluessel": schluessel }, body: koerper ? JSON.stringify(koerper) : undefined })
      .then(function (r) { if (!r.ok) { var f = new Error("Status " + r.status); f.status = r.status; throw f; } return r.json(); });
  }
  function sende() {
    if (laeuft || !istOffen()) return;
    laeuft = true;
    var w = warte.werte, f = warte.feld, zeit = "";
    var teile = [];
    if (Object.keys(w).length) teile.push(["/api/setzen", { werte: w }, function () { Object.keys(w).forEach(function (i) { if (warte.werte[i] === w[i]) delete warte.werte[i]; }); }]);
    w = JSON.parse(JSON.stringify(w)); if (teile.length) teile[0][1] = { werte: w };
    Object.keys(f).forEach(function (n) { var v = f[n]; teile.push(["/api/feld", { name: n, wert: v }, function () { if (warte.feld[n] === v) delete warte.feld[n]; }]); });
    teile.reduce(function (p, t) { return p.then(function () { return ruf(t[0], t[1]); }).then(function (r) { zeit = r.zeit; t[2](); puffern(); }); }, Promise.resolve()).then(function () {
      laeuft = false; versuch = 0;
      if (istOffen()) return sende();
      melde("ok", "Gespeichert um " + uhrzeit(zeit));
    }, function () {
      laeuft = false; versuch++;
      melde("fehler", "Noch nicht gespeichert, wir versuchen es weiter");
      clearTimeout(uhr); uhr = setTimeout(sende, Math.min(20000, 1500 * versuch));
    });
  }
  function uhrzeit(iso) { return new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" }) + " Uhr"; }
  window.addEventListener("online", sende);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "hidden") sende(); else if (daten && !istOffen()) lade().catch(function () {}); });
  window.addEventListener("beforeunload", function (e) { if (istOffen()) { sende(); e.preventDefault(); } });

  /* -------------------------------------------------------------------- Stand */
  function teileVon(i) { return (daten.teile[i] || [[i, namen[i]]]).map(function (t) { return t[0]; }); }
  function wert(i) { return werte[i] !== undefined ? werte[i] : daten.start[i] || ""; }
  /* 2 = überall, 1 = teilweise, 0 = nirgends */
  function grad(orte, l) { var n = orte.filter(function (i) { return wert(i).indexOf(l) > -1; }).length; return n === 0 ? 0 : n === orte.length ? 2 : 1; }
  function setze(orte, leistungen, an) {
    var alt = {}, n = 0;
    orte.forEach(function (i) {
      var v = wert(i), neu = L5.map(function (l) { return l[0]; }).filter(function (l) { return leistungen.indexOf(l) > -1 ? an : v.indexOf(l) > -1; }).join("");
      if (neu === v) return;
      alt[i] = v; werte[i] = neu; warte.werte[i] = neu; n++;
    });
    if (!n) return;
    verlauf.push(alt); if (verlauf.length > 100) verlauf.shift();
    merke(); male();
  }
  $("zurueck").addEventListener("click", function () {
    var alt = verlauf.pop(); if (!alt) return;
    Object.keys(alt).forEach(function (i) { werte[i] = alt[i]; warte.werte[i] = alt[i]; });
    merke(); male(); sage("Letzte Änderung zurückgenommen.");
  });

  /* -------------------------------------------------------------------- Liste */
  function reihe(art, name, orte, marke) {
    var r = el("div", "reihe reihe--" + art), n;
    if (marke) {
      n = el("button", "name", name); n.type = "button"; n.setAttribute("aria-expanded", !!offen[marke]);
      n.addEventListener("click", function () { offen[marke] = !offen[marke]; baueListe(); var b = document.querySelector('[data-marke="' + marke + '"]'); if (b) b.focus(); });
      n.dataset.marke = marke;
    } else n = el("span", "name", name);
    r.appendChild(n);
    L5.forEach(function (l) {
      var h = el("label"), c = el("input"); h.dataset.l = l[0]; c.type = "checkbox";
      c.setAttribute("aria-label", name + ": " + l[1]);
      c.addEventListener("change", function () { setze(orte, [l[0]], c.checked); });
      r.zellen = (r.zellen || []).concat([[c, l[0]]]); h.appendChild(c); r.appendChild(h);
    });
    r.orte = orte; return r;
  }
  var norm = function (s) { return s.toLowerCase().replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss"); };
  function baueListe() {
    var ziel = $("liste"), q = norm($("suche").value.trim()), raus = document.createDocumentFragment(), n = 0;
    daten.kreise.forEach(function (k) {
      var orte = daten.gemeinden.filter(function (g) { return g.properties.k === k[0]; }).map(function (g) { return g.properties.i; }).sort(function (a, b) { return namen[a].localeCompare(namen[b], "de"); });
      if (k[0] === "06439") orte.sort(function (a, b) { var r = ["Taunusstein", "Idstein", "Bad Schwalbach"]; var x = r.indexOf(namen[a]), y = r.indexOf(namen[b]); return (x < 0 ? 9 : x) - (y < 0 ? 9 : y); });
      var einzeln = orte.length === 1;
      var passt = function (i) { return !q || norm(namen[i]).indexOf(q) > -1 || (daten.teile[i] || []).some(function (t) { return norm(t[1]).indexOf(q) > -1; }); };
      var sicht = orte.filter(passt); if (!sicht.length) return;
      if (!einzeln && !q) raus.appendChild(reihe("kreis", k[1], [].concat.apply([], orte.map(teileVon)), k[0]));
      if (!einzeln && !q && !offen[k[0]]) { n++; return; }
      sicht.forEach(function (i) {
        var t = daten.teile[i]; n++;
        raus.appendChild(reihe(einzeln && !q ? "kreis" : "ort", namen[i], teileVon(i), t ? i : ""));
        if (!t) return;
        var selbst = norm(namen[i]).indexOf(q) > -1;
        t.forEach(function (x) { if (offen[i] || q && !selbst && norm(x[1]).indexOf(q) > -1) raus.appendChild(reihe("teil", x[1], [x[0]])); });
      });
    });
    if (!n) raus.appendChild(el("p", "leer", "Dieser Ort ist nicht dabei. Schreibt ihn bitte unten ins Feld."));
    ziel.replaceChildren(raus); maleListe();
  }
  function maleListe() {
    Array.prototype.forEach.call($("liste").children, function (r) {
      (r.zellen || []).forEach(function (z) { var g = grad(r.orte, z[1]); z[0].checked = g === 2; z[0].indeterminate = g === 1; });
    });
  }
  $("suche").addEventListener("input", baueListe);

  /* -------------------------------------------------------------------- Karte */
  function farbe() { return aktiv.length === 1 ? FARBE[aktiv[0]] : FARBE.mehr; }
  /* bei mehreren gewählten Leistungen: voll nur, wenn alle überall gemacht werden */
  function stufe(i) {
    var s = aktiv.map(function (l) { return grad(teileVon(i), l); });
    return s.every(function (x) { return x === 2; }) ? 2 : s.some(function (x) { return x > 0; }) ? 1 : 0;
  }
  function stil(i) { var s = stufe(i); return { color: "#4D6472", weight: 1, fillColor: s ? farbe() : "#FFFFFF", fillOpacity: s === 2 ? 0.9 : s === 1 ? 0.35 : 1 }; }
  function maleKarte() {
    Object.keys(formen).forEach(function (i) {
      formen[i].setStyle(stil(i));
    });
    document.documentElement.style.setProperty("--aktiv", farbe());
  }
  function ordneNamen() {
    var belegt = [];
    Object.keys(formen).map(function (i) { var e = formen[i].getTooltip().getElement(); return e && { e: e, r: e.getBoundingClientRect(), b: formen[i].gewicht, p: formen[i].breitePx() }; }).filter(Boolean)
      .sort(function (a, b) { return b.b - a.b; }).forEach(function (x) {
        var frei = x.r.width < x.p * 1.15 && belegt.every(function (q) { return x.r.right + 3 < q.left || x.r.left - 3 > q.right || x.r.bottom < q.top || x.r.top > q.bottom; });
        x.e.classList.toggle("ortsname--weg", !frei); if (frei) belegt.push(x.r);
      });
  }
  function baueKarte() {
    karte = L.map("karte", { zoomSnap: 0.25, minZoom: 8, maxZoom: 13, attributionControl: false, scrollWheelZoom: true });
    karte.setView([50.1, 8.45], 9);
    L.geoJSON({ type: "FeatureCollection", features: daten.gemeinden }, {
      style: function (f) { return stil(f.properties.i); },
      onEachFeature: function (f, e) {
        var i = f.properties.i; formen[i] = e;
        var b = e.getBounds(); e.gewicht = (b.getEast() - b.getWest()) * (b.getNorth() - b.getSouth()) + (daten.teile[i] ? 1 : 0);
        e.breitePx = function () { return karte.latLngToLayerPoint(b.getSouthEast()).x - karte.latLngToLayerPoint(b.getSouthWest()).x; };
        e.bindTooltip(namen[i], { permanent: true, direction: "center", className: "ortsname", opacity: 1 });
        e.on("click", function () { tippe(i); });
        e.on("mouseover", function () { e.setStyle({ weight: 3, color: "#0A1822" }); e.bringToFront(); });
        e.on("mouseout", function () { e.setStyle({ weight: 1, color: "#4D6472" }); });
      }
    }).addTo(karte);
    L.geoJSON(daten.grenzen, { interactive: false, style: { color: "#0A1822", weight: 2, opacity: 0.75, fill: false } }).addTo(karte);
    karte.on("zoomend", function () { requestAnimationFrame(ordneNamen); });
    var nah = L.latLngBounds([]);
    Object.keys(formen).forEach(function (i) { if (["06439", "06414", "06436"].indexOf(i.slice(0, 5)) > -1) nah.extend(formen[i].getBounds()); });
    karte.fitBounds(nah);
    if (window.ResizeObserver) new ResizeObserver(function () { karte.invalidateSize({ pan: false }); }).observe($("karte"));
    ordneNamen();
  }
  function tippe(i) {
    var an = stufe(i) !== 2, was = L5.filter(function (l) { return aktiv.indexOf(l[0]) > -1; }).map(function (l) { return l[1]; }).join(", ");
    setze(teileVon(i), aktiv.slice(), an);
    sage(namen[i] + ": " + was + (an ? " eingetragen" : " entfernt") + (daten.teile[i] ? " (alle Ortsteile)" : ""));
    zeigeInListe(i);
  }
  function zeigeInListe(i) {
    if (window.innerWidth <= 1020) return;
    var k = i.slice(0, 5); $("suche").value = ""; offen[k] = true; if (daten.teile[i]) offen[i] = true;
    baueListe();
    var r = Array.prototype.filter.call($("liste").children, function (x) { return x.orte && x.orte.join() === teileVon(i).join(); }).pop();
    if (!r) return;
    $("liste").scrollTop = r.offsetTop - $("liste").offsetTop - 60; r.classList.add("reihe--blitz");
  }
  function sage(t) { $("ansage").textContent = t; }
  function anleitung() {
    var n = aktiv.map(function (a) { return L5.filter(function (l) { return l[0] === a; })[0][1]; });
    sage("Tippt alle Orte an, in denen ihr das macht: " + n.join(" + "));
  }
  function baueWahl() {
    $("spalten").appendChild(el("span", "", "Ort"));
    L5.forEach(function (l) {
      var b = el("button", "", l[1]); b.type = "button"; b.dataset.l = l[0]; b.setAttribute("aria-pressed", aktiv.indexOf(l[0]) > -1);
      b.addEventListener("click", function () {
        var da = aktiv.indexOf(l[0]) > -1;
        if (da && aktiv.length === 1) return sage("Mindestens eine Leistung muss gewählt sein.");
        aktiv = L5.map(function (x) { return x[0]; }).filter(function (x) { return x === l[0] ? !da : aktiv.indexOf(x) > -1; });
        b.setAttribute("aria-pressed", !da); maleKarte(); anleitung();
      });
      $("wahl").appendChild(b);
      var s = el("span", "", l[2]); s.dataset.l = l[0]; $("spalten").appendChild(s);
    });
  }
  function male() { maleListe(); maleKarte(); $("zurueck").disabled = !verlauf.length; }

  /* ----------------------------------------------------------------- Abschluss */
  $("notiz").addEventListener("input", function () { warte.feld.notiz = this.value; merke(); });
  $("fertig").addEventListener("click", function () { warte.feld.fertig = true; merke(); zeigeFertig(true); });
  function zeigeFertig(ja) {
    if (!ja) return;
    $("fertig-text").textContent = "Danke, ist angekommen. Ihr könnt hier weiter ändern, sagt uns dann bitte kurz Bescheid.";
    $("fertig").textContent = "Noch einmal fertig melden";
  }

  /* -------------------------------------------------------------------- Start */
  function lade() {
    return ruf("/api/stand").then(function (s) {
      werte = Object.assign({}, s.werte, warte.werte);
      if (document.activeElement !== $("notiz")) $("notiz").value = warte.feld.notiz !== undefined ? warte.feld.notiz : s.notiz;
      zeigeFertig(!!s.fertig);
      if (formen && karte) male();
      if (!istOffen()) melde("ok", s.zeit ? "Alles gespeichert" : "Bereit");
    });
  }
  function sperre(t) { $("sperre").textContent = t; $("sperre").hidden = false; melde("fehler", "Nicht verbunden"); }
  if (!schluessel) { sperre("Der Link ist unvollständig. Bitte öffnet genau den Link, den ihr von NEXAS Media bekommen habt."); return; }
  try { var p = JSON.parse(localStorage.getItem(PUFFER) || "null"); if (p && p.werte && p.feld) warte = p; } catch (e) { /* nichts gepuffert */ }
  Promise.all([fetch("assets/daten/gemeinden.json").then(function (r) { return r.json(); }), lade()]).then(function (r) {
    daten = r[0];
    daten.gemeinden.forEach(function (g) { namen[g.properties.i] = g.properties.n; });
    $("werkzeug").hidden = false;
    baueWahl(); baueListe(); baueKarte(); male(); anleitung();
    if (istOffen()) merke();
  }).catch(function (f) {
    sperre(f.status === 403 ? "Dieser Link ist nicht gültig. Bitte öffnet genau den Link, den ihr von NEXAS Media bekommen habt." : "Der Speicher ist gerade nicht erreichbar. Bitte ladet die Seite in ein paar Minuten neu.");
  });
})();
