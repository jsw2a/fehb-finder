/* FEHB Finder GitHub Pages demonstration: sample ZIP buttons and a "not in this demo" hint.
   Works through the app's own search box and button; app.js is unchanged. */
(function () {
  'use strict';
  var FULL_SITE = 'https://www.fehbfinder.com/';
  var input = document.getElementById('zipInput');
  var button = document.getElementById('searchBtn');
  var error = document.getElementById('zipError');

  // Sample ZIP buttons: run the normal search (from the landing page or the results page).
  document.addEventListener('click', function (e) {
    var b = e.target.closest ? e.target.closest('.demo-zip') : null;
    if (!b || !input || !button) return;
    var more = b.closest('details');
    if (more) more.open = false;
    input.value = b.getAttribute('data-zip');
    button.click();
    window.scrollTo(0, 0);
  });

  // When a ZIP code is not in the demo, say so and link to the full site.
  if (error) {
    var hint = document.createElement('p');
    hint.className = 'demo-notfound';
    hint.hidden = true;
    hint.innerHTML = 'This demonstration includes 27 sample ZIP codes (see the list above). ' +
      'The full site at <a href="' + FULL_SITE + '">www.fehbfinder.com</a> covers 43,055 ZIP codes.';
    error.insertAdjacentElement('afterend', hint);
    new MutationObserver(function () {
      hint.hidden = !/not found/i.test(error.textContent || '');
    }).observe(error, { childList: true, characterData: true, subtree: true });
  }
})();
