/* SkyLab Terms language switch. Uses the shared site preference key: "lang". */
(function () {
  'use strict';

  var STORAGE_KEY = 'lang';
  var root = document.documentElement;
  var blocks = Array.prototype.slice.call(document.querySelectorAll('.terms-content[data-language]'));
  var controls = Array.prototype.slice.call(document.querySelectorAll('[data-pv-lang]'));
  var translatedNodes = Array.prototype.slice.call(document.querySelectorAll('[data-en][data-pt]'));
  var translatedLabels = Array.prototype.slice.call(document.querySelectorAll('[data-en-aria][data-pt-aria]'));
  var description = document.querySelector('meta[name="description"]');
  var copy = {
    en: {
      title: 'SkyLab — Terms of Service',
      description: 'Terms governing access to and use of the SkyLab weather service, accounts, and Photo of the Day features.'
    },
    pt: {
      title: 'SkyLab — Termos de Serviço',
      description: 'Termos que regulam o acesso e a utilização do serviço meteorológico SkyLab, das contas e das funcionalidades da Foto do Dia.'
    }
  };

  function savedLanguage() {
    try {
      var stored = window.localStorage.getItem(STORAGE_KEY);
      var value;
      try {
        value = JSON.parse(stored);
      } catch (error) {
        value = stored;
      }
      return value === 'pt' || value === 'en' ? value : 'en';
    } catch (error) {
      return 'en';
    }
  }

  function persistLanguage(language) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(language));
    } catch (error) {
      // The page remains usable when storage is unavailable or blocked.
    }
  }

  function renderLanguage(language, persist) {
    var selected = language === 'pt' ? 'pt' : 'en';

    blocks.forEach(function (block) {
      block.hidden = block.dataset.language !== selected;
    });
    controls.forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.pvLang === selected));
    });
    translatedNodes.forEach(function (node) {
      node.textContent = node.getAttribute('data-' + selected);
    });
    translatedLabels.forEach(function (node) {
      node.setAttribute('aria-label', node.getAttribute('data-' + selected + '-aria'));
    });

    root.lang = selected;
    document.title = copy[selected].title;
    if (description) description.setAttribute('content', copy[selected].description);
    if (persist) persistLanguage(selected);
  }

  var initialLanguage = window.location.hash === '#terms-pt' ? 'pt' : savedLanguage();
  renderLanguage(initialLanguage, false);
  if (window.location.hash === '#terms-pt') {
    window.requestAnimationFrame(function () {
      var target = document.getElementById('terms-pt');
      if (target) target.scrollIntoView();
    });
  }

  document.addEventListener('click', function (event) {
    var button = event.target.closest && event.target.closest('[data-pv-lang]');
    if (!button || !controls.includes(button)) return;
    renderLanguage(button.dataset.pvLang, true);
  });
})();
