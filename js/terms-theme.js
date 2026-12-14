/* Seasonal colours for the standalone Terms page; mirrors early.js date and test overrides. */
(function () {
  'use strict';

  var active = false;
  try {
    var params = new URLSearchParams(window.location.search);
    var forced = params.get('xmas');
    if (forced === '1' || forced === '0') sessionStorage.setItem('xmas', forced);

    var dateOverride = params.get('xmasdate');
    if (dateOverride === 'off') sessionStorage.removeItem('xmasdate');
    else if (dateOverride && !Number.isNaN(Date.parse(dateOverride))) {
      sessionStorage.setItem('xmasdate', dateOverride);
    }

    var savedDate = sessionStorage.getItem('xmasdate');
    var savedOverride = sessionStorage.getItem('xmas');
    var now = new Date(savedDate || Date.now());
    active = savedDate ? true : savedOverride === '1' ? true : savedOverride === '0' ? false :
      now.getMonth() === 11 || (now.getMonth() === 0 && now.getDate() === 1);
  } catch (error) {
    var today = new Date();
    active = today.getMonth() === 11 || (today.getMonth() === 0 && today.getDate() === 1);
  }

  if (!active) return;
  document.documentElement.classList.add('xmas');
  var stylesheet = document.createElement('link');
  stylesheet.rel = 'stylesheet';
  stylesheet.href = 'xmas.css';
  document.head.appendChild(stylesheet);
})();
