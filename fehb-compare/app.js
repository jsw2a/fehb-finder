/* =============================================
   FEHB Premium Tracker — Application Logic
   Phase 4: Compare Table Layout, UX Polish,
            Accessibility, Best-Value Highlights,
            ZIP Display, Stats Year Labels,
            Hint Dismiss, Benefits Count
   ============================================= */

(function () {
  'use strict';

  // ---- State (in-memory only) ----
  let DATA = null;
  let currentZip = '';
  let currentPlans = [];         // plans for current ZIP
  let currentPartial = {};       // "plan_code|option" -> county names, for plans offered in only part of the ZIP
  let filteredPlans = [];        // after all filters
  let enrollment = 'Self';
  let planTypeFilter = 'All';    // plan type pill selection
  let planStructureFilter = 'All'; // plan structure pill selection
  let premiumType = 'emp';       // 'emp' or 'total'
  let sortCol = null;
  let sortDir = 'asc';
  let nameFilter = '';
  let expandedPlanKey = null;    // key of the currently expanded row (plan_code + option)
  let comparePlans = [];         // array of plan objects checked for compare (max 3)
  let showBenefits = false;      // whether to show benefits columns (hidden by default)
  let lastFocusBeforeModal = null; // element to refocus when the comparison closes
  let hintShown = false;         // onboarding hint shown flag
  let hintTimer = null;          // timer for auto-dismiss

  // Dynamic years (read from data)
  let YEARS = [];
  let YEAR_KEYS = {};
  let ZIP_STATE = {};  // ZIP -> state abbreviation

  // Effective Annual Cost explanation (table header tooltip)
  const EFF_COST_TIP = '(Biweekly employee premium × 26) − HSA/HRA passthrough, for the latest plan year. ' +
    'It always uses the employee share, also in the Total Premium view. Not total health care spending: ' +
    'it leaves out deductibles, copays and coinsurance.';

  // ---- DOM refs ----
  const $landing      = document.getElementById('landing');
  const $results      = document.getElementById('results');
  const $zipInput     = document.getElementById('zipInput');
  const $searchBtn    = document.getElementById('searchBtn');
  const $zipError     = document.getElementById('zipError');
  const $changeZip    = document.getElementById('changeZipBtn');
  const $changeZipLabel = document.getElementById('changeZipLabel');
  const $zipBadge     = document.getElementById('zipBadge');
  const $planCount    = document.getElementById('planCount');
  const $enrollPills  = document.getElementById('enrollmentPills');
  const $planTypePills= document.getElementById('planTypePills');
  const $planStructurePills = document.getElementById('planStructurePills');
  const $premToggle   = document.getElementById('premiumToggle');
  const $planFilter   = document.getElementById('planFilter');
  const $filterInfo   = document.getElementById('filterInfo');
  const $tableHead    = document.getElementById('tableHead');
  const $tableBody    = document.getElementById('tableBody');
  const $noResults    = document.getElementById('noResults');
  const $noResultsTitle = document.getElementById('noResultsTitle');
  const $noResultsHint  = document.getElementById('noResultsHint');
  const $statAvg      = document.getElementById('statAvg');
  const $statAvgLabel = document.getElementById('statAvgLabel');
  const $statMedian   = document.getElementById('statMedian');
  const $statMedianLabel = document.getElementById('statMedianLabel');
  const $statDec      = document.getElementById('statDecreased');
  const $statInc      = document.getElementById('statIncreased');
  const $landingMeta  = document.getElementById('landingMeta');
  const $tableWrap    = document.getElementById('tableWrap');
  const $compareBar   = document.getElementById('compareBar');
  const $compareBarCount = document.getElementById('compareBarCount');
  const $compareBarBtn   = document.getElementById('compareBarBtn');
  const $compareBarClear = document.getElementById('compareBarClear');
  const $compareOverlay  = document.getElementById('compareOverlay');
  const $compareModalBody= document.getElementById('compareModalBody');
  const $compareModalClose = document.getElementById('compareModalClose');
  const $benefitsToggle = document.getElementById('benefitsToggle');
  const $rowHint = document.getElementById('rowHint');

  // ---- Load data ----
  fetch('./data.json')
    .then(r => r.json())
    .then(function (data) {
      DATA = data;
      YEARS = data.years.slice(-3);
      YEARS.forEach(function (y) {
        YEAR_KEYS[y] = { emp: 'emp_' + y, total: 'total_' + y };
      });
      ZIP_STATE = data.zip_state || {};
      if (data.meta) {
        var planYear = data.years[data.years.length - 1];
        $landingMeta.textContent = planYear + ' plan year · ' + data.meta.rate_type + ' · Source: ' + data.meta.source + ' · Updated ' + data.meta.last_updated;
        var $footerMeta = document.getElementById('footerMeta');
        if ($footerMeta) $footerMeta.textContent = planYear + ' plan year. Data last updated ' + data.meta.last_updated + '. ';
      }
      init();

      var hashZip = window.location.hash.replace('#', '');
      if (hashZip && /^\d{5}$/.test(hashZip)) {
        $zipInput.value = hashZip;
        doSearch();
      }
    })
    .catch(function (err) {
      console.error('Failed to load data:', err);
      $zipError.textContent = 'Failed to load plan data. Please refresh.';
    });

  function init() {
    setActiveButton($enrollPills, enrollment);
    setActiveButton($planTypePills, planTypeFilter);
    setActiveButton($planStructurePills, planStructureFilter);
    setActiveButton($premToggle, premiumType);
    var $clearFilters = document.getElementById('clearFiltersBtn');
    if ($clearFilters) $clearFilters.addEventListener('click', clearFilters);

    $zipInput.addEventListener('input', function () {
      this.value = this.value.replace(/\D/g, '').slice(0, 5);
      $zipError.textContent = '';
    });

    $zipInput.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') doSearch();
    });

    $searchBtn.addEventListener('click', doSearch);
    $changeZip.addEventListener('click', showLanding);

    // Enrollment pills
    $enrollPills.addEventListener('click', function (e) {
      var btn = e.target.closest('.pill');
      if (!btn) return;
      setActiveButton($enrollPills, btn.dataset.value);
      enrollment = btn.dataset.value;
      resetCompare();
      applyFilters();
    });

    // Plan type pills
    $planTypePills.addEventListener('click', function (e) {
      var btn = e.target.closest('.pill');
      if (!btn) return;
      setActiveButton($planTypePills, btn.dataset.value);
      planTypeFilter = btn.dataset.value;
      resetCompare();
      applyFilters();
    });

    // Plan structure pills
    $planStructurePills.addEventListener('click', function (e) {
      var btn = e.target.closest('.pill');
      if (!btn) return;
      setActiveButton($planStructurePills, btn.dataset.value);
      planStructureFilter = btn.dataset.value;
      resetCompare();
      applyFilters();
    });

    // Premium toggle
    $premToggle.addEventListener('click', function (e) {
      var btn = e.target.closest('.toggle-btn');
      if (!btn) return;
      setActiveButton($premToggle, btn.dataset.value);
      premiumType = btn.dataset.value;
      applyFilters();
    });

    // Name filter
    $planFilter.addEventListener('input', function () {
      nameFilter = this.value.trim().toLowerCase();
      applyFilters();
    });

    // Benefits toggle — rebuild button with icon + label + count badge
    $benefitsToggle.addEventListener('click', function () {
      showBenefits = !showBenefits;
      $benefitsToggle.setAttribute('aria-pressed', showBenefits ? 'true' : 'false');
      updateBenefitsToggleBtn();
      var allCols = getColumns();
      if (!showBenefits && sortCol !== null && allCols[sortCol] && allCols[sortCol].benefitsOnly) {
        // The sorted column is being hidden: return to the default order (Eff. Annual Cost, lowest first),
        // which the header shows with its sort arrow
        sortCol = allCols.findIndex(function (c) { return c.key === '_effcost'; });
        sortDir = 'asc';
        applyFilters();
        return;
      }
      renderTableHead();
      renderTableBody();
    });

    // Onboarding hint dismiss (click anywhere on hint or the × button)
    $rowHint.addEventListener('click', function () {
      dismissHint();
    });

    // Compare bar actions
    $compareBarBtn.addEventListener('click', openCompareModal);
    $compareBarClear.addEventListener('click', function () {
      resetCompare();
      updateCompareBar();
      // Re-render to uncheck boxes
      renderTableBody();
    });

    // Compare modal close
    $compareModalClose.addEventListener('click', closeCompareModal);
    $compareOverlay.addEventListener('click', function (e) {
      if (e.target === $compareOverlay) closeCompareModal();
    });

    // Close modal on Escape; keep keyboard focus inside it while open
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && $compareOverlay.classList.contains('open')) {
        closeCompareModal();
      }
      trapCompareFocus(e);
    });

    // Table horizontal scroll indicator
    if ($tableWrap) {
      $tableWrap.addEventListener('scroll', updateTableOverflow);
      window.addEventListener('resize', updateTableLayout);
    }

    // Compare modal scroll indicator
    if ($compareModalBody) {
      $compareModalBody.addEventListener('scroll', updateCompareModalOverflow);
      window.addEventListener('resize', updateCompareModalOverflow);
    }
  }

  // Mark one button of a pill/toggle group as selected (class for the look, aria-pressed for assistive tech)
  function setActiveButton(group, value) {
    group.querySelectorAll('.pill, .toggle-btn').forEach(function (b) {
      var on = b.dataset.value === value;
      b.classList.toggle('active', on);
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
    });
  }

  // Empty state: clear plan type, structure and name filters (keeps ZIP, enrollment and premium view)
  function clearFilters() {
    nameFilter = '';
    $planFilter.value = '';
    planTypeFilter = 'All';
    planStructureFilter = 'All';
    setActiveButton($planTypePills, 'All');
    setActiveButton($planStructurePills, 'All');
    applyFilters();
  }

  // ---- Search ----
  function doSearch() {
    var zip = $zipInput.value.trim();
    if (zip.length !== 5 || !/^\d{5}$/.test(zip)) {
      $zipError.textContent = 'Please enter a valid 5-digit ZIP code.';
      return;
    }
    if (!(zip in DATA.zip_index)) {
      $zipError.textContent = 'ZIP code ' + zip + ' not found in our data. Try another ZIP.';
      return;
    }

    currentZip = zip;
    var setIndex = DATA.zip_index[zip];
    // plan_sets stores [plan_code, option] pairs, or [plan_code, option, 'partial', counties]
    // for plans offered in only part of the ZIP code
    var planPairs = DATA.plan_sets[setIndex];
    // Build a Set of "plan_code|option" strings for fast lookup
    currentPartial = {};
    var planPairSet = new Set(planPairs.map(function (pair) {
      if (pair[2] === 'partial') currentPartial[pair[0] + '|' + pair[1]] = pair[3] || '';
      return pair[0] + '|' + pair[1];
    }));
    currentPlans = DATA.plans.filter(function (p) {
      return planPairSet.has(p.plan_code + '|' + p.option);
    });

    nameFilter = '';
    $planFilter.value = '';
    sortCol = null;
    sortDir = 'asc';
    planTypeFilter = 'All';
    planStructureFilter = 'All';

    setActiveButton($planTypePills, 'All');
    setActiveButton($planStructurePills, 'All');

    // Default sort: Eff. Annual Cost ascending
    var cols = getColumns();
    for (var i = 0; i < cols.length; i++) {
      if (cols[i].key === '_effcost') {
        sortCol = i;
        sortDir = 'asc';
        break;
      }
    }

    resetCompare();
    expandedPlanKey = null;

    // Update the Change ZIP button to show the ZIP code
    updateChangeZipBtn(zip);

    // Update stats bar year labels
    updateStatsYearLabels();

    showResults();
    applyFilters();

    // Show onboarding hint once (user dismisses manually or on first expand)
    if (!hintShown) {
      hintShown = true;
      $rowHint.style.display = 'flex';
    }
  }

  function dismissHint() {
    if (hintTimer) {
      clearTimeout(hintTimer);
      hintTimer = null;
    }
    $rowHint.style.opacity = '0';
    $rowHint.style.transition = 'opacity 0.3s ease';
    setTimeout(function () {
      $rowHint.style.display = 'none';
      $rowHint.style.opacity = '';
      $rowHint.style.transition = '';
    }, 300);
  }

  // ---- Update Change ZIP button with current ZIP + state ----
  function updateChangeZipBtn(zip) {
    if (!zip) {
      $changeZipLabel.textContent = 'Change ZIP';
      return;
    }
    var state = ZIP_STATE[zip] || '';
    var zipText = 'ZIP ' + escHtml(zip) + (state ? ', ' + escHtml(state) : '');
    $changeZipLabel.innerHTML =
      '<span class="change-zip-label-zip">' + zipText + '</span>' +
      '<span class="change-zip-label-sep"> · </span>' +
      'Change';
  }

  // ---- Update stats bar with year range labels ----
  function updateStatsYearLabels() {
    if (YEARS.length >= 2) {
      var y0 = YEARS[YEARS.length - 2];
      var y1 = YEARS[YEARS.length - 1];
      var label = 'Avg 1-Yr Change (' + y0 + '→' + y1 + ')';
      var medLabel = 'Median 1-Yr Change (' + y0 + '→' + y1 + ')';
      if ($statAvgLabel) $statAvgLabel.textContent = label;
      if ($statMedianLabel) $statMedianLabel.textContent = medLabel;
    }
  }

  // ---- Benefits toggle button rendering ----
  function updateBenefitsToggleBtn() {
    // Count visible benefits columns
    var benefitsCols = getColumns().filter(function (c) { return c.benefitsOnly; });
    var count = benefitsCols.length;

    $benefitsToggle.textContent = '';
    var svgNS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(svgNS, 'svg');
    svg.setAttribute('width', '14');
    svg.setAttribute('height', '14');
    svg.setAttribute('viewBox', '0 0 24 24');
    svg.setAttribute('fill', 'none');
    svg.setAttribute('stroke', 'currentColor');
    svg.setAttribute('stroke-width', '2');
    svg.setAttribute('stroke-linecap', 'round');
    svg.setAttribute('stroke-linejoin', 'round');

    if (showBenefits) {
      // eye-off icon
      var path1 = document.createElementNS(svgNS, 'path');
      path1.setAttribute('d', 'M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94');
      var path2 = document.createElementNS(svgNS, 'path');
      path2.setAttribute('d', 'M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19');
      var path3 = document.createElementNS(svgNS, 'path');
      path3.setAttribute('d', 'M1 1l22 22');
      svg.appendChild(path1);
      svg.appendChild(path2);
      svg.appendChild(path3);
    } else {
      // eye icon
      var pathEye = document.createElementNS(svgNS, 'path');
      pathEye.setAttribute('d', 'M2 12s3-7 10-7 10 7 10 7-3 7-10 7-10-7-10-7Z');
      var circleEye = document.createElementNS(svgNS, 'circle');
      circleEye.setAttribute('cx', '12');
      circleEye.setAttribute('cy', '12');
      circleEye.setAttribute('r', '3');
      svg.appendChild(pathEye);
      svg.appendChild(circleEye);
    }
    $benefitsToggle.appendChild(svg);
    $benefitsToggle.appendChild(document.createTextNode(showBenefits ? ' Hide Benefits' : ' Show Benefits'));

    // Count badge
    var badge = document.createElement('span');
    badge.className = 'benefits-col-count';
    badge.textContent = count;
    $benefitsToggle.appendChild(badge);

    if (showBenefits) {
      $benefitsToggle.classList.add('active');
    } else {
      $benefitsToggle.classList.remove('active');
    }
  }

  // ---- Table overflow scroll indicator ----
  function updateTableLayout() {
    updateDetailPanelWidth();
    updateTableOverflow();
  }

  function updateDetailPanelWidth() {
    if (!$tableWrap) return;
    // The detail panel spans every column. When the table is wider than the screen, keep the
    // panel as wide as the visible part (CSS pins it to the left edge) so nothing in it is
    // off-screen. Measured without the setting, so the panel never widens the table itself.
    $tableWrap.style.removeProperty('--table-view-w');
    if ($tableWrap.scrollWidth > $tableWrap.clientWidth + 2) {
      $tableWrap.style.setProperty('--table-view-w', $tableWrap.clientWidth + 'px');
    }
  }

  function updateTableOverflow() {
    if (!$tableWrap) return;
    var hasOverflow = $tableWrap.scrollWidth > $tableWrap.clientWidth + 2;
    var atEnd = $tableWrap.scrollLeft >= ($tableWrap.scrollWidth - $tableWrap.clientWidth - 4);
    if (hasOverflow && !atEnd) {
      $tableWrap.classList.add('has-overflow');
    } else {
      $tableWrap.classList.remove('has-overflow');
    }
  }

  function updateCompareModalOverflow() {
    if (!$compareModalBody) return;
    var hasOverflow = $compareModalBody.scrollWidth > $compareModalBody.clientWidth + 2;
    var atEnd = $compareModalBody.scrollLeft >= ($compareModalBody.scrollWidth - $compareModalBody.clientWidth - 4);
    // The fade is drawn by the non-scrolling parent so it stays put while the table scrolls
    var holder = $compareModalBody.parentElement;
    holder.classList.toggle('has-overflow', hasOverflow && !atEnd);
  }

  // ---- View transitions ----
  function showResults() {
    $landing.classList.remove('active');
    setTimeout(function () {
      $results.classList.add('active');
      $results.scrollTop = 0;
    }, 50);
  }

  function showLanding() {
    $results.classList.remove('active');
    resetCompare();
    setTimeout(function () {
      $landing.classList.add('active');
      $zipInput.value = '';
      $zipInput.focus();
    }, 50);
  }

  // ---- Filtering & rendering ----
  function applyFilters() {
    var plans = currentPlans.filter(function (p) { return p.enrollment === enrollment; });

    if (planTypeFilter !== 'All') {
      plans = plans.filter(function (p) { return p.plan_type === planTypeFilter; });
    }

    if (planStructureFilter !== 'All') {
      plans = plans.filter(function (p) { return p.plan_structure === planStructureFilter; });
    }

    if (nameFilter) {
      plans = plans.filter(function (p) {
        return p.plan_name.toLowerCase().includes(nameFilter) ||
               p.plan_code.toLowerCase().includes(nameFilter) ||
               p.option.toLowerCase().includes(nameFilter) ||
               (p.plan_structure && p.plan_structure.toLowerCase().includes(nameFilter));
      });
    }

    if (sortCol !== null) {
      plans = sortPlans(plans, sortCol, sortDir);
    }

    filteredPlans = plans;

    updateInfo();
    updateStats();
    renderTableHead();
    renderTableBody();

    // Scroll table to top on filter change
    if ($tableWrap) {
      $tableWrap.scrollTop = 0;
      // Defer overflow check until render completes
      setTimeout(updateTableLayout, 50);
    }
  }

  function updateInfo() {
    var stateLabel = ZIP_STATE[currentZip] || '';
    $zipBadge.textContent = 'ZIP ' + currentZip + (stateLabel ? ', ' + stateLabel : '');
    var total = currentPlans.filter(function (p) { return p.enrollment === enrollment; }).length;
    var shown = filteredPlans.length;
    var newText;
    if (nameFilter || planTypeFilter !== 'All' || planStructureFilter !== 'All') {
      newText = shown + ' of ' + total + ' plans shown';
    } else {
      newText = total + ' plans available';
    }

    // Animate count if it changed
    if ($planCount.textContent !== newText) {
      $planCount.textContent = newText;
      $planCount.classList.remove('updated');
      void $planCount.offsetWidth; // reflow
      $planCount.classList.add('updated');
      setTimeout(function () { $planCount.classList.remove('updated'); }, 300);
    }

    // Update no-results message to mention enrollment type
    if ($noResultsTitle) {
      $noResultsTitle.textContent = 'No plans match your filters';
    }
    if ($noResultsHint) {
      $noResultsHint.textContent = 'No ' + enrollment + ' plans match the current filters. Try selecting a different plan type or clearing the name filter.';
    }

    $filterInfo.textContent = '';
  }

  function updateStats() {
    var y0 = YEARS[YEARS.length - 2];
    var y1 = YEARS[YEARS.length - 1];
    var key0 = YEAR_KEYS[y0][premiumType];
    var key1 = YEAR_KEYS[y1][premiumType];

    var changes = [];
    filteredPlans.forEach(function (p) {
      if (p[key0] != null && p[key1] != null && p[key0] > 0) {
        changes.push(((p[key1] - p[key0]) / p[key0]) * 100);
      }
    });

    if (changes.length === 0) {
      $statAvg.textContent = '—';
      $statAvg.className = 'stat-value';
      $statMedian.textContent = '—';
      $statMedian.className = 'stat-value';
      $statDec.textContent = '0';
      $statInc.textContent = '0';
      return;
    }

    var avg = changes.reduce(function (a, b) { return a + b; }, 0) / changes.length;
    var sorted = changes.slice().sort(function (a, b) { return a - b; });
    var mid = Math.floor(sorted.length / 2);
    var median = sorted.length % 2 === 0
      ? (sorted[mid - 1] + sorted[mid]) / 2
      : sorted[mid];

    var dec = changes.filter(function (c) { return c < 0; }).length;
    var inc = changes.filter(function (c) { return c > 0; }).length;

    $statAvg.textContent = fmtPctSigned(avg);
    $statAvg.className = 'stat-value' + (avg > 0 ? ' pct-up' : avg < 0 ? ' pct-down' : '');
    $statMedian.textContent = fmtPctSigned(median);
    $statMedian.className = 'stat-value' + (median > 0 ? ' pct-up' : median < 0 ? ' pct-down' : '');
    $statDec.textContent = dec;
    $statInc.textContent = inc;
  }

  // ---- Column definitions ----
  function getColumns() {
    var y = YEARS;
    var latestYear = y[y.length - 1];
    var lastTwo = y.length >= 2 ? y.slice(-2) : null;
    var firstLast = y.length >= 3 ? [y[0], y[y.length - 1]] : null;

    // plan_name only (option folded into plan_name cell, no separate option column)
    var cols = [
      { label: 'Plan Name', key: 'plan_name', align: 'left', type: 'string' }
    ];

    // Effective Annual Cost — column 2, right after plan name
    cols.push({
      label: 'Eff. Annual Cost',
      key: '_effcost',
      align: 'right',
      type: 'computed_cost',
      empKey: 'emp_' + latestYear,
      hsaKey: 'hsa_' + latestYear,
      group: 'benefits',
      hasTooltip: true
    });

    // Premium columns for each year
    y.forEach(function (yr) {
      cols.push({
        label: yr + '',
        key: YEAR_KEYS[yr][premiumType],
        align: 'right',
        type: 'number',
        group: 'premium',
        isYear: true,
        isLatestYear: yr === latestYear
      });
    });

    // 1-year change
    if (lastTwo) {
      cols.push({
        label: '1-Yr Chg',
        key: '_1yr',
        align: 'right',
        type: 'pct',
        from: YEAR_KEYS[lastTwo[0]][premiumType],
        to: YEAR_KEYS[lastTwo[1]][premiumType],
        group: 'premium'
      });
    }

    // 2-year change
    if (firstLast) {
      cols.push({
        label: (y.length - 1) + '-Yr Chg',
        key: '_2yr',
        align: 'right',
        type: 'pct',
        from: YEAR_KEYS[firstLast[0]][premiumType],
        to: YEAR_KEYS[firstLast[1]][premiumType],
        group: 'premium'
      });
    }

    // Benefits columns (latest year only) — hidden unless showBenefits
    cols.push({
      label: 'Deductible',
      key: 'ded_' + latestYear,
      align: 'right',
      type: 'dollar',
      group: 'benefits',
      benefitsOnly: true
    });

    cols.push({
      label: 'Out-of-Pocket Max',
      key: 'oopm_' + latestYear,
      align: 'right',
      type: 'dollar',
      group: 'benefits',
      benefitsOnly: true
    });

    cols.push({
      label: 'HSA/HRA',
      key: 'hsa_' + latestYear,
      align: 'right',
      type: 'dollar',
      group: 'benefits',
      isHsa: true,
      benefitsOnly: true
    });

    return cols;
  }

  // Returns the subset of columns to actually render, based on showBenefits
  // IMPORTANT: pass in the allCols array so we use the same object references
  function getVisibleColumns(allCols) {
    var source = allCols || getColumns();
    return source.filter(function (col) {
      if (col.benefitsOnly && !showBenefits) return false;
      return true;
    });
  }

  function getSortArrow(colIndex) {
    if (sortCol !== colIndex) return '↕';
    return sortDir === 'asc' ? '↑' : '↓';
  }

  function handleSort(colIndex) {
    if (sortCol === colIndex) {
      sortDir = sortDir === 'asc' ? 'desc' : 'asc';
    } else {
      sortCol = colIndex;
      sortDir = 'asc';
    }
    applyFilters();
  }

  function sortPlans(plans, colIndex, dir) {
    var cols = getColumns();
    var col = cols[colIndex];
    if (!col) return plans;
    var mult = dir === 'asc' ? 1 : -1;

    return plans.slice().sort(function (a, b) {
      var va = getCellSortValue(a, col);
      var vb = getCellSortValue(b, col);

      if (va === null && vb === null) return 0;
      if (va === null) return 1;
      if (vb === null) return -1;

      if (typeof va === 'string') {
        return mult * va.localeCompare(vb);
      }
      return mult * (va - vb);
    });
  }

  function getCellSortValue(plan, col) {
    if (col.type === 'string') {
      return plan[col.key] || '';
    }
    if (col.type === 'number' || col.type === 'dollar') {
      var v = plan[col.key];
      return v != null ? v : null;
    }
    if (col.type === 'pct') {
      var from = plan[col.from];
      var to = plan[col.to];
      if (from == null || to == null || from === 0) return null;
      return ((to - from) / from) * 100;
    }
    if (col.type === 'computed_cost') {
      return getEffectiveAnnualCost(plan, col);
    }
    return null;
  }

  function getEffectiveAnnualCost(plan, col) {
    var emp = plan[col.empKey];
    if (emp == null) return null;
    var hsa = plan[col.hsaKey] || 0;
    return (emp * 26) - hsa;
  }

  // ---- Plan key ----
  function planKey(plan) {
    return plan.plan_code + '|' + plan.option + '|' + plan.enrollment;
  }

  // ---- Table header ----
  function renderTableHead() {
    var allCols = getColumns();
    var cols = getVisibleColumns(allCols);
    $tableHead.innerHTML = '';

    // Chevron column header (first)
    var thChevron = document.createElement('th');
    thChevron.className = 'th-chevron';
    thChevron.setAttribute('aria-label', 'Expand row');
    $tableHead.appendChild(thChevron);

    // Compare column header
    var thCompare = document.createElement('th');
    thCompare.className = 'th-compare';
    thCompare.title = 'Select up to 3 plans to compare';
    thCompare.setAttribute('aria-label', 'Select for comparison');
    thCompare.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>';
    $tableHead.appendChild(thCompare);

    // Data column headers — use index from allCols for sort tracking
    cols.forEach(function (col) {
      var i = allCols.indexOf(col);
      var th = document.createElement('th');
      th.dataset.col = i;

      if (col.group === 'benefits') th.classList.add('benefits-col');
      if (col.hasTooltip) th.classList.add('th-tooltip');
      if (col.isYear && !col.isLatestYear) th.classList.add('col-year-old');
      if (col.key === '_2yr') th.classList.add('col-2yr');

      if (col.align === 'right') th.style.textAlign = 'right';

      // Year columns get a sub-label saying which premium is shown
      var yearSub = (premiumType === 'total' ? 'Total' : 'Employee') + '<br>biweekly';
      if (col.isYear) {
        if (col.hasTooltip) {
          th.innerHTML = escHtml(col.label) +
            '<span class="th-year-sub">' + yearSub + '</span>' +
            '<span class="th-tooltip-icon" tabindex="0">?</span>' +
            '<div class="th-tooltip-popup">' + EFF_COST_TIP + '</div>' +
            '<span class="sort-arrow" aria-hidden="true">' + getSortArrow(i) + '</span>';
        } else {
          th.innerHTML = escHtml(col.label) +
            '<span class="th-year-sub">' + yearSub + '</span>' +
            '<span class="sort-arrow" aria-hidden="true">' + getSortArrow(i) + '</span>';
        }
      } else if (col.hasTooltip) {
        th.innerHTML = escHtml(col.label) +
          '<span class="th-tooltip-icon" tabindex="0" aria-label="Tooltip: Effective Annual Cost formula">?</span>' +
          '<div class="th-tooltip-popup">' + EFF_COST_TIP + '</div>' +
          '<span class="sort-arrow" aria-hidden="true">' + getSortArrow(i) + '</span>';
      } else {
        th.innerHTML = escHtml(col.label) + '<span class="sort-arrow" aria-hidden="true">' + getSortArrow(i) + '</span>';
      }

      th.setAttribute('scope', 'col');
      if (sortCol === i) {
        th.classList.add('sorted');
        th.setAttribute('aria-sort', sortDir === 'asc' ? 'ascending' : 'descending');
      }
      // Sortable by keyboard as well as by mouse
      th.tabIndex = 0;
      (function (colIndex) {
        th.addEventListener('click', function (e) {
          // Don't sort when clicking the tooltip icon
          if (e.target.classList.contains('th-tooltip-icon')) return;
          handleSort(colIndex);
        });
        th.addEventListener('keydown', function (e) {
          if (e.target !== th) return;
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            handleSort(colIndex);
            var again = $tableHead.querySelector('th[data-col="' + colIndex + '"]');
            if (again) again.focus();
          }
        });
      })(i);
      $tableHead.appendChild(th);
    });
  }

  // ---- Table body ----
  function renderTableBody() {
    var allCols = getColumns();
    var cols = getVisibleColumns(allCols);
    $tableBody.innerHTML = '';

    if (filteredPlans.length === 0) {
      $noResults.style.display = 'block';
      return;
    }
    $noResults.style.display = 'none';

    // Pre-compute cost range for the bar visualization
    var effCostColDef = allCols.find(function (c) { return c.key === '_effcost'; });
    var costValues = filteredPlans.map(function (p) {
      return effCostColDef ? getEffectiveAnnualCost(p, effCostColDef) : null;
    }).filter(function (v) { return v != null; });
    var minCost = costValues.length ? Math.min.apply(null, costValues) : 0;
    var maxCost = costValues.length ? Math.max.apply(null, costValues) : 0;

    // Pre-compute max absolute pct change for heat-map intensity
    var maxAbsPct = 0;
    filteredPlans.forEach(function (p) {
      cols.forEach(function (col) {
        if (col.type === 'pct') {
          var from = p[col.from];
          var to = p[col.to];
          if (from != null && to != null && from > 0) {
            var abs = Math.abs(((to - from) / from) * 100);
            if (abs > maxAbsPct) maxAbsPct = abs;
          }
        }
      });
    });

    var compareKeySet = new Set(comparePlans.map(function (p) { return planKey(p); }));

    filteredPlans.forEach(function (plan) {
      var key = planKey(plan);
      var isExpanded = expandedPlanKey === key;

      // ---- Data row ----
      var tr = document.createElement('tr');
      tr.className = 'data-row' + (isExpanded ? ' row-expanded' : '');
      tr.dataset.planKey = key;

      // Expand chevron cell — FIRST
      var tdChevron = document.createElement('td');
      tdChevron.className = 'td-chevron';
      // A real button, so keyboard and screen-reader users can open the details too.
      // Its click bubbles to the row's click handler, which does the toggling.
      var detailId = 'detail-' + key.replace(/[^A-Za-z0-9]+/g, '-');
      tdChevron.innerHTML = '<button type="button" class="row-expand-btn" aria-expanded="' + (isExpanded ? 'true' : 'false') +
        '" aria-controls="' + detailId + '" aria-label="' + escHtml('Details for ' + plan.plan_name + ' ' + plan.option) + '">' +
        '<svg class="chevron-icon' + (isExpanded ? ' rotated' : '') + '" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>' +
        '</button>';
      tr.appendChild(tdChevron);

      // Compare checkbox cell
      var tdCompare = document.createElement('td');
      tdCompare.className = 'td-compare';
      var chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.checked = compareKeySet.has(key);
      chk.disabled = !compareKeySet.has(key) && comparePlans.length >= 3;
      chk.setAttribute('aria-label', 'Compare ' + plan.plan_name + ' ' + plan.option);
      (function (p, checkbox) {
        checkbox.addEventListener('change', function (e) {
          e.stopPropagation();
          toggleCompare(p, checkbox);
        });
        tdCompare.addEventListener('click', function (e) {
          e.stopPropagation();
          // The whole cell is the touch target, not just the 16px box
          if (e.target !== checkbox && !checkbox.disabled) checkbox.click();
        });
      })(plan, chk);
      tdCompare.appendChild(chk);
      tr.appendChild(tdCompare);

      // Data cells
      cols.forEach(function (col) {
        var td = document.createElement('td');

        if (col.key === 'plan_name') {
          td.className = 'plan-name-cell';
          var badge = getPlanTypeBadge(plan.plan_type);
          var structBadge = getPlanStructureBadge(plan.plan_structure);
          td.innerHTML = '<div class="plan-name-text">' + escHtml(plan.plan_name) + '</div>' +
                         '<div class="plan-meta-line">' +
                           '<span class="plan-option-text">' + escHtml(plan.option) + '</span>' +
                           badge + structBadge + getNoticeBadges(plan) +
                           '<span class="plan-code-text">Code ' + escHtml(plan.plan_code) + '</span>' +
                         '</div>';
        } else if (col.type === 'number') {
          var v = plan[col.key];
          if (v != null) {
            td.className = 'premium-cell';
            td.textContent = '$' + fmtNum(v);
          } else {
            td.className = 'premium-cell missing';
            td.textContent = '—';
          }
          td.style.textAlign = 'right';
        } else if (col.type === 'dollar') {
          var dv = plan[col.key];
          if (dv != null) {
            if (col.isHsa && dv > 0) {
              td.className = 'benefit-cell hsa-cell';
              td.textContent = '$' + fmtWhole(dv);
            } else if (col.isHsa) {
              td.className = 'benefit-cell muted';
              td.textContent = '—';
            } else {
              td.className = 'benefit-cell';
              td.textContent = '$' + fmtWhole(dv);
            }
          } else {
            td.className = 'benefit-cell muted';
            td.textContent = '—';
          }
          td.style.textAlign = 'right';
        } else if (col.type === 'pct') {
          var from = plan[col.from];
          var to = plan[col.to];
          if (from != null && to != null && from > 0) {
            var pct = ((to - from) / from) * 100;
            td.className = 'change-cell ' + (pct > 0 ? 'positive' : pct < 0 ? 'negative' : 'neutral');
            td.textContent = fmtPctSigned(pct);
            if (maxAbsPct > 0) {
              // Tint at most 10%, so the red/green figures keep >= 4.5:1 contrast
              var intensity = Math.abs(pct) / maxAbsPct;
              if (pct > 0) {
                td.style.backgroundColor = 'rgba(194,58,58,' + (intensity * 0.10).toFixed(3) + ')';
              } else if (pct < 0) {
                td.style.backgroundColor = 'rgba(26,122,76,' + (intensity * 0.10).toFixed(3) + ')';
              }
            }
          } else {
            td.className = 'change-cell neutral';
            td.textContent = '—';
          }
          td.style.textAlign = 'right';
        } else if (col.type === 'computed_cost') {
          var cost = getEffectiveAnnualCost(plan, col);
          if (cost != null) {
            td.className = 'cost-cell';
            td.textContent = '$' + fmtWhole(cost);
            if (maxCost > minCost) {
              var barPct = Math.round((cost - minCost) / (maxCost - minCost) * 100);
              td.style.background = 'linear-gradient(to right, rgba(27,42,74,0.09) ' + barPct + '%, rgba(27,42,74,0.02) ' + Math.min(barPct + 2, 100) + '%, transparent ' + Math.min(barPct + 4, 100) + '%)';
            }
          } else {
            td.className = 'cost-cell muted';
            td.textContent = '—';
          }
          td.style.textAlign = 'right';
        }

        // Formatting above assigns className. Add grouping classes afterwards
        // so mobile hides the same columns in the header and body.
        if (col.group === 'benefits') td.classList.add('benefits-col');
        if (col.isYear && !col.isLatestYear) td.classList.add('col-year-old');
        if (col.key === '_2yr') td.classList.add('col-2yr');
        tr.appendChild(td);
      });

      // Click to expand (excluding compare cell and chevron cell)
      (function (p, row) {
        row.addEventListener('click', function (e) {
          if (e.target.closest('.td-compare')) return;
          // Dismiss hint on first expand
          if ($rowHint.style.display !== 'none') {
            dismissHint();
          }
          toggleExpand(p, row);
        });
      })(plan, tr);

      $tableBody.appendChild(tr);

      // ---- Detail row ----
      var detailTr = document.createElement('tr');
      detailTr.className = 'detail-row';
      detailTr.dataset.detailFor = key;
      var detailTd = document.createElement('td');
      // chevron col + compare col + data cols
      detailTd.colSpan = cols.length + 2;

      var panel = document.createElement('div');
      panel.className = 'detail-panel' + (isExpanded ? ' open' : '');
      panel.id = detailId;
      panel.innerHTML = buildDetailPanel(plan);

      detailTd.appendChild(panel);
      detailTr.appendChild(detailTd);
      $tableBody.appendChild(detailTr);
    });

    // Defer overflow check
    setTimeout(updateTableLayout, 50);
  }

  // ---- Expand/collapse ----
  function toggleExpand(plan, dataRow) {
    var key = planKey(plan);
    var detailRow = $tableBody.querySelector('[data-detail-for="' + CSS.escape(key) + '"]');
    if (!detailRow) return;
    var panel = detailRow.querySelector('.detail-panel');

    // Toggle chevron in the data row
    var chevron = dataRow.querySelector('.chevron-icon');
    var expandBtn = dataRow.querySelector('.row-expand-btn');

    if (expandedPlanKey === key) {
      // Collapse
      panel.classList.remove('open');
      dataRow.classList.remove('row-expanded');
      if (chevron) chevron.classList.remove('rotated');
      if (expandBtn) expandBtn.setAttribute('aria-expanded', 'false');
      expandedPlanKey = null;
    } else {
      // Collapse any open panel first
      if (expandedPlanKey !== null) {
        var prevDetail = $tableBody.querySelector('[data-detail-for="' + CSS.escape(expandedPlanKey) + '"]');
        var prevDataRow = $tableBody.querySelector('[data-plan-key="' + CSS.escape(expandedPlanKey) + '"]');
        if (prevDetail) prevDetail.querySelector('.detail-panel').classList.remove('open');
        if (prevDataRow) {
          prevDataRow.classList.remove('row-expanded');
          var prevChevron = prevDataRow.querySelector('.chevron-icon');
          if (prevChevron) prevChevron.classList.remove('rotated');
          var prevBtn = prevDataRow.querySelector('.row-expand-btn');
          if (prevBtn) prevBtn.setAttribute('aria-expanded', 'false');
        }
      }
      // Expand this one
      panel.classList.add('open');
      dataRow.classList.add('row-expanded');
      if (chevron) chevron.classList.add('rotated');
      if (expandBtn) expandBtn.setAttribute('aria-expanded', 'true');
      expandedPlanKey = key;
    }
  }

  // ---- Detail panel HTML ----
  function buildDetailPanel(plan) {
    var latestYear = YEARS[YEARS.length - 1];
    var empKey = 'emp_' + latestYear;
    var hsaKey = 'hsa_' + latestYear;

    // Section 1: Yearly breakdown
    var yearlyRows = YEARS.map(function (yr) {
      var ded = plan['ded_' + yr];
      var oopm = plan['oopm_' + yr];
      var hsa = plan['hsa_' + yr];
      return '<tr>' +
        '<td>' + yr + '</td>' +
        '<td>' + (ded != null ? '$' + fmtWhole(ded) : '<span class="dash">—</span>') + '</td>' +
        '<td>' + (oopm != null ? '$' + fmtWhole(oopm) : '<span class="dash">—</span>') + '</td>' +
        '<td class="' + (hsa != null && hsa > 0 ? 'hsa-val' : 'dash') + '">' +
          (hsa != null && hsa > 0 ? '$' + fmtWhole(hsa) : '—') +
        '</td>' +
        '</tr>';
    }).join('');

    var sectionYearly = '<div class="detail-section">' +
      '<div class="detail-section-title">Benefits by Year</div>' +
      '<table class="detail-mini-table">' +
        '<thead><tr>' +
          '<th>Year</th>' +
          '<th>Deductible</th>' +
          '<th>OOPM</th>' +
          '<th>HSA/HRA</th>' +
        '</tr></thead>' +
        '<tbody>' + yearlyRows + '</tbody>' +
      '</table>' +
    '</div>';

    // Section 2: Effective Annual Cost breakdown
    var emp = plan[empKey];
    var hsa = plan[hsaKey] || 0;
    var annualPrem = emp != null ? emp * 26 : null;
    var effCost = annualPrem != null ? annualPrem - hsa : null;

    var costRows = '';
    if (annualPrem != null) {
      costRows +=
        '<div class="detail-cost-row">' +
          '<span class="detail-cost-label">Biweekly Premium (' + latestYear + ')</span>' +
          '<span class="detail-cost-value">' + (emp != null ? '$' + fmtNum(emp) : '—') + '</span>' +
        '</div>' +
        '<div class="detail-cost-row">' +
          '<span class="detail-cost-label">× 26 pay periods</span>' +
          '<span class="detail-cost-value">$' + fmtWhole(annualPrem) + '</span>' +
        '</div>';
      if (hsa > 0) {
        costRows +=
          '<div class="detail-cost-row">' +
            '<span class="detail-cost-label">− HSA/HRA Passthrough</span>' +
            '<span class="detail-cost-value hsa-deduct">−$' + fmtWhole(hsa) + '</span>' +
          '</div>';
      }
      costRows += '<div class="detail-cost-divider"></div>' +
        '<div class="detail-cost-row">' +
          '<span class="detail-cost-label" style="font-weight:600;color:var(--text-primary)">Eff. Annual Cost</span>' +
          '<span class="detail-cost-value total-cost">$' + fmtWhole(effCost) + '</span>' +
        '</div>';
    } else {
      costRows = '<div class="detail-cost-row"><span class="detail-cost-label">No data for ' + latestYear + '</span></div>';
    }

    var sectionCost = '<div class="detail-section">' +
      '<div class="detail-section-title">Eff. Annual Cost (' + latestYear + ')</div>' +
      costRows +
    '</div>';

    // Section 3: Plan details + Brochure
    var brochureHtml = '';
    var requestedYear = plan.brochure_requested_year || latestYear;
    if (plan.brochure_url && plan.brochure_year === requestedYear) {
      var brochureYear = plan.brochure_year;
      var brochureLabel = 'View ' + brochureYear + ' Plan Brochure';
      brochureHtml = '<a href="' + escHtml(plan.brochure_url) + '" target="_blank" rel="noopener noreferrer">' +
        escHtml(brochureLabel) +
        '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" style="flex-shrink:0"><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/><polyline points="15 3 21 3 21 9"/><line x1="10" y1="14" x2="21" y2="3"/></svg>' +
      '</a>';
    } else {
      brochureHtml = '<p class="detail-brochure-note">' + escHtml(requestedYear) +
        ' brochure link not verified.</p>';
    }

    var planTypeBadge = getPlanTypeBadge(plan.plan_type);
    var planStructBadge = getPlanStructureBadge(plan.plan_structure);
    var sectionInfo = '<div class="detail-section">' +
      '<div class="detail-section-title">Plan Details</div>' +
      '<div class="detail-cost-row">' +
        '<span class="detail-cost-label">Plan Code</span>' +
        '<span class="detail-cost-value">' + escHtml(plan.plan_code) + '</span>' +
      '</div>' +
      '<div class="detail-cost-row">' +
        '<span class="detail-cost-label">Option</span>' +
        '<span class="detail-cost-value">' + escHtml(plan.option) + '</span>' +
      '</div>' +
      '<div class="detail-cost-row">' +
        '<span class="detail-cost-label">Plan Type</span>' +
        '<span class="detail-cost-value">' + (plan.plan_type ? planTypeBadge : '—') + '</span>' +
      '</div>' +
      '<div class="detail-cost-row">' +
        '<span class="detail-cost-label">Structure</span>' +
        '<span class="detail-cost-value">' + (plan.plan_structure ? planStructBadge : '—') + '</span>' +
      '</div>' +
      getNoticeNotes(plan) +
      (brochureHtml ? '<div class="detail-brochure">' + brochureHtml + '</div>' : '') +
    '</div>';

    return '<div class="detail-panel-inner">' +
      sectionYearly +
      sectionCost +
      sectionInfo +
    '</div>';
  }

  // ---- Plan type badge ----
  function getPlanTypeBadge(planType) {
    if (!planType) return '';
    var cls = 'badge-standard';
    if (planType === 'Traditional') cls = 'badge-standard';
    else if (planType === 'HDHP') cls = 'badge-hdhp';
    else if (planType === 'CDHP') cls = 'badge-cdhp';
    return '<span class="plan-type-badge ' + cls + '">' + escHtml(planType) + '</span>';
  }

  // ---- Availability / eligibility notices ----
  function partialCounties(plan) {
    var k = plan.plan_code + '|' + plan.option;
    return Object.prototype.hasOwnProperty.call(currentPartial, k) ? currentPartial[k] : null;
  }

  function getNoticeBadges(plan) {
    var html = '';
    var counties = partialCounties(plan);
    if (counties !== null) {
      html += '<span class="plan-structure-badge badge-notice" title="' +
        escHtml('Offered in only part of this ZIP code' + (counties ? ' (' + counties + ')' : '') +
        '. Check the brochure to confirm your address is in the service area.') + '">Part of ZIP</span>';
    }
    if (plan.eligibility_restricted) {
      html += '<span class="plan-structure-badge badge-notice" title="' + escHtml(plan.eligibility_note || '') +
        '">Restricted</span>';
    }
    return html;
  }

  function getNoticeNotes(plan) {
    var html = '';
    var counties = partialCounties(plan);
    if (counties !== null) {
      html += '<p class="detail-brochure-note detail-notice">Offered in only part of this ZIP code' +
        (counties ? ' (' + escHtml(counties) + ')' : '') +
        '. Check the plan brochure to confirm your address is in its service area.</p>';
    }
    if (plan.eligibility_note) {
      html += '<p class="detail-brochure-note detail-notice">' + escHtml(plan.eligibility_note) + '</p>';
    }
    return html;
  }

  // ---- Plan structure badge ----
  function getPlanStructureBadge(structure) {
    if (!structure) return '';
    var labels = { 'PPO': 'PPO', 'HMO': 'HMO', 'HMO/POS': 'HMO/POS', 'EPO': 'EPO' };
    var classMap = { 'PPO': 'badge-ppo', 'HMO': 'badge-hmo', 'HMO/POS': 'badge-hmopos', 'EPO': 'badge-epo' };
    var cls = classMap[structure] || 'badge-ppo';
    return '<span class="plan-structure-badge ' + cls + '">' + (labels[structure] || escHtml(structure)) + '</span>';
  }

  // ---- Compare ----
  function toggleCompare(plan, checkbox) {
    var key = planKey(plan);
    var idx = comparePlans.findIndex(function (p) { return planKey(p) === key; });

    if (idx !== -1) {
      // Remove
      comparePlans.splice(idx, 1);
    } else {
      // Add (enforce max 3)
      if (comparePlans.length >= 3) {
        checkbox.checked = false;
        return;
      }
      comparePlans.push(plan);
    }

    updateCompareBar();
    // Re-render to update disabled states on other checkboxes
    var hadFocus = document.activeElement === checkbox;
    renderTableBody();
    // Keep keyboard focus on the same plan's checkbox after the re-render
    if (hadFocus) {
      var again = $tableBody.querySelector('tr[data-plan-key="' + CSS.escape(key) + '"] .td-compare input');
      if (again) again.focus();
    }
  }

  function resetCompare() {
    comparePlans = [];
    updateCompareBar(); // hide the "N plans selected" bar once the selection is cleared
  }

  function updateCompareBar() {
    var count = comparePlans.length;
    if (count >= 1) {
      // "N of 3": up to three plans; Compare needs at least two
      $compareBarCount.textContent = count + ' of 3 selected';
      $compareBarBtn.title = count < 2 ? 'Select at least 2 plans to compare' : '';
      $compareBarBtn.disabled = count < 2;
      $compareBar.classList.add('visible');
      $compareBar.removeAttribute('inert');
      document.body.classList.add('has-compare-bar');
    } else {
      $compareBar.classList.remove('visible');
      $compareBar.setAttribute('inert', '');
      document.body.classList.remove('has-compare-bar');
    }
  }

  // ---- Compare Modal — Table Layout ----
  function openCompareModal() {
    if (comparePlans.length < 2) return;
    $compareModalBody.innerHTML = '';

    var table = buildCompareTable(comparePlans);
    $compareModalBody.appendChild(table);
    $compareModalBody.appendChild(buildCompareNote());
    // What is being compared: where, which enrollment type, which plan year
    var sub = document.getElementById('compareModalSub');
    if (sub) {
      var st = ZIP_STATE[currentZip];
      sub.textContent = 'ZIP ' + currentZip + (st ? ', ' + st : '') + ' · ' + enrollment + ' enrollment · ' +
        YEARS[YEARS.length - 1] + ' plan year';
    }
    // Column count drives the equal-width plan columns and the modal width (style.css)
    $compareOverlay.querySelector('.compare-modal').style.setProperty('--n', comparePlans.length);

    lastFocusBeforeModal = document.activeElement;
    $compareOverlay.classList.add('open');
    document.body.style.overflow = 'hidden';
    $compareModalBody.scrollLeft = 0;
    $compareModalBody.scrollTop = 0;
    $compareModalClose.focus();

    // Check overflow after render
    setTimeout(updateCompareModalOverflow, 50);
  }

  function closeCompareModal() {
    if (!$compareOverlay.classList.contains('open')) return;
    $compareOverlay.classList.remove('open');
    document.body.style.overflow = '';
    // Return focus to where the user was (the Compare button, if it is still shown)
    var back = $compareBar.classList.contains('visible') ? $compareBarBtn : lastFocusBeforeModal;
    if (back && document.contains(back)) back.focus();
  }

  // Keep Tab / Shift+Tab inside the open comparison dialog
  function trapCompareFocus(e) {
    if (e.key !== 'Tab' || !$compareOverlay.classList.contains('open')) return;
    var f = Array.prototype.filter.call(
      $compareOverlay.querySelectorAll('a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'),
      function (el) { return el.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (e.shiftKey && (document.activeElement === first || !$compareOverlay.contains(document.activeElement))) {
      e.preventDefault(); last.focus();
    } else if (!e.shiftKey && (document.activeElement === last || !$compareOverlay.contains(document.activeElement))) {
      e.preventDefault(); first.focus();
    }
  }

  /**
   * Build a proper comparison TABLE so all rows align regardless of plan name length.
   * Structure:
   *   <thead>
   *     <tr class="compare-thead-names">  — plan names as column headers
   *   <tbody>
   *     rows: Option, Plan Type, Structure, [section] Premiums, [year rows], [section] Benefits, Deductible, OOPM, HSA/HRA
   *   <tfoot>
   *     row: Eff. Annual Cost
   */
  function buildCompareTable(plans) {
    var latestYear = YEARS[YEARS.length - 1];
    var effCostCol = getColumns().find(function (c) { return c.key === '_effcost'; });

    // --- Compute effective costs for best-value highlighting ---
    var effCosts = plans.map(function (p) {
      return effCostCol ? getEffectiveAnnualCost(p, effCostCol) : null;
    });
    var minEffCost = null;
    effCosts.forEach(function (c) {
      if (c != null && (minEffCost === null || c < minEffCost)) minEffCost = c;
    });
    // "Lowest" only means something when at least two plans have a value to compare
    if (effCosts.filter(function (c) { return c != null; }).length < 2) minEffCost = null;

    // Premium values per year for best-value highlighting
    var premBestByYear = {}; // year -> min value
    YEARS.forEach(function (yr) {
      var key = 'emp_' + yr; // always use employee cost in compare
      var vals = plans.map(function (p) { return p[key]; }).filter(function (v) { return v != null; });
      if (vals.length > 1) premBestByYear[yr] = Math.min.apply(null, vals);
    });

    // --- Build table ---
    var table = document.createElement('table');
    table.className = 'compare-table';
    table.setAttribute('aria-label', 'Comparison of ' + plans.length + ' plans');

    // Fixed table layout: the label column has a set width and the plan columns share the
    // rest equally, whatever the length of the plan names (style.css: .compare-table)
    var colgroup = document.createElement('colgroup');
    var colLabel = document.createElement('col');
    colLabel.className = 'compare-col-label';
    colgroup.appendChild(colLabel);
    plans.forEach(function () {
      var c = document.createElement('col');
      c.className = 'compare-col-plan';
      colgroup.appendChild(c);
    });
    table.appendChild(colgroup);

    // === THEAD: plan name row ===
    var thead = document.createElement('thead');
    var trNames = document.createElement('tr');
    trNames.className = 'compare-thead-names';

    // Label column spacer
    var thLabel = document.createElement('th');
    thLabel.className = 'compare-th-label';
    thLabel.setAttribute('scope', 'col');
    thLabel.innerHTML = '<span class="visually-hidden">Plan</span>';
    trNames.appendChild(thLabel);

    // One column per plan
    plans.forEach(function (plan) {
      var th = document.createElement('th');
      th.setAttribute('scope', 'col');
      th.innerHTML =
        '<div class="compare-th-plan-name">' + escHtml(plan.plan_name) + '</div>' +
        '<div class="compare-th-plan-meta">' +
          '<span class="compare-th-option">' + escHtml(plan.option) + ' · Code ' + escHtml(plan.plan_code) + '</span>' +
          getNoticeBadges(plan) +
        '</div>';
      trNames.appendChild(th);
    });

    thead.appendChild(trNames);
    table.appendChild(thead);

    // === TBODY ===
    var tbody = document.createElement('tbody');

    // -- Row helper --
    function makeRow(labelText, values, opts) {
      // values: array of {html, isBest, extraClass}
      var tr = document.createElement('tr');

      var tdLabel = document.createElement('th');
      tdLabel.className = 'compare-td-label';
      tdLabel.setAttribute('scope', 'row');
      tdLabel.textContent = labelText;
      tr.appendChild(tdLabel);

      values.forEach(function (v) {
        var td = document.createElement('td');
        td.className = 'compare-td-value' + (v.extraClass ? ' ' + v.extraClass : '') + (v.isBest ? ' best-value' : '');
        td.innerHTML = v.html + (v.isBest ? LOWEST_TAG : '');
        tr.appendChild(td);
      });
      return tr;
    }

    // -- Section divider helper --
    function makeSection(labelText) {
      var tr = document.createElement('tr');
      tr.className = 'compare-section-row';
      var td = document.createElement('td');
      td.colSpan = plans.length + 1;
      var span = document.createElement('span');
      span.className = 'compare-section-label';
      span.textContent = labelText;
      td.appendChild(span);
      tr.appendChild(td);
      return tr;
    }

    // -- Plan Type row --
    tbody.appendChild(makeRow('Plan Type', plans.map(function (p) {
      return { html: getPlanTypeBadge(p.plan_type) || '<span style="color:var(--text-muted)">—</span>', isBest: false };
    })));

    // -- Structure row --
    tbody.appendChild(makeRow('Structure', plans.map(function (p) {
      return { html: getPlanStructureBadge(p.plan_structure) || '<span style="color:var(--text-muted)">—</span>', isBest: false };
    })));

    // -- Official brochure row (only verified links for the plan year shown) --
    tbody.appendChild(makeRow('Brochure', plans.map(function (p) {
      var ok = p.brochure_url && p.brochure_year === (p.brochure_requested_year || latestYear);
      return {
        html: ok
          ? '<a href="' + escHtml(p.brochure_url) + '" target="_blank" rel="noopener noreferrer" aria-label="' +
            escHtml(p.plan_name + ' ' + p.option + ' ' + p.brochure_year + ' brochure (opens in a new tab)') + '">' +
            escHtml(p.brochure_year + ' brochure') + '</a>'
          : '<span style="color:var(--text-muted)">Not verified</span>',
        isBest: false,
        extraClass: 'compare-td-link'
      };
    })));

    // -- Premiums section --
    tbody.appendChild(makeSection('Employee Premiums · Biweekly'));

    YEARS.forEach(function (yr) {
      var key = 'emp_' + yr;
      var best = premBestByYear[yr];
      tbody.appendChild(makeRow(yr + '', plans.map(function (p) {
        var v = p[key];
        var isBest = (v != null && best != null && v === best && plans.length > 1);
        return {
          html: v != null ? '$' + fmtNum(v) : '<span style="color:var(--text-muted)">—</span>',
          isBest: isBest,
          extraClass: v == null ? 'muted' : ''
        };
      })));
    });

    // -- Benefits section --
    tbody.appendChild(makeSection('Benefits (' + latestYear + ')'));

    // Deductible
    tbody.appendChild(makeRow('Deductible', plans.map(function (p) {
      var v = p['ded_' + latestYear];
      return {
        html: v != null ? '$' + fmtWhole(v) : '<span style="color:var(--text-muted)">—</span>',
        isBest: false,
        extraClass: v == null ? 'muted' : ''
      };
    })));

    // Out-of-Pocket Max
    tbody.appendChild(makeRow('Out-of-Pocket Max', plans.map(function (p) {
      var v = p['oopm_' + latestYear];
      return {
        html: v != null ? '$' + fmtWhole(v) : '<span style="color:var(--text-muted)">—</span>',
        isBest: false,
        extraClass: v == null ? 'muted' : ''
      };
    })));

    // HSA/HRA
    tbody.appendChild(makeRow('HSA/HRA', plans.map(function (p) {
      var v = p['hsa_' + latestYear];
      var hasHsa = v != null && v > 0;
      return {
        html: hasHsa ? '$' + fmtWhole(v) : '<span style="color:var(--text-muted)">—</span>',
        isBest: false,
        extraClass: hasHsa ? 'hsa-val' : 'muted'
      };
    })));

    table.appendChild(tbody);

    // === TFOOT: Effective Annual Cost ===
    var tfoot = document.createElement('tfoot');
    var trFoot = document.createElement('tr');

    var tdFootLabel = document.createElement('th');
    tdFootLabel.className = 'compare-td-label';
    tdFootLabel.setAttribute('scope', 'row');
    tdFootLabel.textContent = 'Eff. Annual Cost';
    trFoot.appendChild(tdFootLabel);

    plans.forEach(function (plan, i) {
      var cost = effCostCol ? getEffectiveAnnualCost(plan, effCostCol) : null;
      var isBest = cost != null && minEffCost != null && cost === minEffCost && plans.length > 1;
      var td = document.createElement('td');
      td.className = 'compare-td-value' + (isBest ? ' best-value' : '');
      td.innerHTML = cost != null
        ? '$' + fmtWhole(cost) + (isBest ? LOWEST_TAG : '')
        : '<span style="color:var(--text-muted)">—</span>';
      trFoot.appendChild(td);
    });

    tfoot.appendChild(trFoot);
    table.appendChild(tfoot);

    return table;
  }

  // Shown under a value that is the lowest of the plans compared
  var LOWEST_TAG = '<span class="compare-lowest">Lowest</span>';

  // Notes under the comparison: what the figures are, and what they leave out
  function buildCompareNote() {
    var latestYear = YEARS[YEARS.length - 1];
    var p = document.createElement('p');
    p.className = 'compare-note';
    p.textContent =
      'Premiums are the biweekly employee share for active non-Postal employees, ' + enrollment + ' enrollment' +
      (premiumType === 'total' ? ' (the comparison always shows the employee share, not the total premium)' : '') +
      '. "Lowest" marks the lowest figure among these plans. Effective Annual Cost = ' + latestYear +
      ' biweekly premium × 26 − HSA/HRA passthrough; it leaves out deductibles, copays and coinsurance. ' +
      'Missing values are shown as —. The plan brochure governs benefits and coverage.';
    return p;
  }

  // ---- Formatters ----
  function fmtNum(n) {
    return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function fmtWhole(n) {
    return Math.round(n).toLocaleString('en-US');
  }

  function fmtPctSigned(n) {
    var sign = n > 0 ? '+' : '';
    return sign + n.toFixed(1) + '%';
  }

  function escHtml(s) {
    if (s == null) return '';
    var d = document.createElement('div');
    d.textContent = s;
    return d.innerHTML;
  }

})();
