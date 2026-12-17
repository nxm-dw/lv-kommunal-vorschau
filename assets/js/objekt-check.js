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

  /* Kennt die Adresssuche die Hausnummer nicht, hilft das Kataster weiter:
     dafür merken wir uns die getippte Nummer, bevor das Feld überschrieben wird. */
  var getippteNummer = "";
  /* Kartenbibliothek liegt auf dem eigenen Server: schon beim Antippen des Feldes holen */
  $("adresse").addEventListener("focus", function () { ladeKarte().catch(function () {}); }, { once: true });
  $("adresse").addEventListener("input", function (e) {
    if (!e.isTrusted) return;
    var t = this.value.match(/\D\s(\d{1,3}\s?[a-z]?)(?![\wäöüß])/i);
    getippteNummer = t ? t[1] : "";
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
      strasse: p.street || p.name || "", hausnummer: p.housenumber || getippteNummer, hausnummerSicher: !!p.housenumber,
      parzellen: [], seiten: [], extras: [], abzug: [], breite: 1.5, ganz: false,
      flaechen: [],
      objektart: "Gewerbe- oder Industriefläche",
      betriebsbeginn: "06:30",
      bereitschaft: "Saisonvertrag mit Dauerbereitschaft",
      gefahren: []
    });
    aktuell = objekte.length - 1;
    ladeVorab(objekte[aktuell]);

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

  /* -------------------------------------------- Schritt 2: Flächen erfassen
     Ausgangspunkt ist die Räumpflicht: Das Grundstück zur Adresse wird im
     Kataster gesucht, seine Kanten zur Straße werden erkannt, davor liegt der
     Streifen in der Breite der Satzung. Alles Weitere (Zugang, Zufahrt,
     Parkplatz, ganzes Grundstück) kommt nur auf Wunsch dazu. */

  /* Amtliches Kataster (ALKIS, vereinfachtes Schema), frei nutzbar und direkt
     aus dem Browser abrufbar: Flurstücke, Gebäude und tatsächliche Nutzung. */
  var KATASTER = {
    "Hessen": "https://www.gds.hessen.de/wfs2/aaa-suite/cgi-bin/alkis/vereinf/wfs",
    "Rheinland-Pfalz": "https://geo5.service24.rlp.de/wfs/alkis_rp.fcgi"
  };
  /* Räumbreiten: dieselben geprüften Angaben wie im Abschnitt #raeumpflicht.
     Wer sie dort ändert, ändert sie hier mit. Für alle anderen Orte steht 1,50 m
     als Richtwert und wird auch so benannt. */
  var BREITEN = [
    [/^Wiesbaden/, 1.5, "Satzung Wiesbaden: mindestens 1 Meter räumen, bei Glätte mindestens 1,50 Meter streuen."],
    [/^Limburg/, 1.5, "Satzung Limburg: Gehweg in einer Breite von 1,50 Meter."],
    [/^Mainz$/, 1.5, "Satzung Mainz: 1,50 Meter, bei schmalerem Gehweg mindestens 1 Meter."],
    [/^Idstein/, 1.5, "Satzung Idstein: bei Eisglätte den Gehweg in voller Breite streuen. 1,50 Meter ist unser Richtwert."]
  ];
  var LINIEN = {
    gehweg:  { art: "Gehweg", farbe: "#FFB01F", breite: 1.5, knopf: "Gehweg übernehmen", tipp: "Gehweg entlangklicken, vom Anfang über die Knicke bis zum Ende." },
    zugang:  { art: "Zugang zum Haus", farbe: "#B48EF0", breite: 1.25, knopf: "Zugang übernehmen", tipp: "Erst an der Straße klicken, dann an der Haustür." },
    zufahrt: { art: "Zufahrt", farbe: "#5CC8F2", breite: 3, knopf: "Zufahrt übernehmen", tipp: "Erst an der Straße klicken, dann an der Garage oder am Stellplatz." }
  };
  var PARKPLATZ = { art: "Parkplatz oder Hof", farbe: "#6FCF7C" };
  var GANZ = { art: "Ganzes Grundstück", farbe: "#009EE0" };

  var GML = "http://www.opengis.net/gml/3.2";
  var flurstuecke = {}, gebaeude = {}, strassen = {}, laedt = 0, katasterFehler = false;
  var ebeneKataster = null, ebeneFlaechen = null, ebeneEntwurf = null, ebeneSchnee = null;
  var entwurf = [], maus = null, schnee = false, modus = "wahl";
  var grob = matchMedia("(pointer: coarse)").matches, ruhigeBewegung = matchMedia("(prefers-reduced-motion: reduce)").matches;

  /* Ausschnitte sind überall [Süd, West, Nord, Ost] */
  function ausschnitt(g) { return [g.getSouth(), g.getWest(), g.getNorth(), g.getEast()]; }
  function umfasst(a, b) { return a[0] <= b[0] && a[1] <= b[1] && a[2] >= b[2] && a[3] >= b[3]; }

  /* --- Luftbild als ein einziges Bild statt vieler Kacheln.
     Der hessische Dienst lässt parallele Abrufe bis zu 15 Sekunden warten, ein
     einzelnes großes Bild kommt in unter einer Sekunde. Amtliche Orthophotos
     haben 20 cm je Pixel, mehr anzufordern bringt nur Datenmenge. */
  var LUFTBILD = {
    "Hessen": ["https://www.gds-srv.hessen.de/cgi-bin/lika-services/ogc-free-images.ows", "he_dop20_rgb", "Luftbild und Grenzen: HVBG"],
    "Rheinland-Pfalz": ["https://geo4.service24.rlp.de/wms/rp_dop20.fcgi", "rp_dop20", "Luftbild und Grenzen &copy; GeoBasis-DE / LVermGeoRP, dl-de/by-2-0"]
  };
  function holeBild(land, b) {
    var q = LUFTBILD[land], R = 6378137, rad = Math.PI / 180;
    var x = function (l) { return l * rad * R; }, y = function (l) { return Math.log(Math.tan(Math.PI / 4 + l * rad / 2)) * R; };
    var box = [x(b[1]), y(b[0]), x(b[3]), y(b[2])], breit = box[2] - box[0], hoch = box[3] - box[1];
    var jePixel = Math.max(0.2 / Math.cos(b[0] * rad), breit / 2000, hoch / 2000);
    var u = q[0] + "?service=WMS&request=GetMap&version=1.3.0&layers=" + q[1] + "&styles=&crs=EPSG:3857&format=image/jpeg&width=" +
      Math.round(breit / jePixel) + "&height=" + Math.round(hoch / jePixel) + "&bbox=" + box.map(function (n) { return n.toFixed(2); }).join(",");
    return new Promise(function (fertig, daneben) {
      var offen = 0, zweit = null;
      var versuch = function (zusatz) {
        var img = new Image(); offen++;
        img.alt = "";
        img.onload = function () { clearTimeout(zweit); fertig({ img: img, b: b, jePixel: jePixel }); };
        img.onerror = function () { if (!--offen) daneben(new Error("Luftbild nicht abrufbar")); };
        img.src = u + zusatz;
      };
      versuch("");
      zweit = setTimeout(function () { versuch("&versuch=2"); }, 2500);      /* hängt der Dienst, hilft ein zweiter Abruf */
      setTimeout(function () { daneben(new Error("Zeit abgelaufen")); }, 5000);
    });
  }
  function weltbild() {
    return L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", { maxZoom: 22, maxNativeZoom: 19, attribution: "Esri, Maxar" });
  }
  /* Antwortet der Landesdienst nicht, kommt das Luftbild von Esri, gröber, aber nie eine leere Karte */
  function ersatzBild(o) {
    if (o !== objekte[aktuell] || !sat || sat.ersatz || !sat.addLayer) return;
    sat.ersatz = weltbild(); sat.addLayer(sat.ersatz);
  }
  var bilder = [], bildUnterwegs = null;
  function zeigeBild(x, o) {
    if (o !== objekte[aktuell] || !sat) return;
    x.ebene = L.imageOverlay(x.img, [[x.b[0], x.b[1]], [x.b[2], x.b[3]]], { attribution: LUFTBILD[o.land][2], className: "oc-luftbild" }).addTo(sat);
    bilder.push(x);
    if (bilder.length > 4) sat.removeLayer(bilder.shift().ebene);
  }
  function ladeBild() {
    var o = objekte[aktuell];
    if (!karte || !o || !LUFTBILD[o.land]) return;
    var sicht = ausschnitt(karte.getBounds()), bedarf = 40075016.7 / 256 / Math.pow(2, karte.getZoom());
    var reicht = function (x) { return umfasst(x.b, sicht) && x.jePixel <= Math.max(0.33, bedarf * 1.7); };
    if (bilder.some(reicht) || bildUnterwegs && umfasst(bildUnterwegs, sicht)) return;
    var weit = ausschnitt(karte.getBounds().pad(0.4));
    bildUnterwegs = weit;
    holeBild(o.land, weit).then(function (x) { zeigeBild(x, o); }, function () { ersatzBild(o); }).then(function () { if (bildUnterwegs === weit) bildUnterwegs = null; });
  }

  /* Alles, was von außen kommt, startet im Moment der Adresswahl, noch bevor die Karte steht */
  function ladeVorab(o) {
    if (!KATASTER[o.land]) return;
    var b = [o.lat - 0.0011, o.lng - 0.0024, o.lat + 0.0011, o.lng + 0.0024];
    o.vorabBereich = b;
    o.vorabBild = holeBild(o.land, b);
    o.vorabBild.catch(function () {});
    ladeGebiet(b, KATASTER[o.land]).catch(function () {});
  }
  var gebiete = [];
  function ladeGebiet(b, basis) {
    var da = gebiete.filter(function (g) { return umfasst(g.b, b); })[0];
    if (da) return da.p;
    var g = { b: b };
    g.p = Promise.all(["Flurstueck", "GebaeudeBauwerk", "Nutzung"].map(function (t) { return holeKataster(t, b, basis); })).then(function (r) {
      [flurstuecke, gebaeude, strassen].forEach(function (ziel, i) { r[i].forEach(function (f) { ziel[f.id] = f; }); });
      g.fertig = true;
    });
    g.p.catch(function () { gebiete = gebiete.filter(function (x) { return x !== g; }); });
    gebiete.push(g);
    return g.p;
  }

  /* Die Landesdienste lassen einzelne Abrufe hängen oder weisen sie ab. Nach 1,5 Sekunden
     läuft deshalb ein zweiter Versuch mit, die erste Antwort zählt. Nach 9 Sekunden ist
     Schluss, dann geht es mit dem Einzeichnen von Hand weiter. */
  function holeText(u) {
    return new Promise(function (fertig, daneben) {
      var n = 0, offen = 0, ende = false, uhren = [], abbruch = new AbortController();
      function schluss(tun, wert) { if (ende) return; ende = true; uhren.forEach(clearTimeout); tun(wert); abbruch.abort(); }
      function versuch() {
        if (ende || n >= 4) return;
        n++; offen++;
        fetch(u + (n > 1 ? "&versuch=" + n : ""), { signal: abbruch.signal })
          .then(function (r) { if (!r.ok) throw new Error(r.status); return r.text(); })
          .then(function (t) { if (t.indexOf("FeatureCollection") < 0) throw new Error("Katasterantwort unlesbar"); schluss(fertig, t); })
          .catch(function (f) { offen--; if (ende) return; if (n < 4) uhren.push(setTimeout(versuch, 300)); else if (!offen) schluss(daneben, f); });
      }
      versuch();
      uhren.push(setTimeout(versuch, 1500), setTimeout(versuch, 4000), setTimeout(function () { schluss(daneben, new Error("Zeit abgelaufen")); }, 9000));
    });
  }
  function holeKataster(typ, g, basis) {
    var bbox = g.map(function (x) { return x.toFixed(6); }).join(",");
    var u = basis + "?service=WFS&version=2.0.0&request=GetFeature&typenames=ave:" + typ + "&count=1500" +
      "&srsName=urn:ogc:def:crs:EPSG::4326&bbox=" + bbox + ",urn:ogc:def:crs:EPSG::4326";
    return holeText(u).then(function (t) {
      var x = new DOMParser().parseFromString(t, "text/xml"), ergebnis = [];
      if (!x.documentElement || x.documentElement.localName !== "FeatureCollection") throw new Error("Katasterantwort unlesbar");
      [].forEach.call(x.getElementsByTagNameNS("*", typ), function (f) {
        var feld = function (n) { var e = f.getElementsByTagNameNS("*", n)[0]; return e ? e.textContent.trim() : ""; };
        var nutzart = feld("nutzart");
        if (typ === "Nutzung" && !/Straßenverkehr|^Weg|^Platz/.test(nutzart)) return;
        var geo = [].map.call(f.getElementsByTagNameNS(GML, "Polygon"), function (p) {
          return [].map.call(p.getElementsByTagNameNS(GML, "posList"), function (q) {
            var v = q.textContent.trim().split(/\s+/).map(Number), ring = [];
            for (var i = 0; i + 1 < v.length; i += 2) ring.push([v[i + 1], v[i]]);
            return ring;
          }).filter(function (ring) { return ring.length > 3; });
        }).filter(function (p) { return p.length; });
        if (!geo.length) return;
        var nenner = feld("flstnrnen");
        ergebnis.push({ id: f.getAttributeNS(GML, "id") || JSON.stringify(geo[0][0][0]), geo: geo, kasten: kasten(geo),
          nr: feld("flstnrzae") + (nenner ? "/" + nenner : ""), lage: feld("lagebeztxt"), gemeinde: feld("gemeinde"), weg: /^Weg/.test(nutzart) });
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
  function werte(o) { return Object.keys(o).map(function (k) { return o[k]; }); }

  function ladeKataster() {
    var o = objekte[aktuell], basis = o && KATASTER[o.land];
    if (!basis || !karte || karte.getZoom() < 17) { zeichneKataster(); return; }
    var sicht = ausschnitt(karte.getBounds()), bekannt = gebiete.filter(function (g) { return umfasst(g.b, sicht); })[0];
    if (bekannt && bekannt.fertig && o.begonnen) { zeichneKataster(); return; }
    laedt++; zeigeTipp();
    ladeGebiet(bekannt ? bekannt.b : ausschnitt(karte.getBounds().pad(0.35)), basis).then(function () {
      katasterFehler = false;
    }).catch(function () { katasterFehler = true; }).then(function () {
      laedt--;
      if (o !== objekte[aktuell]) return;
      if (katasterFehler && !o.begonnen) { o.ohneKataster = true; setzeModus("gehweg"); }
      else if (!o.begonnen) beginne(o);
      else if (!katasterFehler) berechnePflicht();      /* Nachgeladene Straßen und Gebäude berücksichtigen */
      zeichneKataster(); zeigePflicht(); zeigeTipp();
    });
  }

  /* ---------------------------------- Grundstück zur Adresse finden */
  function glatt(s) { return String(s || "").toLowerCase().replace(/straße|strasse|str\./g, "str").replace(/[^a-z0-9äöüß]/g, ""); }
  function istStrasse(q) { return werte(strassen).some(function (s) { return q[0] >= s.kasten[0] && q[0] <= s.kasten[2] && q[1] >= s.kasten[1] && q[1] <= s.kasten[3] && drin(q, s.geo); }); }
  function beginne(o) {
    o.begonnen = true;
    var alle = werte(flurstuecke), q = [o.lng, o.lat], treffer = [];
    var nah = function (f) { return abstandM(q, f.geo) < (o.hausnummerSicher ? 150 : 400); };
    /* Erst die Hausnummer, bei „38-40“ danach die einzelnen Nummern */
    if (o.strasse && o.hausnummer) [[o.hausnummer], o.hausnummer.split(/[-–\/]/)].forEach(function (nummern) {
      var adr = nummern.map(function (n) { return glatt(o.strasse + n); });
      if (!treffer.length) treffer = alle.filter(function (f) {
        return f.lage.split(/[;,|]/).some(function (t) { return adr.indexOf(glatt(t)) > -1; }) && nah(f);
      });
    });
    o.geraten = !treffer.length && !o.hausnummerSicher;
    if (!treffer.length) treffer = alle.filter(function (f) { return drin(q, f.geo); }).filter(function () { return !istStrasse(q); });
    if (!treffer.length) {
      /* Der Adresspunkt liegt auf der Straße: nächstes bebautes Grundstück nehmen */
      var bebaut = alle.filter(function (f) { return /\d/.test(f.lage); }).map(function (f) { return [abstandM(q, f.geo), f]; }).sort(function (a, b) { return a[0] - b[0]; })[0];
      if (bebaut && bebaut[0] < 30) treffer = [bebaut[1]];
    }
    o.parzellen = treffer.map(function (f) { return f.id; });
    if (treffer.length) {
      var regel = BREITEN.filter(function (b) { return b[0].test(treffer[0].gemeinde); })[0];
      o.gemeinde = treffer[0].gemeinde;
      o.breite = regel ? regel[1] : 1.5;
      o.regel = regel ? regel[2] : "1,50 Meter ist ein üblicher Richtwert. Verbindlich ist die Satzung in " + (o.gemeinde || "Ihrem Ort") + ".";
      var k = treffer.map(function (f) { return f.kasten; }).reduce(function (a, b) { return [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])]; });
      karte.fitBounds([[k[1], k[0]], [k[3], k[2]]], { padding: [70, 70], maxZoom: 20.5, animate: !ruhigeBewegung });
    }
    berechnePflicht();
  }

  /* ------------------------------------- Rechnen in Metern vor Ort */
  var K = 6378137 * Math.PI / 180;
  function meter(q) { var o = objekte[aktuell]; return [(q[0] - o.lng) * K * Math.cos(o.lat * Math.PI / 180), (q[1] - o.lat) * K]; }
  function grad(p) { var o = objekte[aktuell]; return [p[0] / (K * Math.cos(o.lat * Math.PI / 180)) + o.lng, p[1] / K + o.lat]; }
  function weite(a, b) { return Math.hypot(b[0] - a[0], b[1] - a[1]); }
  function linieM(p) { var s = 0; for (var i = 1; i < p.length; i++) s += weite(p[i - 1], p[i]); return s; }
  function abstandM(q, geo) {
    if (drin(q, geo)) return 0;
    var p = meter(q), min = Infinity;
    geo.forEach(function (poly) { for (var i = 1; i < poly[0].length; i++) {
      var a = meter(poly[0][i - 1]), b = meter(poly[0][i]), l = Math.pow(weite(a, b), 2) || 1;
      var t = Math.max(0, Math.min(1, ((p[0] - a[0]) * (b[0] - a[0]) + (p[1] - a[1]) * (b[1] - a[1])) / l));
      min = Math.min(min, weite(p, [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]));
    } });
    return min;
  }

  /* Streifen entlang einer Linie: links und rechts unterschiedlich breit.
     Rechtecke je Teilstück, an den Knicken auf Gehrung geschlossen. */
  function streifen(p, links, rechts) {
    var teile = [], n = [];
    p = p.filter(function (q, i) { return !i || weite(q, p[i - 1]) > 0.02; });
    if (p.length < 2) return [];
    for (var i = 1; i < p.length; i++) { var l = weite(p[i - 1], p[i]); n.push([-(p[i][1] - p[i - 1][1]) / l, (p[i][0] - p[i - 1][0]) / l]); }
    var plus = function (q, v, b) { return [q[0] + v[0] * b, q[1] + v[1] * b]; };
    n.forEach(function (v, j) {
      var a = p[j], b = p[j + 1];
      teile.push([plus(a, v, links), plus(a, v, -rechts), plus(b, v, -rechts), plus(b, v, links)]);
      if (!j) return;
      var u = n[j - 1], m = [u[0] + v[0], u[1] + v[1]], g = Math.hypot(m[0], m[1]);
      if (g < 0.5) return;                                   /* Spitzkehre, dort keine Gehrung */
      var f = 2 / (g * g);
      [links, -rechts].forEach(function (b2) { if (b2) teile.push([a, plus(a, u, b2), plus(a, m, b2 * f), plus(a, v, b2)]); });
    });
    var geo = teile.map(function (r) { r = r.map(grad); return [r.concat([r[0]])]; });
    try { return polygonClipping.union.apply(polygonClipping, geo.map(function (x) { return [x]; })); } catch (e) { return geo; }
  }

  /* ---------------------------------------- Straßenkanten erkennen */
  function vereint(ids) {
    var g = ids.map(function (id) { return flurstuecke[id]; }).filter(Boolean).map(function (f) { return f.geo; });
    if (!g.length) return [];
    try { return polygonClipping.union.apply(polygonClipping, g); } catch (e) { return [].concat.apply([], g); }
  }
  function strassenName(q) {
    var f = werte(flurstuecke).filter(function (x) { return q[0] >= x.kasten[0] && q[0] <= x.kasten[2] && q[1] >= x.kasten[1] && q[1] <= x.kasten[3] && drin(q, x.geo); })[0];
    var t = f ? f.lage.split(/[;|]/).map(function (s) { return s.trim(); }).filter(function (s) { return s && !/^[ABLK]\s?\d/.test(s); })[0] : "";
    return (t || "").replace(/\s+\d+\s?[a-z]?$/i, "");
  }
  function strassenSeiten(geo) {
    var k = kasten(geo), rand = 0.0001, nah = werte(strassen).filter(function (s) { return beruehrt(s.kasten, [k[0] - rand, k[1] - rand, k[2] + rand, k[3] + rand]); });
    var seiten = [];
    geo.forEach(function (poly) {
      var ring = poly[0].map(meter), s = 0, i;
      for (i = 1; i < ring.length; i++) s += ring[i - 1][0] * ring[i][1] - ring[i][0] * ring[i - 1][1];
      var aussen = s > 0 ? -1 : 1, proben = [];              /* gegen den Uhrzeiger liegt außen rechts */
      for (i = 1; i < ring.length; i++) {
        var a = ring[i - 1], b = ring[i], l = weite(a, b), n = Math.max(1, Math.ceil(l / 0.5));
        if (l < 0.02) continue;
        var v = [-(b[1] - a[1]) / l * aussen, (b[0] - a[0]) / l * aussen], punkt = function (t) { return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; };
        for (var j = 0; j < n; j++) {
          var m = punkt((j + .5) / n), treffer = null;
          [0.5, 1.2].forEach(function (d) {
            var q = grad([m[0] + v[0] * d, m[1] + v[1] * d]);
            if (!treffer) treffer = nah.filter(function (x) { return drin(q, x.geo); })[0] || null;
          });
          proben.push({ a: punkt(j / n), b: punkt((j + 1) / n), an: !!treffer, weg: treffer && treffer.weg, w: Math.atan2(b[1] - a[1], b[0] - a[0]), v: v });
        }
      }
      if (!proben.length) return;
      /* Lücken bis 1 Meter schließen, dann am ersten Nicht-Straßenstück beginnen */
      var N = proben.length;
      for (i = 0; i < N; i++) if (!proben[i].an && proben[(i + N - 1) % N].an && (proben[(i + 1) % N].an || proben[(i + 2) % N].an)) { proben[i].an = true; proben[i].weg = proben[(i + N - 1) % N].weg; }
      var start = 0; while (start < N && proben[start].an) start++;
      var stueck = null, liste = [];
      for (i = 0; i < N; i++) {
        var p = proben[(start + i) % N];
        if (!p.an) { stueck = null; continue; }
        var knick = stueck ? Math.abs(Math.atan2(Math.sin(p.w - stueck.w), Math.cos(p.w - stueck.w))) : 0;
        if (!stueck || knick > 0.6 || stueck.weg !== p.weg) { var vorher = stueck; stueck = { punkte: [p.a], weg: p.weg, aussen: aussen, v: p.v, folgt: !!vorher && vorher.weg === p.weg }; liste.push(stueck); }
        stueck.w = p.w; stueck.punkte.push(p.b);
      }
      /* Abgeschrägte Ecken sind keine eigene Straßenseite, sie gehören zur vorigen */
      liste = liste.reduce(function (l, x) {
        var z = l[l.length - 1];
        if (x.folgt && z && (linieM(x.punkte) < 7 || linieM(z.punkte) < 7 && !z.lang)) { z.punkte = z.punkte.concat(x.punkte.slice(1)); if (linieM(x.punkte) >= 7) { z.lang = true; z.v = x.v; } }
        else { x.lang = linieM(x.punkte) >= 7; l.push(x); }
        return l;
      }, []);
      liste.forEach(function (x) {
        /* Zwischenpunkte auf gerader Strecke weglassen */
        x.punkte = x.punkte.filter(function (q, i2, l2) {
          if (!i2 || i2 === l2.length - 1) return true;
          var c = l2[i2 - 1], d = l2[i2 + 1];
          return Math.abs((q[0] - c[0]) * (d[1] - c[1]) - (q[1] - c[1]) * (d[0] - c[0])) / (weite(c, d) || 1) > 0.01;
        });
        x.lm = linieM(x.punkte);
        if (x.lm >= 1) seiten.push(x);
      });
    });
    seiten.forEach(function (x) {
      var rest = x.lm / 2, m = x.punkte[0], v = x.v;
      for (var i = 1; i < x.punkte.length; i++) { var l = weite(x.punkte[i - 1], x.punkte[i]); if (rest <= l) { var t = rest / l, a = x.punkte[i - 1], b = x.punkte[i]; m = [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]; v = [-(b[1] - a[1]) / l * x.aussen, (b[0] - a[0]) / l * x.aussen]; break; } rest -= l; }
      x.mitte = m; x.normal = v;
      x.name = strassenName(grad([m[0] + v[0] * 2, m[1] + v[1] * 2])) || (x.weg ? "Weg" : "Straße");
      x.schluessel = Math.round(m[0]) + "/" + Math.round(m[1]);
    });
    return seiten.sort(function (a, b) { return (a.weg ? 1 : 0) - (b.weg ? 1 : 0) || b.lm - a.lm; });
  }

  function berechnePflicht() {
    var o = objekte[aktuell], grund = vereint(o.parzellen);
    o.grund = grund;
    var alt = {}; (o.seiten || []).forEach(function (x) { alt[x.schluessel] = x.an; });
    o.seiten = grund.length ? strassenSeiten(grund) : [];
    /* Wege bleiben zunächst aus. Nur wo es gar keine Straße gibt (Altstadt, Wohnweg),
       gilt der Weg aus der Adresse, sonst der längste. */
    var nurWege = o.seiten.length && o.seiten.every(function (x) { return x.weg; }), adresse = glatt(o.strasse);
    var passt = nurWege && o.seiten.some(function (x) { return glatt(x.name) === adresse; });
    o.seiten.forEach(function (x, i) {
      x.an = x.schluessel in alt ? alt[x.schluessel] : nurWege ? (passt ? glatt(x.name) === adresse : i === 0) : !x.weg;
    });
    baueFlaechen();
  }

  /* Aus Straßenseiten und Extras die Liste bauen, die am Ende verschickt wird */
  function baueFlaechen() {
    var o = objekte[aktuell], neu = !o.flaechen.length, k, boden;
    o.seiten.forEach(function (x) {
      x.streifen = streifen(x.punkte.map(function (q) { return q; }), x.aussen > 0 ? o.breite : 0, x.aussen > 0 ? 0 : o.breite);
      if (!x.streifen.length) return;
      k = kasten(x.streifen);
      boden = werte(strassen).filter(function (s) { return beruehrt(s.kasten, k); }).map(function (s) { return s.geo; });
      try { if (boden.length) x.streifen = polygonClipping.intersection(x.streifen, boden.length > 1 ? polygonClipping.union.apply(polygonClipping, boden) : boden[0]); } catch (e) { /* ungeschnitten weiter */ }
      x.streifen = ohne(x.streifen, [o.grund]);
    });
    var liste = o.seiten.filter(function (x) { return x.an; }).map(function (x) {
      return { id: "p" + x.schluessel, pflicht: true, art: "Gehweg", strasse: x.name, farbe: LINIEN.gehweg.farbe, roh: x.streifen, abzug: o.abzug, lm: x.lm, breite: o.breite, neu: neu };
    }).concat(o.extras.filter(function (x) { return x.id !== "ganz"; }));
    if (o.ganz && o.grund.length) liste.push({ id: "ganz", art: GANZ.art, farbe: GANZ.farbe, roh: o.grund, abzug: o.abzug, flurstueck: o.parzellen.map(function (id) { return flurstuecke[id].nr; }).join(", "), neu: o.ganz === "neu" });
    if (o.ganz) o.ganz = true;
    var vorher = [];
    o.flaechen = liste.filter(function (x) {
      x.geo = netto(x, vorher); x.qm = geoQm(x.geo);
      if (x.qm < 0.5) return false;
      vorher.push(x.geo); return true;
    });
    zeichneKataster(); zeichneFlaechen(); zeigePflicht(); listeFlaechen();
  }

  /* --------------------------------------------------------------- Karte */
  function baueKarte(o) {
    var mitte = [o.lat, o.lng];
    if (!karte) {
      karte = L.map("objekt-karte", { center: mitte, zoom: 19, maxZoom: 22, minZoom: 15, doubleClickZoom: false, scrollWheelZoom: false, zoomControl: false, zoomSnap: 0.5 });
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
        layers: "de_basemapde_web_raster_farbe", format: "image/png", transparent: false, maxZoom: 22, tileSize: 512,
        attribution: "Karte &copy; GeoBasis-DE / BKG"
      });
      karte.on("click", aufKarteGeklickt);
      karte.on("dblclick", function () {
        if (!istZeichnen()) return;
        if (entwurf.length > 1 && abstandPx(entwurf[entwurf.length - 1], entwurf[entwurf.length - 2]) < 8) entwurf.pop();
        schliesseAb();
      });
      karte.on("mousemove", function (e) { if (istZeichnen() && entwurf.length) { maus = e.latlng; zeichneEntwurf(); } });
      karte.on("moveend", function () { ordneSchilder(); ladeBild(); ladeKataster(); });
      $("objekt-karte").addEventListener("keydown", function (e) {
        if (!istZeichnen()) return;
        if (e.key === "Enter" && entwurf.length) { e.preventDefault(); schliesseAb(); }
        else if (e.key === "Escape") setzeModus("wahl");
        else if (e.key === "Backspace" && entwurf.length) { e.preventDefault(); entwurf.pop(); zeichneEntwurf(); }
      });
      $("ansicht-sat").addEventListener("click", function () { wechsleAnsicht(true); });
      $("ansicht-karte").addEventListener("click", function () { wechsleAnsicht(false); });
      $("ansicht-schnee").addEventListener("click", function () {
        schnee = !schnee; this.setAttribute("aria-pressed", String(schnee)); zeichneKataster(); zeichneFlaechen();
      });
    } else {
      karte.setView(mitte, 19, { animate: false });
    }
    /* Amtliche Orthophotos mit 20 cm je Pixel, schärfer gibt es frei nicht.
       Außerhalb von Hessen und Rheinland-Pfalz das weltweite Bild von Esri. */
    if (sat) karte.removeLayer(sat);
    bilder = []; bildUnterwegs = null;
    sat = LUFTBILD[o.land] ? L.layerGroup()
      : weltbild();
    if (o.vorabBild) {
      bildUnterwegs = o.vorabBereich;
      o.vorabBild.then(function (x) { bildUnterwegs = null; zeigeBild(x, o); }, function () { bildUnterwegs = null; ersatzBild(o); });
    }
    wechsleAnsicht(true);
    entwurf = []; maus = null; katasterFehler = false; schnee = false; $("ansicht-schnee").setAttribute("aria-pressed", "false");
    o.ohneKataster = !KATASTER[o.land];
    setzeModus(o.ohneKataster ? "gehweg" : "wahl");
    zeichneFlaechen(); zeigePflicht(); listeFlaechen();
    setTimeout(function () { karte.invalidateSize(); ladeBild(); ladeKataster(); }, 30);
    /* Die Hinweisleiste darüber kann ein- oder zweizeilig sein, die Karte gleicht das aus */
    if (window.ResizeObserver && !$("objekt-karte").beobachtet) {
      $("objekt-karte").beobachtet = new ResizeObserver(function () { if (karte) karte.invalidateSize({ pan: false }); });
      $("objekt-karte").beobachtet.observe($("objekt-karte"));
    }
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
  function istZeichnen() { return modus !== "wahl"; }
  function setzeModus(m) {
    if (m !== "wahl" && objekte[aktuell]) { objekte[aktuell].bestaetigt = true; objekte[aktuell].sucht = false; }
    modus = m; entwurf = []; maus = null;
    wurzel.querySelectorAll("[data-werkzeug]").forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-werkzeug") === m)); });
    $("oc-zeichenleiste").hidden = !istZeichnen();
    $("oc-linienbreite").hidden = !LINIEN[m];
    if (LINIEN[m]) $("oc-linienbreite-wert").textContent = formatM(LINIEN[m].breite);
    $("karte-huelle").setAttribute("data-modus", m);
    if (karte) { zeichneKataster(); zeichneFlaechen(); zeichneEntwurf(); }
  }
  wurzel.querySelectorAll("[data-werkzeug]").forEach(function (b) {
    b.addEventListener("click", function () {
      var w = b.getAttribute("data-werkzeug");
      setzeModus(modus === w ? "wahl" : w);
      /* Am Handy liegt die Karte über der Leiste, also dorthin zurück */
      if (istZeichnen() && innerWidth <= 960) $("karte-huelle").scrollIntoView({ behavior: ruhigeBewegung ? "auto" : "smooth", block: "center" });
    });
  });
  $("oc-ganz").addEventListener("click", function () {
    var o = objekte[aktuell]; if (!o.grund || !o.grund.length) return;
    o.ganz = o.ganz ? false : "neu"; setzeModus("wahl"); baueFlaechen(); zeigeTipp();
  });
  $("oc-ja").addEventListener("click", function () { objekte[aktuell].bestaetigt = true; zeigeTipp(); zeichneKataster(); $("zu-schritt-3").focus({ preventScroll: true }); });
  $("oc-nein").addEventListener("click", function () { objekte[aktuell].sucht = true; zeigeTipp(); zeichneKataster(); $("objekt-karte").focus({ preventScroll: true }); });
  $("oc-abbrechen").addEventListener("click", function () { setzeModus("wahl"); });

  function stufe(wert, richtung, min, max) { return Math.max(min, Math.min(max, Math.round((wert + richtung * 0.25) * 4) / 4)); }
  $("oc-breite").addEventListener("input", function () {
    var o = objekte[aktuell]; o.breite = Number(this.value); zeigeQuerschnitt(o.breite); baueFlaechen();
  });
  /* Querschnitt im Maßstab 56 Einheiten je Meter, die Person ist 1,70 m groß */
  function zeigeQuerschnitt(b) {
    var w = b * 56, rand = 30 + w, q = $("oc-quer");
    $("oc-quer-frei").setAttribute("width", w);
    $("oc-quer-schnee").setAttribute("transform", "translate(" + rand + " 0)");
    $("oc-quer-mass").setAttribute("d", "M30 101v10M30 106H" + rand + "M" + rand + " 101v10");
    var n = b < 1.5 ? 1 : b < 2.5 ? 2 : 3;
    q.querySelectorAll("[data-person]").forEach(function (p, i) {
      p.setAttribute("opacity", i < n ? 1 : 0);
      p.setAttribute("transform", "translate(" + (30 + Math.min(w, 150) * (i + 1) / (n + 1) + (i - (n - 1) / 2) * 6) + " 0)");
    });
    $("oc-breite").value = b;
    $("oc-breite").setAttribute("aria-valuetext", formatM(b).replace(" m", " Meter"));
    $("oc-breite-wert").textContent = formatM(b);
    $("oc-breite-sinn").textContent = n === 1 ? "Platz für eine Person" : n === 2 ? "Platz für zwei Personen" : "Platz für drei Personen";
  }

  wurzel.querySelectorAll("[data-linienbreite]").forEach(function (b) {
    b.addEventListener("click", function () {
      var l = LINIEN[modus]; if (!l) return;
      l.breite = stufe(l.breite, Number(b.getAttribute("data-linienbreite")), 1, 12);
      $("oc-linienbreite-wert").textContent = formatM(l.breite); zeichneEntwurf();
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
  function ohne(geo, abziehen) {
    if (!geo.length) return geo;
    var k = kasten(geo), passend = abziehen.filter(function (g) { return g.length && beruehrt(kasten(g), k); });
    if (!passend.length) return geo;
    try { return polygonClipping.difference.apply(polygonClipping, [geo].concat(passend)); }
    catch (e) { return geo; }
  }
  /* Nettofläche: Umriss minus Gebäude, minus Ausgespartes, minus schon Erfasstes.
     So zählt nichts doppelt, egal in welcher Reihenfolge gezeichnet wurde. */
  function netto(x, vorher) {
    return ohne(x.roh, werte(gebaeude).map(function (g) { return g.geo; }).concat(objekte[aktuell].abzug, vorher))
      .filter(function (p) { return ringQm(p[0]) > 0.3; });
  }
  function rundeKoordinaten(a) {
    return Array.isArray(a) ? a.map(rundeKoordinaten) : Number(a.toFixed(7));
  }
  function formatQm(n) {
    return new Intl.NumberFormat("de-DE", { maximumFractionDigits: 0 }).format(Math.round(n));
  }
  function formatM(n) { return new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n) + " m"; }
  function formatL(n) { return new Intl.NumberFormat("de-DE", { minimumFractionDigits: 1, maximumFractionDigits: 1 }).format(n) + " m"; }
  function summeText(liste) {
    return formatQm(liste.reduce(function (s, x) { return s + x.qm; }, 0)) + " Quadratmeter";
  }

  /* ----------------------------------------------------------- Zeichnen */
  var zuLatLng = function (geo) { return geo.map(function (p) { return p.map(function (r) { return r.map(function (q) { return [q[1], q[0]]; }); }); }); };
  var ll = function (p) { var q = grad(p); return [q[1], q[0]]; };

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
    var o = objekte[aktuell], waehlbar = modus === "wahl", linie = satellitAn && !schnee ? "#FFFFFF" : "#16303F";
    werte(flurstuecke).forEach(function (f) {
      if (!beruehrt(f.kasten, sicht) || o.parzellen.indexOf(f.id) > -1) return;
      var l = L.polygon(zuLatLng(f.geo), { pane: "kataster", interactive: waehlbar, color: linie, weight: o.sucht && /\d/.test(f.lage) ? 2.5 : 1, opacity: o.sucht ? 1 : 0.45, fillColor: "#FFB01F", fillOpacity: o.sucht && /\d/.test(f.lage) ? 0.18 : 0.001 });
      if (waehlbar) {
        l.on("mouseover", function () { if (/\d/.test(f.lage)) l.setStyle({ fillOpacity: 0.45, weight: 3, opacity: 1 }); });
        l.on("mouseout", function () { l.setStyle({ fillOpacity: o.sucht && /\d/.test(f.lage) ? 0.18 : 0.001, weight: o.sucht ? 2.5 : 1, opacity: o.sucht ? 1 : 0.45 }); });
        l.on("click", function (e) { L.DomEvent.stop(e); karte.scrollWheelZoom.enable(); schalteFlurstueck(f, e.latlng); });
      }
      l.addTo(ebeneKataster);
    });
    if (o.grund && o.grund.length) {
      L.polygon(zuLatLng(o.grund), { pane: "kataster", interactive: waehlbar, color: linie, weight: 3, opacity: 1, fillColor: "#FFFFFF", fillOpacity: schnee ? 0.001 : 0.1 })
        .on("click", function (e) {
          L.DomEvent.stop(e);
          var q = [e.latlng.lng, e.latlng.lat], f = o.parzellen.map(function (id) { return flurstuecke[id]; }).filter(function (x) { return drin(q, x.geo); })[0];
          if (f) schalteFlurstueck(f, e.latlng);
        }).addTo(ebeneKataster);
    }
  }

  function schalteFlurstueck(f, stelle) {
    var o = objekte[aktuell], i = o.parzellen.indexOf(f.id);
    if (i < 0 && istStrasse([stelle.lng, stelle.lat])) { zeigeTipp("Das ist die Straße. Tippen Sie Ihr Haus an."); return; }
    if (i > -1 && !o.bestaetigt) { o.sucht = false; zeigeTipp(); return; }
    if (i > -1 && o.parzellen.length === 1) { zeigeTipp("Das ist Ihr Grundstück. Tippen Sie auf ein anderes, um es zusätzlich aufzunehmen."); return; }
    /* Solange das Grundstück nicht bestätigt ist, ersetzt ein Tipp die Auswahl. Danach kommt es dazu. */
    if (!o.bestaetigt && i < 0) {
      o.parzellen = [f.id]; o.geraten = false; o.sucht = false;
      berechnePflicht(); zeigeTipp();
      return;
    }
    if (i > -1) o.parzellen.splice(i, 1); else o.parzellen.push(f.id);
    if (!o.breite) o.breite = 1.5;
    berechnePflicht();
    zeigeTipp(i > -1 ? "Grundstück entfernt." : "Grundstück aufgenommen, der Gehweg davor ist mit drin. Zum Entfernen noch einmal antippen.");
  }

  function schalteSeite(x) { x.an = !x.an; baueFlaechen(); zeigeTipp(); }

  function zeichneFlaechen() {
    if (!ebeneFlaechen) return;
    ebeneFlaechen.clearLayers(); ebeneSchnee.clearLayers();
    var o = objekte[aktuell], l = o.flaechen, waehlbar = modus === "wahl";
    if (schnee && !l.length) { schnee = false; $("ansicht-schnee").setAttribute("aria-pressed", "false"); }
    $("ansicht-schnee").disabled = !l.length;
    if (schnee) {
      /* Schneedecke über dem Luftbild, die erfassten Flächen bleiben als Löcher frei */
      var w = 0.02, loecher = [];
      l.forEach(function (x) { x.geo.forEach(function (p) { loecher.push(p[0].map(function (q) { return [q[1], q[0]]; })); }); });
      L.polygon([[[o.lat - w, o.lng - w], [o.lat - w, o.lng + w], [o.lat + w, o.lng + w], [o.lat + w, o.lng - w]]].concat(loecher),
        { pane: "schnee", stroke: false, fillColor: "#F4FAFD", fillOpacity: 0.8, interactive: false, className: "oc-schnee" }).addTo(ebeneSchnee);
    }
    l.slice().sort(function (a, b) { return (a.pflicht ? 1 : 0) - (b.pflicht ? 1 : 0); }).forEach(function (x) {
      if (x.pflicht) L.polygon(zuLatLng(x.geo), { pane: "flaechen", color: "#0A1822", weight: 6, opacity: .75, fill: false, interactive: false }).addTo(ebeneFlaechen);
      var form = L.polygon(zuLatLng(x.geo), { pane: "flaechen", color: x.pflicht && !schnee ? "#FFFFFF" : x.farbe, weight: x.pflicht ? 2 : 3, opacity: 1, fillColor: x.farbe, fillOpacity: schnee ? 0 : x.pflicht ? 0.9 : 0.42, interactive: false, className: x.neu ? "oc-neu" : "" }).addTo(ebeneFlaechen);
      x.neu = false;
      if (!x.pflicht && !grob) form.bindTooltip("<b>" + formatQm(x.qm) + " m²</b>", { permanent: true, direction: "center", className: "oc-masse", opacity: 1, interactive: false });
    });
    (o.seiten || []).forEach(function (x) {
      var linie = x.punkte.map(ll);
      if (!x.an) L.polyline(linie, { pane: "flaechen", color: LINIEN.gehweg.farbe, weight: 4, opacity: 1, dashArray: "3 9", interactive: false }).addTo(ebeneFlaechen);
      /* breite, unsichtbare Trefffläche: der Streifen selbst ist nur wenige Pixel breit */
      var t = L.polyline(linie, { pane: "flaechen", color: "#FFFFFF", weight: grob ? 40 : 30, opacity: 0.001, interactive: waehlbar, lineCap: "butt" });
      var m = ll(x.mitte);
      /* Längenschild ins Grundstück rücken, damit es den Streifen nicht verdeckt */
      var r = x.an ? 24 + 22 * Math.abs(x.normal[0]) : 0;
      L.tooltip({ permanent: true, direction: "center", offset: [-x.normal[0] * r, x.normal[1] * r], className: "oc-masse" + (x.an ? " oc-masse--pflicht" : ""), opacity: 1 }).setLatLng(m)
        .setContent("<b>" + (x.an ? formatL(x.lm) : "+ " + formatL(x.lm)) + "</b>").addTo(ebeneFlaechen);
      if (waehlbar) t.on("click", function (e) { L.DomEvent.stop(e); schalteSeite(x); });
      t.addTo(ebeneFlaechen);
    });
    if (waehlbar) o.extras.forEach(griffe);
    ordneSchilder();
  }

  /* Längenschilder dürfen sich nicht überdecken: das längere Stück behält sein Schild,
     die übrigen Längen stehen weiter in der Liste und erscheinen beim Heranzoomen. */
  function ordneSchilder() {
    var belegt = [];
    Array.prototype.slice.call(wurzel.querySelectorAll("#objekt-karte .oc-masse")).map(function (e) {
      e.classList.remove("oc-masse--weg");
      return { e: e, r: e.getBoundingClientRect(), n: parseFloat(e.textContent.replace(/[^\d,]/g, "").replace(",", ".")) || 0 };
    }).sort(function (a, b) { return b.n - a.n; }).forEach(function (x) {
      var frei = belegt.every(function (q) { return x.r.right + 4 < q.left || x.r.left - 4 > q.right || x.r.bottom + 4 < q.top || x.r.top - 4 > q.bottom; });
      if (frei) belegt.push(x.r); else x.e.classList.add("oc-masse--weg");
    });
  }

  /* Selbst Gezeichnetes lässt sich an den Ecken nachziehen */
  function griffe(x) {
    x.punkte.forEach(function (q, n) {
      var m = L.marker([q[1], q[0]], { draggable: true, keyboard: false, icon: L.divIcon({ className: "oc-griff", iconSize: grob ? [30, 30] : [18, 18] }), bubblingMouseEvents: false });
      m.on("drag", function () { var p = m.getLatLng(); x.punkte[n] = [p.lng, p.lat]; });
      m.on("dragend", function () { formeExtra(x); baueFlaechen(); });
      m.addTo(ebeneFlaechen);
    });
  }
  function formeExtra(x) {
    if (x.breite) { var p = x.punkte.map(meter); x.lm = linieM(p); x.roh = streifen(p, x.breite / 2, x.breite / 2); return; }
    x.roh = flaecheAus(x.punkte);
  }
  function flaecheAus(punkte) {
    var geo = [[punkte.concat([punkte[0]])]];
    /* Überkreuzte Linien zu sauberen Flächen machen */
    try { return polygonClipping.union(geo); } catch (e) { return geo; }
  }

  function abstandPx(a, b) { return karte.latLngToContainerPoint(a).distanceTo(karte.latLngToContainerPoint(b)); }

  function aufKarteGeklickt(e) {
    if (!istZeichnen()) {
      if (karte.getZoom() < 17) karte.setView(e.latlng, 19);
      return;
    }
    if (!LINIEN[modus] && entwurf.length > 2 && abstandPx(entwurf[0], e.latlng) < (grob ? 24 : 14)) { schliesseAb(); return; }
    entwurf.push(e.latlng); maus = null;
    zeichneEntwurf();
  }

  function zeichneEntwurf() {
    if (!ebeneEntwurf) return;
    ebeneEntwurf.clearLayers();
    var strich = LINIEN[modus], farbe = strich ? strich.farbe : modus === "abzug" ? "#FF6B6F" : PARKPLATZ.farbe;
    var p = entwurf.concat(maus && !grob ? [maus] : []), feld = p.map(function (q) { return [q.lng, q.lat]; }), m = feld.map(meter);
    if (p.length > 1) {
      var wert = formatL(linieM(m)), stil = { pane: "entwurf", color: farbe, weight: 3, fillColor: farbe, fillOpacity: .45, interactive: false };
      if (strich) { L.polygon(zuLatLng(streifen(m, strich.breite / 2, strich.breite / 2)), stil).addTo(ebeneEntwurf); }
      else if (p.length < 3) L.polyline(p, stil).addTo(ebeneEntwurf);
      else { L.polygon(p, stil).addTo(ebeneEntwurf); wert = formatQm(ringQm(feld)) + " m²"; }
      if (maus && !grob) L.tooltip({ permanent: true, direction: "right", offset: [16, 0], className: "oc-masse", opacity: 1 }).setLatLng(maus).setContent("<b>" + wert + "</b>").addTo(ebeneEntwurf);
    }
    entwurf.forEach(function (q, i) {
      L.circleMarker(q, { pane: "entwurf", radius: i === 0 && entwurf.length > 2 && !strich ? 9 : 5, color: "#FFFFFF", weight: 3, fillColor: farbe, fillOpacity: 1, interactive: false }).addTo(ebeneEntwurf);
    });
    $("flaeche-fertig").disabled = entwurf.length < (strich ? 2 : 3);
    $("flaeche-fertig").textContent = strich ? strich.knopf : modus === "abzug" ? "Fläche aussparen" : "Fläche übernehmen";
    $("flaeche-zurueck").disabled = entwurf.length === 0;
    zeigeTipp();
  }

  function zeigeTipp(fest) {
    var t = fest, o = objekte[aktuell];
    if (!t) {
      if (modus === "wahl") {
        t = laedt && !(o && o.begonnen) ? "Wir suchen Ihr Grundstück und die Straße davor …"
          : !o || !o.parzellen.length ? "Tippen Sie Ihr Grundstück an."
          : !o.seiten.length ? "An diesem Grundstück liegt keine Straße. Zeichnen Sie den Gehweg selbst ein."
          : o.sucht ? "Tippen Sie auf der Karte Ihr Haus an."
          : o.geraten ? "Wir kennen die Hausnummer nicht genau. Ist das Ihr Grundstück?"
          : !o.bestaetigt ? "Ist das Ihr Grundstück?"
          : "Passt der Gehweg? Dann auf „Weiter“.";
      } else if (LINIEN[modus]) {
        t = o && o.ohneKataster && !entwurf.length && modus === "gehweg" ? "Hier sind keine Grundstücksgrenzen abrufbar. Klicken Sie den Gehweg entlang."
          : entwurf.length < 2 ? LINIEN[modus].tipp : "Weiter klicken oder übernehmen.";
      } else if (modus === "abzug") {
        t = entwurf.length < 3 ? "Umranden Sie, was nicht geräumt werden soll, zum Beispiel eine Wiese." : "Weiter klicken oder aussparen.";
      } else t = entwurf.length < 3 ? "Ecken der Fläche nacheinander anklicken." : "Auf den ersten Punkt klicken oder übernehmen.";
    }
    $("oc-frage").hidden = !!fest || modus !== "wahl" || !o || !o.parzellen.length || !!o.bestaetigt || !!o.sucht;
    var e = $("karte-tipp"), leiste = $("oc-fuss");
    if (e.textContent === t) return;
    e.textContent = t;
    /* Neuer Hinweis: Leiste blitzt kurz auf, damit der Blick hingeht */
    leiste.classList.remove("oc-fuss--neu"); void leiste.offsetWidth; leiste.classList.add("oc-fuss--neu");
  }

  function schliesseAb() {
    var strich = LINIEN[modus], o = objekte[aktuell];
    if (entwurf.length < (strich ? 2 : 3)) return;
    var punkte = entwurf.map(function (q) { return [q.lng, q.lat]; }), vorher = o.flaechen.reduce(function (s, x) { return s + x.qm; }, 0), meldung = "";
    if (modus === "abzug") {
      o.abzug.push(flaecheAus(punkte)); setzeModus("wahl"); baueFlaechen();
      var weg = vorher - o.flaechen.reduce(function (s, x) { return s + x.qm; }, 0);
      if (weg < 0.5) o.abzug.pop();
      meldung = weg >= 0.5 ? formatQm(weg) + " Quadratmeter ausgespart." : "Dort ist keine erfasste Fläche.";
    } else {
      var x = { id: "x" + Date.now(), art: strich ? strich.art : PARKPLATZ.art, farbe: strich ? strich.farbe : PARKPLATZ.farbe, punkte: punkte, abzug: o.abzug, neu: true };
      if (strich) x.breite = strich.breite;
      formeExtra(x); o.extras.push(x); setzeModus("wahl"); baueFlaechen();
      if (o.flaechen.indexOf(x) < 0) { o.extras.pop(); baueFlaechen(); meldung = "Diese Fläche ist schon erfasst oder ganz bebaut."; }
      else {
        var leiste = wurzel.querySelector(".oc-leiste"), zeile = $("flaechen-liste").lastElementChild;
        if (zeile && leiste.scrollHeight > leiste.clientHeight) leiste.scrollTop += Math.max(0, zeile.getBoundingClientRect().bottom - wurzel.querySelector(".oc-ergebnis").getBoundingClientRect().top + 12);
      }
      if (!meldung) meldung = x.art + " übernommen. Die Punkte lassen sich noch verschieben.";
    }
    zeigeTipp(meldung);
  }

  $("flaeche-zurueck").addEventListener("click", function () { entwurf.pop(); zeichneEntwurf(); });
  $("flaeche-fertig").addEventListener("click", schliesseAb);

  /* ------------------------------------------------- Leiste neben der Karte */
  function zeigePflicht() {
    var o = objekte[aktuell], liste = $("oc-seiten"), namen = {};
    $("oc-pflicht").hidden = !!o.ohneKataster;
    zeigeQuerschnitt(o.breite || 1.5);
    $("oc-regel").textContent = o.regel || "";
    $("oc-ganz").hidden = !!o.ohneKataster;
    $("oc-ganz").setAttribute("aria-pressed", String(!!o.ganz));
    $("oc-aussparen").hidden = !o.flaechen.length;
    (o.seiten || []).forEach(function (x) { namen[x.name] = (namen[x.name] || 0) + 1; });
    var zaehler = {}, fokus = document.activeElement && document.activeElement.getAttribute("data-seite-nr");
    liste.innerHTML = (o.seiten || []).map(function (x, i) {
      zaehler[x.name] = (zaehler[x.name] || 0) + 1;
      return '<li><button type="button" class="oc-seite" role="checkbox" aria-checked="' + x.an + '" data-seite-nr="' + i + '"><span class="oc-haken" aria-hidden="true"></span><span class="oc-seite-name">' +
        LVK.sicher(x.name) + (namen[x.name] > 1 ? ", Seite " + zaehler[x.name] : "") + (x.weg ? "<small>Weg</small>" : "") + '</span><span class="flaeche-qm">' + formatL(x.lm) + "</span></button></li>";
    }).join("") || '<li class="oc-leer">' + (o.begonnen ? "Keine Straßenseite gefunden" : "Wird ermittelt …") + "</li>";
    liste.querySelectorAll("[data-seite-nr]").forEach(function (b) {
      b.addEventListener("click", function () { schalteSeite(o.seiten[Number(b.getAttribute("data-seite-nr"))]); });
    });
    if (fokus) { var wieder = liste.querySelector('[data-seite-nr="' + fokus + '"]'); if (wieder) wieder.focus(); }
  }

  /* Summe zählt sichtbar auf den neuen Wert, für Vorlesegeräte steht sofort der Endwert da */
  var zaehlStand = 0, zaehlLauf = 0;
  function zaehle(ziel) {
    var von = zaehlStand, start = performance.now(), lauf = ++zaehlLauf, zahl = $("summe-text");
    zaehlStand = ziel; $("summe-laut").textContent = formatQm(ziel) + " Quadratmeter";
    if (ruhigeBewegung || von === ziel) { zahl.textContent = formatQm(ziel); return; }
    (function bild(t) {
      if (lauf !== zaehlLauf) return;
      var a = Math.min(1, Math.max(0, (t - start) / 500));
      zahl.textContent = formatQm(von + (ziel - von) * (1 - Math.pow(1 - a, 3)));
      if (a < 1) requestAnimationFrame(bild);
    })(start);
  }

  function listeFlaechen() {
    var o = objekte[aktuell], liste = $("flaechen-liste"), f = o.flaechen, extra = f.filter(function (x) { return !x.pflicht; });
    liste.innerHTML = extra.map(function (x, i) {
      var klein = x.breite ? formatL(x.lm) + " lang, " + formatM(x.breite) + " breit" : x.flurstueck ? "ohne Gebäude" : "";
      return '<li class="flaeche-zeile"><span class="flaeche-farbe" data-farbe="' + LVK.sicher(x.farbe) + '"></span>' +
        '<span class="flaeche-art">' + LVK.sicher(x.art) + (klein ? "<small>" + klein + "</small>" : "") + "</span>" +
        '<span class="flaeche-qm">' + formatQm(x.qm) + " m²</span>" +
        '<button class="flaeche-weg" type="button" data-weg="' + i + '" aria-label="' + LVK.sicher(x.art) + ", " + formatQm(x.qm) + ' Quadratmeter, entfernen">&times;</button></li>';
    }).join("");
    /* Farbe erst hier in die CSSOM: unter strenger CSP wäre ein style-Attribut nicht erlaubt */
    liste.querySelectorAll(".flaeche-farbe[data-farbe]").forEach(function (el) {
      el.style.setProperty("--flaechenfarbe", el.getAttribute("data-farbe"));
    });
    liste.querySelectorAll("[data-weg]").forEach(function (b) {
      b.addEventListener("click", function () {
        var x = extra[Number(b.getAttribute("data-weg"))];
        if (x.id === "ganz") o.ganz = false; else o.extras = o.extras.filter(function (y) { return y !== x; });
        baueFlaechen(); zeigeTipp();
      });
    });
    var qm = Math.round(f.reduce(function (s, x) { return s + x.qm; }, 0)), weg = f.filter(function (x) { return x.art === "Gehweg"; }).reduce(function (s, x) { return s + x.lm; }, 0);
    zaehle(qm);
    $("summe-teile").textContent = !f.length ? "Noch nichts ausgewählt" :
      [weg ? formatL(weg) + " Gehweg" : ""].concat(extra.map(function (x) { return x.art; }).filter(function (a, i, l) { return a !== "Gehweg" && l.indexOf(a) === i; })).filter(Boolean).join(" + ");
    /* Was schon dabei ist, steht direkt auf der Kachel */
    wurzel.querySelectorAll("[data-art]").forEach(function (k) {
      if (!k.classList.contains("oc-modus")) return;
      var m = extra.filter(function (x) { return x.art === k.getAttribute("data-art"); }).reduce(function (s, x) { return s + x.qm; }, 0);
      k.toggleAttribute("data-drin", m > 0); k.querySelector("small").textContent = m > 0 ? formatQm(m) + " m²" : k.getAttribute("data-hinweis");
    });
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
      o.flaechen.forEach(function (f) { gesamt += f.qm; if (f.art === "Gehweg") gesamtLm += f.lm || 0; });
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
          gehwegLaufmeter: Math.round(o.flaechen.reduce(function (a, f) { return a + (f.art === "Gehweg" ? f.lm || 0 : 0); }, 0)),
          flaechen: o.flaechen.map(function (f) {
            return {
              art: f.art,
              strasse: f.strasse || undefined,
              qm: Math.round(f.qm),
              laufmeter: f.lm ? Math.round(f.lm * 10) / 10 : undefined,
              breiteMeter: f.breite || undefined,
              flurstueck: f.flurstueck || undefined,
              /* GeoJSON-Koordinaten [Länge, Breite] als MultiPolygon */
              koordinaten: rundeKoordinaten(f.geo)
            };
          })
        };
      })
    });
  });

})();
