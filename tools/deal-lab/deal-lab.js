/* El Fortín — internal deal lab.
   Investor lens: the system equation in percentages of capital / base / gross.
   Fixed amounts that do not scale with investment are highlighted, not the euro outputs. */
(function () {
  "use strict";

  var TYPES = {
    small: { label: "חדר שינה אחד", count: 4, base: 216148, allIn: 256000, furniture: 15960, valor: 190557, totalM2: 68 },
    large: { label: "שני חדרי שינה", count: 6, base: 262167, allIn: 320000, furniture: 19358, valor: 226019, totalM2: 83 }
  };
  var PROJECT_COST_BASE = 1580374;
  var FURNITURE_COST = 180000;
  var REMAINING_TO_PAY = 1468484;

  /* Preset building gross as % of current all-in capital (workbook euros ÷ €2,944,000). */
  var PRESETS = {
    evidenced:    { yield: 4.2, label: "ראיות 4.2%" },
    longWorkbook: { yield: 4.6, label: "ארוך־טווח 4.6%" },
    mixed:        { yield: 7.9, label: "תמהיל 7.9%" },
    tour80:       { yield: 12.1, label: "תיירות 12.1%" }
  };
  var SCENARIOS = [
    { name: "ראיות שמרניות", yield: 4.2, note: "ארוך־טווח לפי לוחות בשטח. בלי תיירות." },
    { name: "ארוך־טווח workbook", yield: 4.6, note: "כל הבניין מושכר ארוך־טווח מרוהט." },
    { name: "תמהיל workbook", yield: 7.9, note: "תיירות + קצר + ארוך, כפי שדגם היזם." },
    { name: "תיירות 80%", yield: 12.1, note: "תפוסה 80% לכל הבניין. AirDNA בעיר: ~43%." }
  ];

  var DEFAULTS = {
    priceAdj: 0, unitsSold: 10, constructionAdj: 0, financingCost: 237056,
    preDeedPct: 75, finRate: 7, prepayYears: 1, buyerComp: 0,
    grossYieldPct: 7.9, opexPct: 6, fixedCosts: 30000, feePct: 12,
    floorPct: 4, excessToOwners: 100, contractYears: 15,
    buyerTax: 15, appreciation: 0, sellingCost: 3,
    oldPriceM2: 2800, oldSize: 70, oldRenoM2: 550, oldGrossYield: 5.1,
    newPriceM2: 3300, newSize: 75, newGrossYield: 5.3,
    altFeePct: 20, altCostPct: 22, altFixed: 3600,
    unit: "small"
  };
  var state = Object.assign({}, DEFAULTS);

  function pct(n, d) {
    if (!isFinite(n)) return "—";
    return n.toFixed(d == null ? 1 : d) + "%";
  }
  function ratio(n, d) { return d ? n / d : 0; }
  function of(n, denom, digits) { return pct(ratio(n, denom) * 100, digits); }

  function adjBase(type) { return type.base * (1 + state.priceAdj / 100); }
  function allInFactor(type) { return type.allIn / (type.base + type.furniture); }
  function buyerAllIn(type) { return (adjBase(type) + type.furniture) * allInFactor(type); }
  function baseTotal() {
    return TYPES.small.count * adjBase(TYPES.small) + TYPES.large.count * adjBase(TYPES.large);
  }
  function allInTotal() {
    return TYPES.small.count * buyerAllIn(TYPES.small) + TYPES.large.count * buyerAllIn(TYPES.large);
  }
  function furnitureTotal() {
    return TYPES.small.count * TYPES.small.furniture + TYPES.large.count * TYPES.large.furniture;
  }

  function operations(gross) {
    var capital = allInTotal();
    var varCosts = gross * state.opexPct / 100;
    var fee = gross * state.feePct / 100;
    var available = gross - varCosts - state.fixedCosts - fee;
    var floor = baseTotal() * state.floorPct / 100;
    var excess = available - floor;
    var owners, operatorBeforeTopup, topUp;
    if (excess >= 0) {
      var toOwners = excess * state.excessToOwners / 100;
      owners = floor + toOwners;
      operatorBeforeTopup = fee + (excess - toOwners);
      topUp = 0;
    } else {
      owners = floor;
      operatorBeforeTopup = fee;
      topUp = -excess;
    }
    return {
      gross: gross, capital: capital, varCosts: varCosts, fee: fee, available: available,
      floor: floor, owners: owners, topUp: topUp,
      operatorBeforeTopup: operatorBeforeTopup,
      operatorFinal: operatorBeforeTopup - topUp
    };
  }

  function irr(cashflows) {
    function npv(r) {
      var s = 0;
      for (var t = 0; t < cashflows.length; t++) s += cashflows[t] / Math.pow(1 + r, t);
      return s;
    }
    var lo = -0.9, hi = 5;
    if (npv(lo) * npv(hi) > 0) return null;
    for (var i = 0; i < 100; i++) {
      var mid = (lo + hi) / 2;
      if (npv(lo) * npv(mid) <= 0) hi = mid; else lo = mid;
    }
    return (lo + hi) / 2;
  }

  function model() {
    var soldShare = state.unitsSold / 10;
    var flatReceipts = (baseTotal() + furnitureTotal()) * soldShare;
    var projectCost = PROJECT_COST_BASE * (1 + state.constructionAdj / 100);
    var buyerAllInSum = allInTotal() * soldShare;
    var preDeedCash = buyerAllInSum * state.preDeedPct / 100;
    var buyerCompCost = preDeedCash * state.buyerComp / 100 * state.prepayYears;
    var costs = projectCost + FURNITURE_COST + state.financingCost + buyerCompCost;
    var receipts = flatReceipts;
    var profit = receipts - costs;
    var capital = allInTotal();
    var gross = capital * state.grossYieldPct / 100;
    var ops = operations(gross);
    return {
      soldShare: soldShare, flatReceipts: flatReceipts, capital: capital,
      projectCost: projectCost, buyerAllInSum: buyerAllInSum, preDeedCash: preDeedCash,
      buyerCompCost: buyerCompCost, costs: costs, receipts: receipts, profit: profit,
      margin: receipts ? profit / receipts * 100 : 0,
      financingBenefit: preDeedCash * state.finRate / 100 * state.prepayYears,
      fundingGap: preDeedCash - REMAINING_TO_PAY,
      gross: gross, ops: ops
    };
  }

  function buyerModel(m) {
    var type = TYPES[state.unit];
    var allIn = buyerAllIn(type);
    var rent = m.ops.owners * (adjBase(type) / baseTotal());
    var afterTaxAnnual = rent * (1 - state.buyerTax / 100);
    var years = state.contractYears;
    var cumRent = afterTaxAnnual * years;
    var exitValue = allIn * Math.pow(1 + state.appreciation / 100, years);
    var exitNet = exitValue * (1 - state.sellingCost / 100);
    var flows = [-allIn];
    for (var y = 1; y <= years; y++) flows.push(afterTaxAnnual + (y === years ? exitNet : 0));
    return {
      type: type, allIn: allIn, rent: rent,
      afterTaxAnnual: afterTaxAnnual, cumRent: cumRent,
      exitValue: exitValue, exitNet: exitNet,
      totalBack: cumRent + exitNet,
      irr: irr(flows)
    };
  }

  function set(name, value) {
    document.querySelectorAll('[data-out="' + name + '"]').forEach(function (el) {
      if (el.innerHTML !== undefined && String(value).indexOf("<") !== -1) {
        if (el.innerHTML !== String(value)) el.innerHTML = value;
      } else if (el.textContent !== String(value)) {
        el.textContent = value;
      }
    });
  }
  function setHtml(name, html) {
    document.querySelectorAll('[data-out="' + name + '"]').forEach(function (el) {
      if (el.innerHTML !== html) el.innerHTML = html;
    });
  }
  function bars(el, rows) {
    var max = Math.max.apply(null, rows.map(function (r) { return Math.abs(r.value); }).concat([1]));
    el.innerHTML = rows.map(function (r) {
      var w = Math.min(100, Math.abs(r.value) / max * 100);
      return '<div class="bar-row"><span>' + r.label + '</span>' +
        '<span class="bar ' + (r.cls || "") + '"><i style="inline-size:' + w.toFixed(1) + '%"></i></span>' +
        '<b dir="ltr">' + r.display + '</b></div>';
    }).join("");
  }

  function renderEquation(ops) {
    var G = of(ops.gross, ops.capital);
    var opex = pct(state.opexPct);
    var fee = pct(state.feePct);
    var F = of(state.fixedCosts, ops.capital);
    var avail = of(ops.available, ops.capital);
    var floorC = of(ops.floor, ops.capital);
    var owners = of(ops.owners, ops.capital);
    var op = of(ops.operatorFinal, ops.capital);
    setHtml("opsEquation",
      '<div class="eq__line">' +
        '<span class="eq__term"><b>G</b> = ' + G + ' מההון</span>' +
        '<span class="eq__op">→</span>' +
        '<span class="eq__term">− opex ' + opex + '</span>' +
        '<span class="eq__op">−</span>' +
        '<span class="eq__term">− fee ' + fee + '</span>' +
        '<span class="eq__op">−</span>' +
        '<span class="eq__term eq__term--fixed"><b>F</b> = ' + F + ' מההון</span>' +
        '<span class="eq__op">=</span>' +
        '<span class="eq__term"><b>זמין</b> ' + avail + '</span>' +
      '</div>' +
      '<div class="eq__line">' +
        '<span class="eq__term eq__term--buyer"><b>רצפה</b> ' + pct(state.floorPct) + ' מהבסיס = ' + floorC + ' מההון</span>' +
        '<span class="eq__op">→</span>' +
        '<span class="eq__term eq__term--buyer"><b>בעלים</b> ' + owners + '</span>' +
        '<span class="eq__op">·</span>' +
        '<span class="eq__term eq__term--dev"><b>מפעיל</b> ' + op + '</span>' +
        (ops.topUp > 0
          ? '<span class="eq__op">·</span><span class="eq__term eq__term--fixed"><b>השלמה</b> ' + of(ops.topUp, ops.floor) + ' מהרצפה</span>'
          : '') +
      '</div>' +
      '<small>G נגזר מההון. opex ו־fee נגזרים מ־G. F והרצפה (כאירו) לא נגזרים מההון — לכן מסומנים כקבועים במערכת.</small>'
    );
  }

  function renderOutputs(m) {
    var ops = m.ops;
    var capital = m.capital;
    var receipts = m.receipts;

    set("devCostRatio", of(m.projectCost, receipts));
    set("devMargin", pct(m.margin));
    set("devMargin2", pct(m.margin));
    set("devProfitNote", m.profit >= 0 ? "רווח לפני מס ושיווק" : "המכירה לא מכסה את הפרויקט");
    set("devFinancingPct", of(state.financingCost, m.projectCost));
    set("preDeedPctOut2", pct(state.preDeedPct));
    set("devProjectCostPct", of(m.projectCost, receipts));
    set("devFurniturePct", of(FURNITURE_COST, receipts));
    set("devFinancingCostPct", of(state.financingCost, receipts));
    set("devBuyerCompCostPct", of(m.buyerCompCost, receipts));
    set("devBreakEvenNote",
      "כדי לאזן: תקבולים ≥ עלויות. כל 1% במחיר הבסיס = " + of(baseTotal() / 100, receipts || 1) +
      " מהתקבולים הנוכחיים. ריהוט ומימון קבועים — לא זזים עם מחיר המכירה.");
    set("preDeedRatio", of(m.preDeedCash, m.buyerAllInSum || 1));
    set("financingBenefitPct", of(m.financingBenefit, m.buyerAllInSum || 1));
    set("remainingPct", of(REMAINING_TO_PAY, capital));
    set("fundingCover", m.preDeedCash > 0 ? of(m.preDeedCash, REMAINING_TO_PAY) + " כיסוי" : "—");

    set("grossYield", pct(state.grossYieldPct));
    set("grossMonthlyNote", "ממוצע לדירה ≈ " + of(ops.gross / 10, capital / 10) + " מההון שלה (שנתי)");
    set("availableYield", of(ops.available, capital));
    set("ownersYield", of(ops.owners, capital));
    set("ownersYieldNote", "על הבסיס: " + of(ops.owners, baseTotal()));
    set("operatorYield", of(ops.operatorFinal, capital));
    set("operatorNote", ops.topUp > 0
      ? "אחרי השלמת " + of(ops.topUp, capital) + " מההון"
      : "הרצפה מכוסה מהתפעול");
    set("floorOnBase", pct(state.floorPct));
    set("floorOnCapital", of(ops.floor, capital));
    set("topUpOfFloor", ops.floor ? of(ops.topUp, ops.floor) : "0%");
    set("fixedOnCapital", of(state.fixedCosts, capital));

    bars(document.querySelector('[data-bars="ops"]'), [
      { label: "ברוטו / הון (G)", value: ops.gross, display: of(ops.gross, capital) },
      { label: "opex משתנה / הון", value: ops.varCosts, display: of(ops.varCosts, capital), cls: "bar--warn" },
      { label: "F קבוע / הון", value: state.fixedCosts, display: of(state.fixedCosts, capital), cls: "bar--warn" },
      { label: "fee / הון", value: ops.fee, display: of(ops.fee, capital), cls: "bar--dev" },
      { label: "בעלים / הון", value: ops.owners, display: of(ops.owners, capital), cls: "bar--buyer" },
      { label: "השלמה / הון", value: ops.topUp, display: of(ops.topUp, capital), cls: "bar--warn" }
    ]);

    var denom = 1 - state.opexPct / 100 - state.feePct / 100;
    var beGross = denom > 0 ? (ops.floor + state.fixedCosts) / denom : Infinity;
    var beYield = isFinite(beGross) ? beGross / capital * 100 : NaN;
    set("breakevenGrossYield", isFinite(beYield) ? pct(beYield) : "לא מתכנס");
    set("breakevenGapPct", isFinite(beYield) ? pct(state.grossYieldPct - beYield) : "—");
    set("floorCover", ops.floor ? of(ops.available, ops.floor) + " מהרצפה" : "—");
    set("opsVerdict", ops.topUp > 0
      ? "חסרים " + of(ops.topUp, capital) + " מההון בשנה רק לרצפה (" + of(ops.topUp, ops.floor) +
        " מהרצפה). לאורך " + state.contractYears + " שנים זו חשיפה מצטברת של " +
        of(ops.topUp * state.contractYears, capital) + " מההון — לפני הפתעות בעלויות."
      : "התפעול מכסה את הרצפה. למפעיל נשארים " + of(ops.operatorBeforeTopup, capital) +
        " מההון. השאלה היחידה: האם G וה־opex יחזיקו.");

    renderEquation(ops);
    renderScenarios();
    renderBuyer(m);
    renderLevers(m);
    renderSentences(m);
  }

  function weightedM2(type) { return type.totalM2; }

  function alternative(kind) {
    var purchase, closing, extra, total, effectiveM2, grossYield;
    if (kind === "old") {
      purchase = state.oldPriceM2 * state.oldSize;
      closing = purchase * 0.11;
      extra = state.oldSize * state.oldRenoM2 + 15000;
      total = purchase + closing + extra;
      effectiveM2 = state.oldSize * 1.15;
      grossYield = state.oldGrossYield;
    } else {
      purchase = state.newPriceM2 * state.newSize;
      closing = purchase * 0.13;
      extra = 17000;
      total = purchase + closing + extra;
      effectiveM2 = state.newSize;
      grossYield = state.newGrossYield;
    }
    var gross = total * grossYield / 100;
    var net = gross * (1 - state.altCostPct / 100 - state.altFeePct / 100) - state.altFixed;
    return {
      purchase: purchase, closing: closing, extra: extra, total: total,
      effectiveM2: effectiveM2, grossYield: grossYield,
      gross: gross, net: net,
      fixedOnCapital: state.altFixed / total * 100
    };
  }

  function renderCompare(m, b) {
    var type = b.type;
    var fortinM2 = weightedM2(type);
    var oldA = alternative("old");
    var newA = alternative("new");
    var years = state.contractYears;
    var fortinYield = b.rent / b.allIn;
    var city = 3469, riba = 1901;
    var fortinM2Price = b.allIn / fortinM2;
    function totalBackPct(net, total) {
      var afterTax = net * (1 - state.buyerTax / 100) * years;
      var exitNet = total * Math.pow(1 + state.appreciation / 100, years) * (1 - state.sellingCost / 100);
      return (afterTax + exitNet) / total * 100;
    }
    function neededGrossYield(targetNet, total) {
      var denom = 1 - state.altCostPct / 100 - state.altFeePct / 100;
      if (denom <= 0) return NaN;
      return ((targetNet + state.altFixed) / denom) / total * 100;
    }
    function row(label, f, o, n) {
      return "<tr><td><b>" + label + "</b></td><td>" + f + "</td><td>" + o + "</td><td>" + n + "</td></tr>";
    }
    var rows = [
      row("מבנה המערכת", "רצפה על בסיס + מאגר בניין", "דירה עצמאית, בלי רצפה", "דירה עצמאית, בלי רצפה"),
      row("ברוטו / הון (G)", pct(state.grossYieldPct), pct(oldA.grossYield), pct(newA.grossYield)),
      row("לבעלים / הון", pct(fortinYield * 100), of(oldA.net, oldA.total), of(newA.net, newA.total)),
      row("F קבוע / הון", of(state.fixedCosts, m.capital) + " (בניין)", pct(oldA.fixedOnCapital) + " (דירה)", pct(newA.fixedOnCapital) + " (דירה)"),
      row("דמי מפעיל", pct(state.feePct) + " מ־G", pct(state.altFeePct) + " מ־G", pct(state.altFeePct) + " מ־G"),
      row("רצפה חוזית", pct(state.floorPct) + " מהבסיס = " + of(m.ops.floor, m.capital) + " מההון", "אין", "אין"),
      row("ברוטו נדרש בחלופה כדי להשתוות לתשואת אל פורטין", pct(state.grossYieldPct),
          isFinite(neededGrossYield(b.rent, oldA.total)) ? pct(neededGrossYield(b.rent, oldA.total)) : "—",
          isFinite(neededGrossYield(b.rent, newA.total)) ? pct(neededGrossYield(b.rent, newA.total)) : "—"),
      row("פרמיית מחיר למ\"ר מול ממוצע העיר", pct((fortinM2Price / city - 1) * 100),
          pct((oldA.total / oldA.effectiveM2 / city - 1) * 100),
          pct((newA.total / newA.effectiveM2 / city - 1) * 100)),
      row("פרמיית מחיר למ\"ר מול ריבה־רוחה", pct((fortinM2Price / riba - 1) * 100),
          pct((oldA.total / oldA.effectiveM2 / riba - 1) * 100),
          pct((newA.total / newA.effectiveM2 / riba - 1) * 100)),
      row("סך חזרה / הון (שכירות אחרי מס + יציאה)", pct(totalBackPct(b.rent, b.allIn)),
          pct(totalBackPct(oldA.net, oldA.total)), pct(totalBackPct(newA.net, newA.total))),
      row("רישיון תיירותי", "מבנה אחד — ICU/VUT לא בתיק", "תלוי עירייה; לעיתים חסום", "תלוי עירייה; בעלים מעורבים מקשים"),
      row("שימוש עצמי ויציאה", "יציאה/החלפת מפעיל בחוזה", "מלא", "מלא")
    ];
    document.querySelector("[data-compare]").innerHTML = rows.join("");

    bars(document.querySelector('[data-bars="effectiveArea"]'), [
      { label: "אל פורטין מול ממוצע העיר", value: fortinM2Price / city * 100 - 100,
        display: pct(fortinM2Price / city * 100 - 100), cls: "bar--buyer" },
      { label: "אל פורטין מול ריבה־רוחה", value: fortinM2Price / riba * 100 - 100,
        display: pct(fortinM2Price / riba * 100 - 100), cls: "bar--warn" },
      { label: "ישנה מול ממוצע העיר", value: oldA.total / oldA.effectiveM2 / city * 100 - 100,
        display: pct(oldA.total / oldA.effectiveM2 / city * 100 - 100) },
      { label: "חדשה מול ממוצע העיר", value: newA.total / newA.effectiveM2 / city * 100 - 100,
        display: pct(newA.total / newA.effectiveM2 / city * 100 - 100), cls: "bar--dev" }
    ]);

    var bestAlt = Math.max(oldA.net / oldA.total, newA.net / newA.total);
    set("compareFortinWins", "רצפה של " + pct(state.floorPct) + " מהבסיס (" + of(m.ops.floor, m.capital) +
      " מההון) שהמפעיל חייב להשלים, מפעיל יחיד, וחלק בבריכה. תשואה נוכחית: " + pct(fortinYield * 100) +
      ". פרמיה למ\"ר מול העיר: " + pct((fortinM2Price / city - 1) * 100) + ".");
    set("compareAltWins", "בדירה עצמאית אין התחייבות ל־15 שנה למפעיל־מוכר. החלופה הטובה במנופים: " +
      pct(bestAlt * 100) + (bestAlt > fortinYield
        ? " — מעל אל פורטין, בלי רצפה ובלי בריכה."
        : " — מתחת לאל פורטין במספרים האלה, וגם בלי רצפה.") +
      " בדקו מה קורה כשמעלים את F הקבוע בחלופה או מורידים את ה־G שלה.");
  }

  function renderScenarios() {
    var capital = allInTotal();
    var tbody = document.querySelector("[data-scenarios]");
    tbody.innerHTML = SCENARIOS.map(function (s) {
      var gross = capital * s.yield / 100;
      var o = operations(gross);
      var meaning = o.topUp > 0
        ? "השלמה " + of(o.topUp, o.floor) + " מהרצפה"
        : "רצפה מכוסה, בלי השלמה";
      return "<tr><td><b>" + s.name + "</b></td>" +
        '<td class="num">' + pct(s.yield) + "</td>" +
        '<td class="num">' + of(o.available, capital) + "</td>" +
        '<td class="num">' + of(o.owners, capital) + "</td>" +
        '<td class="num" style="color:var(--' + (o.topUp > 0 ? "warn" : "buyer") + ')">' +
          of(o.operatorFinal, capital) + "</td>" +
        '<td class="num">' + (o.floor ? of(o.topUp, o.floor) : "0%") + "</td>" +
        "<td>" + meaning + ". " + s.note + "</td></tr>";
    }).join("");
  }

  function renderBuyer(m) {
    var b = buyerModel(m);
    set("buyerShare", of(b.allIn, m.capital));
    set("buyerPaysNote", b.type.label + " · בסיס/הון הדירה " + of(adjBase(b.type), b.allIn));
    set("buyerYield", of(b.rent, b.allIn));
    set("buyerYieldBaseNote", "על מחיר הבסיס: " + of(b.rent, adjBase(b.type)));
    set("buyerAfterTaxYield", of(b.afterTaxAnnual, b.allIn));
    set("buyerPaybackNote", b.afterTaxAnnual > 0
      ? "החזר מהשכירות: כ־" + (b.allIn / b.afterTaxAnnual).toFixed(1) + " שנים (" +
        of(b.afterTaxAnnual, b.allIn) + " בשנה)"
      : "אין החזר חיובי במצב הזה");
    set("buyerIrr", b.irr == null ? "לא מוגדר" : pct(b.irr * 100));
    set("buyerCumRentPct", of(b.cumRent, b.allIn));
    set("buyerExitValuePct", of(b.exitValue, b.allIn));
    set("buyerExitNetPct", of(b.exitNet, b.allIn));
    set("buyerTotalReturnPct", of(b.totalBack, b.allIn));
    renderCompare(m, b);
  }

  function marketBars() {
    var town = 1901;
    var city = 3469;
    var sBase = TYPES.small.base / TYPES.small.totalM2;
    var lBase = TYPES.large.base / TYPES.large.totalM2;
    var sValor = TYPES.small.valor / TYPES.small.totalM2;
    var lValor = TYPES.large.valor / TYPES.large.totalM2;
    bars(document.querySelector('[data-bars="marketPrice"]'), [
      { label: "בסיס חדר־שינה־אחד מול ריבה־רוחה", value: sBase / town * 100 - 100,
        display: pct(sBase / town * 100 - 100), cls: "bar--warn" },
      { label: "בסיס שני חדרים מול ריבה־רוחה", value: lBase / town * 100 - 100,
        display: pct(lBase / town * 100 - 100), cls: "bar--warn" },
      { label: "בסיס חדר־שינה־אחד מול ממוצע העיר", value: sBase / city * 100 - 100,
        display: pct(sBase / city * 100 - 100), cls: "bar--buyer" },
      { label: "Valor מול בסיס — חדר־שינה־אחד", value: (TYPES.small.base / TYPES.small.valor - 1) * 100,
        display: pct((TYPES.small.base / TYPES.small.valor - 1) * 100) },
      { label: "Valor מול בסיס — שני חדרים", value: (TYPES.large.base / TYPES.large.valor - 1) * 100,
        display: pct((TYPES.large.base / TYPES.large.valor - 1) * 100) }
    ]);
  }

  function renderLevers(m) {
    var ops = m.ops;
    var capital = m.capital;
    var ownersYield = ops.owners / capital * 100;
    var rows = [
      {
        label: "הורדת מחיר של 1%",
        effect: "תקבולי יזם −1% · תשואת קונה ↑ (אותה רצפה על הון קטן יותר)",
        text: "היזם מאבד נקודת תקבולים; הקונה מקבל אותה רצפה על הון נמוך יותר — התשואה האחוזית משתפרת."
      },
      {
        label: "העלאת רצפה ב־0.25 נק׳",
        effect: "התחייבות +0.25% מהבסיס ≈ +" + of(baseTotal() * 0.0025, capital) + " מההון בשנה",
        text: "קבוע שנתי. זול כש־G גבוה, יקר מאוד כש־G חלש — כי הוא לא נגזר מהברוטו."
      },
      {
        label: "הורדת fee ב־1 נק׳",
        effect: "זמין +" + of(ops.gross / 100, capital) + " מההון (אם יש עודף)",
        text: "עובר יחסית מ־G למאגר. בקנה מידה של המערכת, לא בסכום."
      },
      {
        label: "פיצוי 1% שנתי על כסף לפני השטר",
        effect: "עלות יזם ≈ " + of(m.preDeedCash / 100 * state.prepayYears, m.receipts || 1) + " מהתקבולים",
        text: "הופך את לוח התשלומים מטענת אמון לתנאי מסחרי באחוזים."
      },
      {
        label: "שינוי F הקבוע",
        effect: "כל €1,000 קבוע ≈ " + of(1000, capital) + " מההון",
        text: "זה הסעיף ששובר סקייל: כשההון יורד, F/Capital עולה. לכן הוא מודגש."
      }
    ];
    document.querySelector("[data-levers]").innerHTML = rows.map(function (r) {
      return '<div class="bar-row"><span><b>' + r.label + "</b><br><small>" + r.text + "</small></span>" +
        '<span class="tag tag--assumption">' + r.effect + "</span>" +
        '<b dir="ltr" class="pct">' + pct(ownersYield) + "</b></div>";
    }).join("");
  }

  function renderSentences(m) {
    var b = buyerModel(m);
    var ops = m.ops;
    set("buyerSentence", "הקונה מחזיק " + of(b.allIn, m.capital) + " מהון הבניין, מקבל " +
      of(b.rent, b.allIn) + " על ההון לפני מס, ו־" + of(b.afterTaxAnnual, b.allIn) +
      " אחרי מס במודל. הדירה רשומה על שמו; יציאה/החלפת מפעיל בחוזה.");
    set("devSentence", "היזם ב־" + pct(m.margin) + " שולי רווח על התקבולים, עם מימון קבוע של " +
      of(state.financingCost, m.projectCost) + " מעלות הפרויקט, וחוב מערכת: רצפה של " +
      pct(state.floorPct) + " מהבסיס (" + of(ops.floor, m.capital) + " מההון) למשך " +
      state.contractYears + " שנים.");
  }

  function readControls() {
    document.querySelectorAll("[data-key]").forEach(function (el) {
      var key = el.getAttribute("data-key");
      if (el.type === "checkbox") state[key] = el.checked;
      else if (el.type === "range" || el.type === "number") state[key] = Number(el.value);
      else state[key] = el.value;
    });
    syncOutputs();
  }
  function syncOutputs() {
    var map = {
      priceAdj: function (v) { return v + "%"; },
      unitsSold: function (v) { return v; },
      constructionAdj: function (v) { return v + "%"; },
      preDeedPct: function (v) { return v + "%"; },
      finRate: function (v) { return v + "%"; },
      prepayYears: function (v) { return String(Number(v)); },
      buyerComp: function (v) { return v + "%"; },
      grossYieldPct: function (v) { return Number(v).toFixed(1) + "%"; },
      opexPct: function (v) { return v + "%"; },
      feePct: function (v) { return v + "%"; },
      floorPct: function (v) { return Number(v).toFixed(2).replace(/0$/, "") + "%"; },
      excessToOwners: function (v) { return v + "%"; },
      contractYears: function (v) { return v; },
      buyerTax: function (v) { return v + "%"; },
      appreciation: function (v) { return v + "%"; },
      sellingCost: function (v) { return v + "%"; },
      oldPriceM2: function (v) { return "€" + Math.round(v); },
      oldSize: function (v) { return v; },
      oldRenoM2: function (v) { return "€" + Math.round(v); },
      oldGrossYield: function (v) { return Number(v).toFixed(1) + "%"; },
      newPriceM2: function (v) { return "€" + Math.round(v); },
      newSize: function (v) { return v; },
      newGrossYield: function (v) { return Number(v).toFixed(1) + "%"; },
      altFeePct: function (v) { return v + "%"; },
      altCostPct: function (v) { return v + "%"; }
    };
    Object.keys(map).forEach(function (key) {
      var out = document.getElementById(key + "Out");
      if (out) out.textContent = map[key](state[key]);
    });
  }
  function markPreset(name) {
    document.querySelectorAll("[data-preset]").forEach(function (b) {
      b.classList.toggle("is-active", b.getAttribute("data-preset") === name);
    });
  }
  function render() {
    syncOutputs();
    renderOutputs(model());
  }

  document.addEventListener("input", function (e) {
    if (!e.target.hasAttribute("data-key")) return;
    readControls();
    if (e.target.id === "grossYieldPct") markPreset("");
    render();
  });
  document.addEventListener("change", function (e) {
    if (!e.target.hasAttribute("data-key")) return;
    readControls();
    render();
  });
  document.querySelectorAll("[data-preset]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var p = PRESETS[btn.getAttribute("data-preset")];
      state.grossYieldPct = p.yield;
      document.getElementById("grossYieldPct").value = p.yield;
      markPreset(btn.getAttribute("data-preset"));
      render();
    });
  });
  document.querySelectorAll("[data-unit]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      state.unit = btn.getAttribute("data-unit");
      document.querySelectorAll("[data-unit]").forEach(function (b) {
        b.classList.toggle("is-active", b === btn);
      });
      render();
    });
  });
  document.getElementById("resetAll").addEventListener("click", function () {
    state = Object.assign({}, DEFAULTS);
    document.querySelectorAll("[data-key]").forEach(function (el) {
      var key = el.getAttribute("data-key");
      if (el.type === "checkbox") el.checked = state[key];
      else el.value = state[key];
    });
    document.querySelectorAll("[data-unit]").forEach(function (b) {
      b.classList.toggle("is-active", b.getAttribute("data-unit") === "small");
    });
    markPreset("mixed");
    render();
  });

  document.querySelectorAll("[data-show]").forEach(function (btn) {
    btn.addEventListener("click", function () {
      var target = btn.getAttribute("data-show");
      document.querySelectorAll("[data-show]").forEach(function (b) {
        b.classList.toggle("is-active", b === btn);
      });
      document.querySelectorAll(".main .section").forEach(function (sec) {
        sec.hidden = target !== "all" && sec.getAttribute("aria-labelledby") !== target;
      });
      document.querySelector(".layout").scrollIntoView({ behavior: "smooth", block: "start" });
    });
  });

  marketBars();
  render();
})();
