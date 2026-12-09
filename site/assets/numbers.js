/* El Fortín Riba-roja — the deal in numbers.
   Figures come from facts.md. The tax figures are estimates, not advice. */
(function () {
  "use strict";

  var APARTMENTS = {
    oneBedroom: { basePrice: 216148, totalPrice: 256000, furniture: 15960 },
    twoBedroom: { basePrice: 262167, totalPrice: 320000, furniture: 19358 }
  };

  /* Yearly rent as a share of the base price. */
  var SCENARIO_RATES = { minimum: 0.04, expected: 0.08 };

  var PAYMENT_STAGES = 4;
  var MONTHS_PER_YEAR = 12;

  var DEPRECIATION = {
    buildingShareOfCost: 0.75,
    buildingRate: 0.03,
    furnitureRate: 0.1
  };

  var SPAIN_NON_RESIDENT_RATE = 0.19;

  /* How each country's estimate is taxed. `null` means no estimate is shown. */
  var RESIDENCY_TAX = {
    spain: { usesMarginalRate: true },
    netherlands: { usesMarginalRate: false },
    germany: { usesMarginalRate: true },
    other: null
  };

  var state = {
    apartment: "oneBedroom",
    scenario: "minimum",
    residency: "spain",
    years: 10,
    marginalRate: 35
  };

  /* ---------- the deal ---------- */

  /* Rent and tax are whole euros, so the rows a reader adds up by hand agree. */
  function yearlyRent(apartment, scenario) {
    return Math.round(apartment.basePrice * SCENARIO_RATES[scenario]);
  }

  function yearlyDepreciation(apartment) {
    var buildingCost = (apartment.totalPrice - apartment.furniture) * DEPRECIATION.buildingShareOfCost;
    return buildingCost * DEPRECIATION.buildingRate + apartment.furniture * DEPRECIATION.furnitureRate;
  }

  function taxRate(residency, marginalRatePercent) {
    return RESIDENCY_TAX[residency].usesMarginalRate
      ? marginalRatePercent / 100
      : SPAIN_NON_RESIDENT_RATE;
  }

  function yearlyTax(rent, apartment, rate) {
    var taxableRent = Math.max(0, rent - yearlyDepreciation(apartment));
    return Math.round(taxableRent * rate);
  }

  /* ---------- wording ---------- */

  var wholeNumber = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

  function euros(amount) {
    return "€" + wholeNumber.format(amount);
  }

  function deduction(amount) {
    return amount === 0 ? euros(0) : "−" + euros(amount);
  }

  function percent(share) {
    return (share * 100).toFixed(1) + "%";
  }

  function yearsLabel(years) {
    if (years === 1) return "שנה אחת";
    if (years === 2) return "שנתיים";
    return years + " שנים";
  }

  /* ---------- the page ---------- */

  function hasEstimate() {
    return RESIDENCY_TAX[state.residency] !== null;
  }

  function usesMarginalRate() {
    return hasEstimate() && RESIDENCY_TAX[state.residency].usesMarginalRate;
  }

  /* The current choice as plain numbers. `tax` is null when no estimate is shown. */
  function currentDeal() {
    var apartment = APARTMENTS[state.apartment];
    var rent = yearlyRent(apartment, state.scenario);
    return {
      apartment: apartment,
      rent: rent,
      cumulativeRent: rent * state.years,
      tax: hasEstimate()
        ? yearlyTax(rent, apartment, taxRate(state.residency, state.marginalRate))
        : null
    };
  }

  /* One formatted value per `data-out` name on the page. */
  function figures(deal) {
    var totalPrice = deal.apartment.totalPrice;
    var shown = {
      basePrice: euros(deal.apartment.basePrice),
      purchaseExtras: euros(totalPrice - deal.apartment.basePrice),
      totalPrice: euros(totalPrice),
      stagePayment: euros(totalPrice / PAYMENT_STAGES),
      yearlyRent: euros(deal.rent),
      monthlyRent: euros(deal.rent / MONTHS_PER_YEAR),
      rentYield: percent(deal.rent / totalPrice),
      yearsLabel: yearsLabel(state.years),
      cumulativeRent: euros(deal.cumulativeRent),
      marginalRate: state.marginalRate + "%"
    };

    if (deal.tax !== null) {
      shown.yearlyTax = deduction(deal.tax);
      shown.yearlyNet = euros(deal.rent - deal.tax);
      shown.netYield = percent((deal.rent - deal.tax) / totalPrice);
    }
    return shown;
  }

  function each(selector, action) {
    Array.prototype.forEach.call(document.querySelectorAll(selector), action);
  }

  /* Unchanged values are left alone, so a screen reader hears only what moved. */
  function showFigures(shown) {
    each("[data-out]", function (element) {
      var value = shown[element.getAttribute("data-out")];
      if (value !== undefined && element.textContent !== value) element.textContent = value;
    });
  }

  /* How much of the amount paid has come back as rent. The stylesheet caps the bar. */
  function showMeter(deal) {
    each("[data-meter]", function (fill) {
      fill.style.inlineSize = percent(deal.cumulativeRent / deal.apartment.totalPrice);
    });
  }

  /* Shows the one note written for the current choice and hides its siblings. */
  function showNoteFor(attribute, value) {
    each("[" + attribute + "]", function (element) {
      element.hidden = element.getAttribute(attribute) !== value;
    });
  }

  function showParts() {
    showNoteFor("data-scenario-note", state.scenario);
    showNoteFor("data-residency-note", state.residency);
    each("[data-estimate-part]", function (element) {
      element.hidden = !hasEstimate();
    });
    each("[data-marginal-rate-part]", function (element) {
      element.hidden = !usesMarginalRate();
    });
  }

  /* The scenario switch appears twice; both copies follow the state. */
  function syncControls() {
    each("input[type='radio'][data-control]", function (input) {
      input.checked = state[input.getAttribute("data-control")] === input.value;
    });
  }

  function render() {
    syncControls();
    showParts();
    var deal = currentDeal();
    showFigures(figures(deal));
    showMeter(deal);
  }

  /* Tax estimates stay off the shared link until counsel stands behind them
     (open-questions.md, Tax 2-3). Adding ?tax=1 to the address shows the chapter. */
  function showOptionalChapters() {
    var query = new URLSearchParams(window.location.search);
    each("[data-shown-with]", function (chapter) {
      chapter.hidden = query.get(chapter.getAttribute("data-shown-with")) !== "1";
    });
  }

  function readControl(input) {
    return input.type === "range" ? Number(input.value) : input.value;
  }

  function onControlInput(event) {
    var input = event.target;
    var name = input.getAttribute && input.getAttribute("data-control");
    if (!name) return;
    state[name] = readControl(input);
    render();
  }

  /* ---------- measurement ---------- */

  function track(eventName, details) {
    if (!window.EFAnalytics || typeof window.EFAnalytics.track !== "function") return;
    window.EFAnalytics.track(eventName, details);
  }

  function onContactClick(event) {
    var link = event.target.closest && event.target.closest("[data-cta]");
    if (!link) return;
    var details = {
      cta_id: link.getAttribute("data-cta"),
      channel: link.getAttribute("data-cta-channel")
    };
    track("cta_opened", details);
    track("handoff_opened", details);
    if (window.EFAnalytics && typeof window.EFAnalytics.flush === "function") window.EFAnalytics.flush();
  }

  document.addEventListener("input", onControlInput);
  document.addEventListener("click", onContactClick);
  showOptionalChapters();
  render();
})();
