/* =============================================================================
   LV Kommunal – Objekt-Check
   Adresse suchen (Photon/OpenStreetMap), Grundstück aus dem amtlichen Kataster
   antippen oder Flächen auf dem Luftbild einzeichnen, Gebäude abziehen,
   Quadratmeter geodätisch berechnen, Betriebsdaten erfassen, Anfrage abschicken.
   Mehrere Objekte in einem Vorgang sind vorgesehen (Hausverwaltungen).
   ============================================================================= */
(function () {
  "use strict";

  var wurzel = document.getElementById("objekt-check");
  if (!wurzel) return;

  var $ = function (id) { return document.getElementById(id); };

  /* Leaflet wiegt 158 KB und wird erst in Schritt 2 gebraucht. Deshalb kommt es
     erst dann, wenn jemand wirklich eine Adresse gewählt hat. */
  var kartenLader = null;
  function ladeKarte() {
    if (window.L) return Promise.resolve();
    if (kartenLader) return kartenLader;

    kartenLader = new Promise(function (fertig, daneben) {
      var css = document.createElement("link");
      css.rel = "stylesheet";
      css.href = "assets/vendor/leaflet/leaflet.css";
      document.head.appendChild(css);

      var js = document.createElement("script");
      js.src = "assets/vendor/leaflet/leaflet.js";
      js.onload = function () {
        var pc = document.createElement("script");
        pc.src = "assets/vendor/polygon-clipping/polygon-clipping.min.js";
        pc.onload = function () { fertig(); };
        pc.onerror = js.onerror;
        document.head.appendChild(pc);
      };
      js.onerror = function () { daneben(new Error("Kartenbibliothek nicht ladbar")); };
      document.head.appendChild(js);
    });
    return kartenLader;
  }

  var objekte = [];
  var aktuell = -1;

  var karte = null, sat = null, plan = null, satellitAn = true;
  /* Die Flächenarten stehen als Markup in winterdienst.html, auch die Farben. */
  $("flaechen-arten").querySelectorAll("[data-farbe]").forEach(function (b) {
    b.style.setProperty("--markefarbe", b.getAttribute("data-farbe"));
  });
  var ersteArt = $("flaechen-arten").querySelector(".wahl");
  var art = { name: ersteArt.getAttribute("data-wert"), farbe: ersteArt.getAttribute("data-farbe") };
  var GEHWEG = { name: "Gehweg", farbe: "#5CC8F2" };
  var modus = "grundstueck";

  /* ------------------------------------------------------------- Schritte */
  function zeigeSchritt(n) {
    wurzel.querySelectorAll(".check-buehne").forEach(function (b) {
      b.setAttribute("data-aktiv", String(Number(b.getAttribute("data-buehne")) === n));
    });
    wurzel.querySelectorAll(".check-schritt").forEach(function (s) {
      var i = Number(s.getAttribute("data-schritt"));
      if (i === n) s.setAttribute("aria-current", "step");
      else s.removeAttribute("aria-current");
      s.setAttribute("data-erledigt", String(i < n));
    });
    if (n === 2 && karte) setTimeout(function () { karte.invalidateSize(); }, 60);
    wurzel.querySelector(".oc").setAttribute("data-schritt-an", n);
    if (n > 1) {
      var ruhig = matchMedia("(prefers-reduced-motion: reduce)").matches;
      wurzel.querySelector(".oc").scrollIntoView({ behavior: ruhig ? "auto" : "smooth", block: "start" });
    }
  }

  function zaehlerAktualisieren() {
    var z = $("check-objektzahl");
    if (!z) return;
    z.textContent = objekte.length > 1 ? "Objekt " + (aktuell + 1) + " von " + objekte.length : "";
  }

  /* ------------------------------------------------- Schritt 1: Adresse */
  var adresseForm = $("adresse-form");
  var treffer = $("adresse-treffer");

  /* Vorschlagsliste beim Tippen – inklusive Hinweis auf das Servicegebiet */
  LVK.autofill(document.getElementById("adresse"), function (f) {
    treffer.innerHTML = "";
    waehleAdresse(f);
  }, true);

  adresseForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var frage = $("adresse").value.trim();
    if (frage.length < 3) return;
    treffer.innerHTML = '<p class="lade">Adresse wird gesucht</p>';

    LVK.suchen(frage, 6).then(function (liste) {
      if (!liste.length) {
        treffer.innerHTML = '<p class="fehler">Diese Adresse finden wir nicht. ' +
          'Versuchen Sie es mit Straße, Hausnummer und Ort.</p>';
        return;
      }
      treffer.innerHTML = '<p class="etikett">Welche Adresse ist es?</p><div class="objekt-liste">' +
        liste.map(function (f, i) {
          var g = LVK.gebiet(f.properties);
          var marke = g
            ? '<span class="gebiet-marke gebiet-marke--' + g.status + '">' +
              LVK.gebietMarke(g.status) + "</span>"
            : "";
          return '<button type="button" class="objekt-karte-mini" data-i="' + i + '">' +
            "<strong>" + LVK.sicher(LVK.beschriften(f.properties)) + "</strong>" + marke + "</button>";
        }).join("") + "</div>";

      treffer.querySelectorAll("[data-i]").forEach(function (b) {
        b.addEventListener("click", function () {
          waehleAdresse(liste[Number(b.getAttribute("data-i"))]);
        });
      });
    }).catch(function () {
      treffer.innerHTML = '<p class="fehler">Die Adresssuche ist gerade nicht erreichbar. ' +
        'Rufen Sie uns an: 0800 811 88 00.</p>';
    });
  });

  function waehleAdresse(f) {
    var p = f.properties, c = f.geometry.coordinates;
    var g = LVK.gebiet(p);

    objekte.push({
      bezeichnung: LVK.beschriften(p),
      plz: p.postcode || "",
      ort: p.city || p.county || "",
      lat: c[1], lng: c[0], land: p.state || "",
      gebiet: g,
      flaechen: [],
      objektart: "Gewerbe- oder Industriefläche",
      betriebsbeginn: "06:30",
      bereitschaft: "Saisonvertrag mit Dauerbereitschaft",
      gefahren: []
    });
    aktuell = objekte.length - 1;

    if (g) {
      treffer.innerHTML = '<p class="gebiet-satz gebiet-satz--' + g.status + '">' +
        LVK.sicher(objekte[aktuell].ort || "Ihr Standort") +
        " " + LVK.sicher(g.text) + "</p>";
    } else {
      treffer.innerHTML = "";
    }

    zaehlerAktualisieren();
    zeigeSchritt(2);

    var tipp = $("karte-tipp");
    if (tipp) tipp.textContent = "Luftbild wird geladen …";

    ladeKarte().then(function () {
      baueKarte(objekte[aktuell]);
    }).catch(function () {
      var huelle = $("objekt-karte");
      if (huelle) {
        huelle.innerHTML = '<p class="karte-fehler">Die Karte lässt sich gerade nicht laden. ' +
          'Rufen Sie uns an: <a href="tel:08008118800">0800 811 88 00</a> – wir nehmen Ihre ' +
          "Flächen auch telefonisch auf.</p>";
      }
    });
  }

  /* -------------------------------------------- Schritt 2: Flächen erfassen */

  /* Amtliches Kataster (ALKIS, vereinfachtes Schema), frei nutzbar und direkt
     aus dem Browser abrufbar. Liefert Flurstücke und Gebäude im Ausschnitt. */
  var KATASTER = {
    "Hessen": "https://www.gds.hessen.de/wfs2/aaa-suite/cgi-bin/alkis/vereinf/wfs",
    "Rheinland-Pfalz": "https://geo5.service24.rlp.de/wfs/alkis_rp.fcgi"
  };
  var GML = "http://www.opengis.net/gml/3.2";
  var flurstuecke = {}, gebaeude = {}, geladen = [], laedt = 0, katasterFehler = false;
  var ebeneKataster = null, ebeneFlaechen = null, ebeneEntwurf = null, ebeneSchnee = null;
  var entwurf = [], maus = null, schnee = false, aktivesElement = null;
  var grob = matchMedia("(pointer: coarse)").matches;

  function holeKataster(typ, g, basis) {
    var bbox = [g.getSouth(), g.getWest(), g.getNorth(), g.getEast()].map(function (x) { return x.toFixed(6); }).join(",");
    var u = basis + "?service=WFS&version=2.0.0&request=GetFeature&typenames=ave:" + typ + "&count=1500" +
      "&srsName=urn:ogc:def:crs:EPSG::4326&bbox=" + bbox + ",urn:ogc:def:crs:EPSG::4326";
    return fetch(u).then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); }).then(function (t) {
      var x = new DOMParser().parseFromString(t, "text/xml"), ergebnis = [];
      if (!x.documentElement || x.documentElement.localName !== "FeatureCollection") throw new Error("Katasterantwort unlesbar");
      [].forEach.call(x.getElementsByTagNameNS("*", typ), function (f) {
        var geo = [].map.call(f.getElementsByTagNameNS(GML, "Polygon"), function (p) {
          return [].map.call(p.getElementsByTagNameNS(GML, "posList"), function (q) {
            var v = q.textContent.trim().split(/\s+/).map(Number), ring = [];
            for (var i = 0; i + 1 < v.length; i += 2) ring.push([v[i + 1], v[i]]);
            return ring;
          }).filter(function (ring) { return ring.length > 3; });
        }).filter(function (p) { return p.length; });
        if (!geo.length) return;
        var feld = function (n) { var e = f.getElementsByTagNameNS("*", n)[0]; return e ? e.textContent.trim() : ""; };
        var nenner = feld("flstnrnen");
        ergebnis.push({ id: f.getAttributeNS(GML, "id") || JSON.stringify(geo[0][0][0]), geo: geo, kasten: kasten(geo),
          nr: feld("flstnrzae") + (nenner ? "/" + nenner : ""), gemarkung: feld("gemarkung") });
      });
      return ergebnis;
    });
  }
  function kasten(geo) {
    var k = [180, 90, -180, -90];
    geo.forEach(function (p) { p[0].forEach(function (q) {
      k[0] = Math.min(k[0], q[0]); k[1] = Math.min(k[1], q[1]); k[2] = Math.max(k[2], q[0]); k[3] = Math.max(k[3], q[1]);
    }); });
    return k;
  }
  function beruehrt(a, b) { return a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]; }

  function ladeKataster() {
    var o = objekte[aktuell], basis = o && KATASTER[o.land];
    if (!basis || !karte || karte.getZoom() < 17) { zeichneKataster(); return; }
    var b = karte.getBounds();
    if (geladen.some(function (g) { return g.contains(b); })) { zeichneKataster(); return; }
    var weit = b.pad(0.35);
    laedt++; zeigeTipp();
    Promise.all([holeKataster("Flurstueck", weit, basis), holeKataster("GebaeudeBauwerk", weit, basis)]).then(function (r) {
      r[0].forEach(function (f) { flurstuecke[f.id] = f; });
      r[1].forEach(function (f) { gebaeude[f.id] = f; });
      geladen.push(weit); katasterFehler = false;
      /* Wer schon gezeichnet hat, bevor die Gebäude da waren, bekommt sie jetzt abgezogen */
      if (objekte[aktuell].flaechen.length) neuBerechnen();
    }).catch(function () { katasterFehler = true; }).then(function () {
      laedt--; if (katasterFehler && modus === "grundstueck") setzeModus("flaeche");
      zeichneKataster(); zeigeTipp();
    });
  }

  function baueKarte(o) {
    var mitte = [o.lat, o.lng];
    if (!karte) {
      karte = L.map("objekt-karte", { center: mitte, zoom: 19, maxZoom: 21, minZoom: 15, doubleClickZoom: false, scrollWheelZoom: false, zoomControl: false, zoomSnap: 0.5 });
      L.control.zoom({ position: "topright", zoomInTitle: "Näher heran", zoomOutTitle: "Weiter weg" }).addTo(karte);
      karte.attributionControl.setPrefix(false);
      karte.on("click", function () { karte.scrollWheelZoom.enable(); });
      karte.on("mouseout", function () { karte.scrollWheelZoom.disable(); maus = null; zeichneEntwurf(); });
      [["schnee", 390], ["kataster", 400], ["flaechen", 410], ["entwurf", 420]].forEach(function (p) {
        karte.createPane(p[0]).style.zIndex = p[1];
      });
      ebeneSchnee = L.layerGroup().addTo(karte); ebeneKataster = L.layerGroup().addTo(karte);
      ebeneFlaechen = L.layerGroup().addTo(karte); ebeneEntwurf = L.layerGroup().addTo(karte);

      plan = L.tileLayer.wms("https://sgx.geodatenzentrum.de/wms_basemapde", {
        layers: "de_basemapde_web_raster_farbe", format: "image/png", transparent: false, maxZoom: 21, tileSize: 512, detectRetina: true,
        attribution: "Karte &copy; GeoBasis-DE / BKG"
      });
      karte.on("click", aufKarteGeklickt);
      karte.on("dblclick", function () {
        if (!istZeichnen()) return;
        if (entwurf.length > 1 && abstandPx(entwurf[entwurf.length - 1], entwurf[entwurf.length - 2]) < 8) entwurf.pop();
        schliesseAb();
      });
      karte.on("mousemove", function (e) { if (istZeichnen() && entwurf.length) { maus = e.latlng; zeichneEntwurf(); } });
      karte.on("moveend", ladeKataster);
      $("objekt-karte").addEventListener("keydown", function (e) {
        if (!istZeichnen() || !entwurf.length) return;
        if (e.key === "Enter") { e.preventDefault(); schliesseAb(); }
        else if (e.key === "Escape") { entwurf = []; zeichneEntwurf(); }
        else if (e.key === "Backspace") { e.preventDefault(); entwurf.pop(); zeichneEntwurf(); }
      });
      $("ansicht-sat").addEventListener("click", function () { wechsleAnsicht(true); });
      $("ansicht-karte").addEventListener("click", function () { wechsleAnsicht(false); });
      $("ansicht-schnee").addEventListener("click", function () {
        schnee = !schnee; this.setAttribute("aria-pressed", String(schnee)); zeichneFlaechen();
      });
    } else {
      karte.setView(mitte, 19, { animate: false });
    }
    /* Amtliche Orthophotos mit 20 cm je Pixel, schärfer gibt es frei nicht.
       Außerhalb von Hessen und Rheinland-Pfalz das weltweite Bild von Esri. */
    if (sat) karte.removeLayer(sat);
    var wms = function (url, ebene, quelle) {
      return L.tileLayer.wms(url, { layers: ebene, format: "image/jpeg", version: "1.3.0", tileSize: 512, maxZoom: 21, detectRetina: true, attribution: quelle });
    };
    sat = o.land === "Hessen" ? wms("https://www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows", "he_dop20_rgb", "Luftbild und Grenzen: HVBG")
      : o.land === "Rheinland-Pfalz" ? wms("https://geo4.service24.rlp.de/wms/rp_dop20.fcgi", "rp_dop20", "Luftbild und Grenzen &copy; GeoBasis-DE / LVermGeoRP, dl-de/by-2-0")
      : L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 21, maxNativeZoom: 19, attribution: "Esri, Maxar" });
    wechsleAnsicht(true);
    entwurf = []; maus = null; katasterFehler = false; schnee = false; $("ansicht-schnee").setAttribute("aria-pressed", "false");
    var hatKataster = !!KATASTER[o.land];
    wurzel.querySelector('[data-modus="grundstueck"]').hidden = !hatKataster;
    setzeModus(hatKataster ? "grundstueck" : "flaeche");
    zeichneFlaechen(); listeFlaechen();
    setTimeout(function () { karte.invalidateSize(); ladeKataster(); }, 90);
  }

  function wechsleAnsicht(satellit) {
    if (!karte) return;
    satellitAn = satellit;
    [sat, plan].forEach(function (l) { if (l) karte.removeLayer(l); });
    (satellit ? sat : plan).addTo(karte);
    $("ansicht-sat").setAttribute("aria-pressed", String(satellit));
    $("ansicht-karte").setAttribute("aria-pressed", String(!satellit));
    zeichneKataster();
  }

  /* ---------------------------------------------------- Werkzeuge wählen */
  function istZeichnen() { return modus !== "grundstueck"; }
  function setzeModus(m) {
    modus = m; entwurf = []; maus = null;
    $("oc-modi").querySelectorAll("[data-modus]").forEach(function (b) { b.setAttribute("aria-checked", String(b.getAttribute("data-modus") === m)); });
    $("oc-arten-block").hidden = m === "gehweg" || m === "abzug";
    $("oc-zeichenleiste").hidden = !istZeichnen();
    $("karte-huelle").setAttribute("data-modus", m);
    if (karte) { zeichneKataster(); zeichneFlaechen(); zeichneEntwurf(); }
  }
  $("oc-modi").addEventListener("click", function (e) {
    var b = e.target.closest("[data-modus]"); if (b) setzeModus(b.getAttribute("data-modus"));
  });
  $("flaechen-arten").addEventListener("click", function (e) {
    var k = e.target.closest("[data-wert]");
    if (!k) return;
    this.querySelectorAll(".wahl").forEach(function (c) {
      c.classList.toggle("aktiv", c === k); c.setAttribute("aria-checked", String(c === k));
    });
    art = { name: k.getAttribute("data-wert"), farbe: k.getAttribute("data-farbe") };
    if (karte) zeichneEntwurf();
  });
  /* Pfeiltasten in den beiden Auswahlgruppen */
  [$("oc-modi"), $("flaechen-arten")].forEach(function (g) {
    g.addEventListener("keydown", function (e) {
      var r = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
      if (!r) return;
      var l = [].filter.call(g.querySelectorAll("[role=radio]"), function (b) { return !b.hidden; });
      e.preventDefault(); var n = l[(l.indexOf(document.activeElement) + r + l.length) % l.length]; n.focus(); n.click();
    });
  });

  /* ------------------------------------------------------------ Rechnen */
  /* Flächeninhalt auf der Kugel mit dem Radius des WGS84-Ellipsoids */
  function ringQm(ring) {
    var R = 6378137, rad = Math.PI / 180, s = 0;
    for (var i = 0; i < ring.length; i++) {
      var a = ring[i], b = ring[(i + 1) % ring.length];
      s += (b[0] - a[0]) * rad * (2 + Math.sin(a[1] * rad) + Math.sin(b[1] * rad));
    }
    return Math.abs(s * R * R / 2);
  }
  function geoQm(geo) {
    return geo.reduce(function (s, p) { return s + p.reduce(function (t, ring, i) { return t + (i ? -1 : 1) * ringQm(ring); }, 0); }, 0);
  }
  /* Länge einer Linie in Metern (Haversine), für Gehwege */
  function laengeM(punkte) {
    var R = 6371008.8, rad = Math.PI / 180, summe = 0;
    for (var i = 1; i < punkte.length; i++) {
      var a = punkte[i - 1], b = punkte[i], dLat = (b[1] - a[1]) * rad, dLng = (b[0] - a[0]) * rad;
      var h = Math.pow(Math.sin(dLat / 2), 2) + Math.cos(a[1] * rad) * Math.cos(b[1] * rad) * Math.pow(Math.sin(dLng / 2), 2);
      summe += 2 * R * Math.asin(Math.sqrt(h));
    }
    return summe;
  }
  function ohne(geo, abziehen) {
    var k = kasten(geo), passend = abziehen.filter(function (g) { return g.length && beruehrt(kasten(g), k); });
    if (!passend.length) return geo;
    try { return polygonClipping.difference.apply(polygonClipping, [geo].concat(passend)); }
    catch (e) { return geo; }
  }
  /* Nettofläche: Umriss minus Gebäude, minus eigene Abzüge, minus schon Erfasstes.
     So zählt nichts doppelt, egal in welcher Reihenfolge gezeichnet wurde. */
  function netto(x, vorher) {
    var g = Object.keys(gebaeude).map(function (id) { return gebaeude[id].geo; });
    return ohne(x.roh, g.concat(x.abzug, vorher)).map(function (p) { return p; })
      .filter(function (p) { return ringQm(p[0]) > 1.5; });
  }
  function neuBerechnen() {
    var vorher = [];
    objekte[aktuell].flaechen.forEach(function (x) {
      if (x.lm) { x.lm = laengeM(x.roh); return; }
      x.geo = netto(x, vorher); x.qm = geoQm(x.geo); vorher.push(x.geo);
    });
    zeichneFlaechen(); listeFlaechen();
  }
  function rundeKoordinaten(a) {
    return Array.isArray(a) ? a.map(rundeKoordinaten) : Number(a.toFixed(7));
  }
  function formatQm(n) {
    return new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 }).format(Math.round(n));
  }
  function menge(x) { return x.lm ? formatQm(x.lm) + " Meter" : formatQm(x.qm) + " m²"; }
  function summeText(liste) {
    var qm = 0, lm = 0;
    liste.forEach(function (x) { qm += x.qm || 0; lm += x.lm || 0; });
    var teile = [];
    if (qm > 0 || !lm) teile.push(formatQm(qm) + " Quadratmeter");
    if (lm > 0) teile.push(formatQm(lm) + " Laufmeter");
    return teile.join(" · ");
  }

  /* ----------------------------------------------------------- Zeichnen */
  var zuLatLng = function (geo) { return geo.map(function (p) { return p.map(function (r) { return r.map(function (q) { return [q[1], q[0]]; }); }); }); };
  var flaechenIds = function () { return objekte[aktuell].flaechen.map(function (x) { return x.id; }); };

  function drin(q, geo) {
    return geo.some(function (p) {
      return p.reduce(function (an, ring) {
        for (var i = 0, j = ring.length - 1; i < ring.length; j = i++) {
          var a = ring[i], b = ring[j];
          if ((a[1] > q[1]) !== (b[1] > q[1]) && q[0] < (b[0] - a[0]) * (q[1] - a[1]) / (b[1] - a[1]) + a[0]) an = !an;
        }
        return an;
      }, false);
    });
  }

  function zeichneKataster() {
    if (!ebeneKataster) return;
    ebeneKataster.clearLayers();
    if (karte.getZoom() < 17) return;
    var b = karte.getBounds().pad(0.2), sicht = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    var o = objekte[aktuell], ids = flaechenIds(), waehlbar = modus === "grundstueck";
    Object.keys(flurstuecke).forEach(function (id) {
      var f = flurstuecke[id];
      if (!beruehrt(f.kasten, sicht)) return;
      var gewaehlt = ids.indexOf(id) > -1, meins = !ids.length && drin([o.lng, o.lat], f.geo);
      var l = L.polygon(zuLatLng(f.geo), {
        pane: "kataster", interactive: waehlbar, color: satellitAn ? "#FFFFFF" : "#16303F", weight: meins ? 3 : 1.2, opacity: waehlbar ? (meins ? 1 : 0.75) : 0.4,
        fillColor: "#5CC8F2", fillOpacity: meins && waehlbar ? 0.22 : 0.001, className: meins && waehlbar ? "oc-meins" : "oc-flurstueck"
      });
      if (waehlbar) {
        l.on("mouseover", function () { if (!gewaehlt) l.setStyle({ fillOpacity: 0.34, weight: 3 }); });
        l.on("mouseout", function () { l.setStyle({ fillOpacity: meins ? 0.22 : 0.001, weight: meins ? 3 : 1.2 }); });
        l.on("click", function (e) { L.DomEvent.stop(e); karte.scrollWheelZoom.enable(); schalteFlurstueck(f); });
      }
      l.addTo(ebeneKataster);
    });
  }

  function schalteFlurstueck(f) {
    var l = objekte[aktuell].flaechen, i = flaechenIds().indexOf(f.id);
    if (i > -1) { l.splice(i, 1); neuBerechnen(); zeichneKataster(); zeigeTipp(); return; }
    nimmAuf({ id: f.id, art: art.name, farbe: art.farbe, roh: f.geo, abzug: [], flurstueck: f.nr, qm: 0 });
    zeichneKataster();
  }

  function nimmAuf(x) {
    var l = objekte[aktuell].flaechen;
    if (!x.lm) {
      x.geo = netto(x, l.filter(function (y) { return !y.lm; }).map(function (y) { return y.geo; })); x.qm = geoQm(x.geo);
      if (x.qm < 2) { zeigeTipp(x.flurstueck ? "Auf diesem Grundstück bleibt neben den Gebäuden keine Fläche übrig." : "Diese Fläche ist schon erfasst oder ganz bebaut."); return; }
    }
    x.neu = true; l.push(x); aktivesElement = null;
    zeichneFlaechen(); listeFlaechen(); zeigeTipp();
  }

  function zeichneFlaechen() {
    if (!ebeneFlaechen) return;
    ebeneFlaechen.clearLayers(); ebeneSchnee.clearLayers();
    var l = objekte[aktuell].flaechen;
    if (schnee && !l.length) { schnee = false; $("ansicht-schnee").setAttribute("aria-pressed", "false"); }
    $("ansicht-schnee").disabled = !l.length;
    if (schnee) {
      /* Schneedecke über dem Luftbild, die erfassten Flächen bleiben als Löcher frei */
      var c = karte.getCenter(), w = 0.02, loecher = [];
      l.forEach(function (x) { if (!x.lm) x.geo.forEach(function (p) { loecher.push(p[0].map(function (q) { return [q[1], q[0]]; })); }); });
      L.polygon([[[c.lat - w, c.lng - w], [c.lat - w, c.lng + w], [c.lat + w, c.lng + w], [c.lat + w, c.lng - w]]].concat(loecher),
        { pane: "schnee", stroke: false, fillColor: "#F4FAFD", fillOpacity: 0.78, interactive: false, className: "oc-schnee" }).addTo(ebeneSchnee);
    }
    l.forEach(function (x, i) {
      var waehlbar = modus === "grundstueck", form;
      if (x.lm) {
        var linie = x.roh.map(function (q) { return [q[1], q[0]]; });
        L.polyline(linie, { pane: "flaechen", color: "#0A1822", weight: 10, opacity: .7, interactive: false }).addTo(ebeneFlaechen);
        form = L.polyline(linie, { pane: "flaechen", color: x.farbe, weight: 6, opacity: 1, interactive: waehlbar });
      } else {
        form = L.polygon(zuLatLng(x.geo), { pane: "flaechen", color: x.farbe, weight: 3, opacity: 1, fillColor: x.farbe, fillOpacity: schnee ? 0 : 0.42, interactive: waehlbar, className: x.neu ? "oc-neu" : "" });
      }
      form.bindTooltip("<b>" + menge(x) + "</b>", { permanent: true, direction: "center", className: "oc-masse", opacity: 1, interactive: false });
      form.addTo(ebeneFlaechen);
      x.neu = false;
      if (waehlbar) form.on("click", function (e) {
        L.DomEvent.stop(e);
        if (x.flurstueck) schalteFlurstueck(flurstuecke[x.id] || x); else { aktivesElement = aktivesElement === i ? null : i; zeichneFlaechen(); }
      });
      /* Selbst Gezeichnetes lässt sich an den Ecken nachziehen */
      if (!x.flurstueck && (aktivesElement === i || istZeichnen() && modus !== "abzug" && !entwurf.length)) griffe(x);
    });
  }

  function griffe(x) {
    var punkte = x.lm ? x.roh : x.roh[0][0].slice(0, -1);
    punkte.forEach(function (q, n) {
      var m = L.marker([q[1], q[0]], { draggable: true, keyboard: false, icon: L.divIcon({ className: "oc-griff", iconSize: grob ? [30, 30] : [18, 18] }), bubblingMouseEvents: false });
      m.on("drag", function () {
        var ll = m.getLatLng(), neu = [ll.lng, ll.lat];
        if (x.lm) x.roh[n] = neu;
        else { x.roh[0][0][n] = neu; if (n === 0) x.roh[0][0][x.roh[0][0].length - 1] = neu; }
      });
      m.on("dragend", neuBerechnen);
      m.addTo(ebeneFlaechen);
    });
  }

  function abstandPx(a, b) { return karte.latLngToContainerPoint(a).distanceTo(karte.latLngToContainerPoint(b)); }

  function aufKarteGeklickt(e) {
    if (!istZeichnen()) {
      if (karte.getZoom() < 17) karte.setView(e.latlng, 19);
      return;
    }
    if (modus !== "gehweg" && entwurf.length > 2 && abstandPx(entwurf[0], e.latlng) < (grob ? 24 : 14)) { schliesseAb(); return; }
    entwurf.push(e.latlng); maus = null;
    if (entwurf.length === 1) zeichneFlaechen();
    zeichneEntwurf();
  }

  function zeichneEntwurf() {
    if (!ebeneEntwurf) return;
    ebeneEntwurf.clearLayers();
    var farbe = modus === "gehweg" ? GEHWEG.farbe : modus === "abzug" ? "#FF6B6F" : art.farbe;
    var p = entwurf.concat(maus && !grob ? [maus] : []), feld = p.map(function (q) { return [q.lng, q.lat]; });
    var mindest = modus === "gehweg" ? 2 : 3, wert = "";
    if (p.length > 1) {
      var stil = { pane: "entwurf", color: farbe, weight: modus === "gehweg" ? 6 : 3, fillColor: farbe, fillOpacity: .35, interactive: false };
      (modus === "gehweg" || p.length < 3 ? L.polyline(p, stil) : L.polygon(p, stil)).addTo(ebeneEntwurf);
      wert = modus === "gehweg" ? formatQm(laengeM(feld)) + " Meter" : p.length > 2 ? formatQm(ringQm(feld)) + " m²" : formatQm(laengeM(feld)) + " Meter";
      if (maus && !grob) L.tooltip({ permanent: true, direction: "right", offset: [16, 0], className: "oc-masse", opacity: 1 }).setLatLng(maus).setContent("<b>" + wert + "</b>").addTo(ebeneEntwurf);
    }
    entwurf.forEach(function (ll, i) {
      L.circleMarker(ll, { pane: "entwurf", radius: i === 0 && entwurf.length > 2 && modus !== "gehweg" ? 9 : 5, color: "#FFFFFF", weight: 3, fillColor: farbe, fillOpacity: 1, interactive: false }).addTo(ebeneEntwurf);
    });
    $("flaeche-fertig").disabled = entwurf.length < mindest;
    $("flaeche-fertig").textContent = modus === "gehweg" ? "Gehweg abschließen" : modus === "abzug" ? "Fläche abziehen" : "Fläche abschließen";
    $("flaeche-zurueck").disabled = entwurf.length === 0;
    zeigeTipp();
  }

  function zeigeTipp(fest) {
    var t = fest;
    if (!t) {
      var n = objekte[aktuell] ? objekte[aktuell].flaechen.length : 0;
      if (modus === "grundstueck") {
        t = laedt ? "Grundstücksgrenzen werden geladen …" : n ? "Weitere Grundstücke antippen oder zum Entfernen noch einmal antippen." : "Tippen Sie Ihr Grundstück an. Gebäude ziehen wir automatisch ab.";
      } else if (modus === "gehweg") {
        t = entwurf.length < 2 ? "Gehweg entlangklicken, vom Anfang über die Knicke bis zum Ende." : "Weiter klicken oder den Gehweg abschließen.";
      } else if (modus === "abzug") {
        t = !n ? "Erfassen Sie zuerst eine Fläche, danach können Sie Teile abziehen." : entwurf.length < 3 ? "Umranden Sie, was nicht geräumt werden soll, zum Beispiel eine Wiese." : "Weiter klicken oder die Fläche abziehen.";
      } else {
        t = katasterFehler && !entwurf.length ? "Die Grundstücksgrenzen sind gerade nicht abrufbar. Zeichnen Sie die Fläche einfach ein."
          : entwurf.length < 3 ? "Ecken der Fläche nacheinander anklicken." : "Auf den ersten Punkt klicken oder die Fläche abschließen.";
      }
    }
    var e = $("karte-tipp"); if (e.textContent !== t) e.textContent = t;
  }

  function schliesseAb() {
    var mindest = modus === "gehweg" ? 2 : 3;
    if (entwurf.length < mindest) return;
    var feld = entwurf.map(function (q) { return [q.lng, q.lat]; }), ring = feld.concat([feld[0]]);
    entwurf = []; maus = null;
    var l = objekte[aktuell].flaechen, meldung = "";
    if (modus === "gehweg") nimmAuf({ id: "w" + Date.now(), art: GEHWEG.name, farbe: GEHWEG.farbe, roh: feld, abzug: [], qm: 0, lm: laengeM(feld) });
    else {
      var geo = [[ring]];
      /* Überkreuzte Linien zu sauberen Flächen machen */
      try { geo = polygonClipping.union(geo); } catch (e) { /* bleibt, wie gezeichnet */ }
      if (modus === "abzug") {
        var vorher = l.reduce(function (s, x) { return s + x.qm; }, 0);
        l.forEach(function (x) { if (!x.lm) x.abzug.push(geo); });
        neuBerechnen();
        var weg = vorher - l.reduce(function (s, x) { return s + x.qm; }, 0);
        objekte[aktuell].flaechen = l.filter(function (x) { return x.lm || x.qm >= 2; });
        if (objekte[aktuell].flaechen.length !== l.length) neuBerechnen();
        meldung = weg >= 1 ? formatQm(weg) + " Quadratmeter abgezogen." : "Dort ist keine erfasste Fläche.";
      } else nimmAuf({ id: "f" + Date.now(), art: art.name, farbe: art.farbe, roh: geo, abzug: [], qm: 0 });
    }
    zeichneEntwurf();
    if (meldung) zeigeTipp(meldung);
  }

  $("flaeche-zurueck").addEventListener("click", function () { entwurf.pop(); zeichneEntwurf(); });
  $("flaeche-fertig").addEventListener("click", schliesseAb);

  function listeFlaechen() {
    var liste = $("flaechen-liste"), f = objekte[aktuell].flaechen;
    liste.innerHTML = f.map(function (x, i) {
      return '<li class="flaeche-zeile"><span class="flaeche-farbe" data-farbe="' + LVK.sicher(x.farbe) + '"></span>' +
        '<span class="flaeche-art">' + LVK.sicher(x.art) + (x.flurstueck ? "<small>Flurstück " + LVK.sicher(x.flurstueck) + "</small>" : "") + "</span>" +
        '<span class="flaeche-qm">' + menge(x) + "</span>" +
        '<button class="flaeche-weg" type="button" data-weg="' + i + '" aria-label="' + LVK.sicher(x.art) + ", " + menge(x) + ' entfernen">&times;</button></li>';
    }).join("");
    /* Farbe erst hier in die CSSOM: unter strenger CSP wäre ein style-Attribut nicht erlaubt */
    liste.querySelectorAll(".flaeche-farbe[data-farbe]").forEach(function (el) {
      el.style.setProperty("--flaechenfarbe", el.getAttribute("data-farbe"));
    });
    liste.querySelectorAll("[data-weg]").forEach(function (b) {
      b.addEventListener("click", function () {
        f.splice(Number(b.getAttribute("data-weg")), 1); aktivesElement = null;
        neuBerechnen(); zeichneKataster(); zeigeTipp();
      });
    });
    $("summe-text").textContent = f.length ? summeText(f).replace(" · ", "\n") : "Noch keine Fläche";
    $("zu-schritt-3").disabled = f.length === 0;
  }

  $("zu-schritt-3").addEventListener("click", function () { zeigeSchritt(3); });

  /* --------------------------------------------- Schritt 3: Betriebsdaten */
  $("objektart").addEventListener("click", function (e) {
    var k = e.target.closest("[data-wert]");
    if (!k) return;
    this.querySelectorAll(".wahl").forEach(function (c) {
      var an = c === k;
      c.classList.toggle("aktiv", an);
      c.setAttribute("aria-checked", String(an));
    });
    objekte[aktuell].objektart = k.getAttribute("data-wert");
  });

  $("gefahren").addEventListener("click", function (e) {
    var k = e.target.closest("[data-wert]");
    if (!k) return;
    k.classList.toggle("aktiv");
    k.setAttribute("aria-pressed", String(k.classList.contains("aktiv")));
    var wert = k.getAttribute("data-wert");
    var g = objekte[aktuell].gefahren;
    var i = g.indexOf(wert);
    if (i > -1) g.splice(i, 1); else g.push(wert);
  });

  $("betriebsbeginn").addEventListener("change", function () {
    objekte[aktuell].betriebsbeginn = this.value;
  });
  $("bereitschaft").addEventListener("change", function () {
    objekte[aktuell].bereitschaft = this.value;
  });

  $("objekt-weiteres").addEventListener("click", function () {
    $("gefahren").querySelectorAll(".wahl").forEach(function (c) {
      c.classList.remove("aktiv");
      c.setAttribute("aria-pressed", "false");
    });
    $("adresse").value = "";
    treffer.innerHTML = "";
    zeigeSchritt(1);
    $("adresse").focus();
  });

  /* ------------------------------------------- Schritt 4: Zusammenfassung */
  $("zu-schritt-4").addEventListener("click", function () {
    var gesamt = 0, gesamtLm = 0;
    objekte.forEach(function (o) {
      o.flaechen.forEach(function (f) { gesamt += f.qm; gesamtLm += f.lm || 0; });
    });
    $("bilanz-qm").textContent = formatQm(gesamt);
    $("bilanz-lm").textContent = formatQm(gesamtLm);
    $("bilanz-lm-zeile").hidden = !(gesamtLm > 0);

    $("bilanz-objekte").innerHTML = objekte.map(function (o) {
      var arten = o.flaechen.map(function (f) { return f.art; });
      var einmalig = arten.filter(function (a, i) { return arten.indexOf(a) === i; });
      return '<li class="objekt-karte-mini">' +
        "<div><strong>" + LVK.sicher(o.bezeichnung) + "</strong>" +
        "<span>" + LVK.sicher(o.objektart) + " · sicher ab " +
        LVK.sicher(o.betriebsbeginn) + " Uhr · " +
        LVK.sicher(einmalig.join(", ") || "keine Fläche erfasst") + "</span></div>" +
        '<span class="flaeche-qm">' + summeText(o.flaechen) + "</span></li>";
    }).join("");

    /* Preisspanne erscheint nur, wenn in daten.js freigeschaltet */
    var alteSpanne = document.getElementById("bilanz-spanne");
    if (alteSpanne) alteSpanne.remove();
    var sp = LVK.spanne(objekte);
    if (sp) {
      var euro = function (n) {
        return new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR",
          maximumFractionDigits: 0 }).format(n);
      };
      var box = document.createElement("div");
      box.className = "spanne";
      box.id = "bilanz-spanne";
      box.innerHTML = '<p class="summe-label">Grobe Preisspanne</p>' +
        '<p class="spanne-zahl">' + euro(sp.von) + " – " + euro(sp.bis) +
        "<small>pro Saison</small></p>" +
        '<p class="spanne-text">' + LVK.preise.hinweis + "</p>";
      document.querySelector("#objekt-check .bilanz").appendChild(box);
    }

    zeigeSchritt(4);
  });

  $("zurueck-schritt-3").addEventListener("click", function () { zeigeSchritt(3); });

  $("anfrage-form").addEventListener("submit", function (e) {
    e.preventDefault();
    LVK.sendeFormular(this, $("anfrage-status"), {
      art: "Objekt-Check",
      name: $("a-name").value,
      firma: $("a-firma").value,
      email: $("a-mail").value,
      telefon: $("a-tel").value,
      nachricht: $("a-text").value,
      objekte: objekte.map(function (o) {
        return {
          adresse: o.bezeichnung,
          objektart: o.objektart,
          betriebsbeginn: o.betriebsbeginn,
          bereitschaft: o.bereitschaft,
          gefahren: o.gefahren,
          gesamtQm: Math.round(o.flaechen.reduce(function (a, f) { return a + f.qm; }, 0)),
          gehwegLaufmeter: Math.round(o.flaechen.reduce(function (a, f) { return a + (f.lm || 0); }, 0)),
          flaechen: o.flaechen.map(function (f) {
            return {
              art: f.art,
              qm: Math.round(f.qm),
              laufmeter: f.lm ? Math.round(f.lm) : undefined,
              flurstueck: f.flurstueck || undefined,
              /* GeoJSON-Koordinaten [Länge, Breite]: bei Gehwegen eine Linie, sonst ein MultiPolygon */
              koordinaten: rundeKoordinaten(f.lm ? f.roh : f.geo)
            };
          })
        };
      })
    });
  });

})();
