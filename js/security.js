/* SkyLab security page language switch. Uses the shared site preference key: "lang". */
(function () {
  'use strict';

  function savedLanguage() {
    try {
      const stored = window.localStorage.getItem('lang');
      return stored === 'pt' || stored === '"pt"' ? 'pt' : 'en';
    } catch (error) {
      return 'en';
    }
  }

  function render(language) {
    document.querySelectorAll('.terms-content[data-language]').forEach(function (block) {
      block.hidden = block.dataset.language !== language;
    });
    document.querySelectorAll('[data-pv-lang]').forEach(function (button) {
      button.setAttribute('aria-pressed', String(button.dataset.pvLang === language));
    });
    document.querySelectorAll('[data-en][data-pt]').forEach(function (node) {
      node.textContent = node.getAttribute('data-' + language);
    });
    document.documentElement.lang = language;
    document.title = language === 'pt' ? 'SkyLab — Política de Segurança' : 'SkyLab — Security Policy';
  }

  document.addEventListener('click', function (event) {
    const button = event.target.closest && event.target.closest('[data-pv-lang]');
    if (!button) return;
    render(button.dataset.pvLang);
    try {
      window.localStorage.setItem('lang', JSON.stringify(button.dataset.pvLang));
    } catch (error) {
      /* The page still works when storage is blocked. */
    }
  });

  render(savedLanguage());
})();

/* "It takes something more than intelligence to act intelligently."
   — Fyodor Dostoevsky, Crime and Punishment (trans. Constance Garnett) */