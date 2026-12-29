(function () {
  'use strict';

  var config = window.BAKLAVA_CONFIG || {};

  function cleanUrl(value) {
    return typeof value === 'string' ? value.trim() : '';
  }

  // Download buttons: active only when a URL is configured.
  document.querySelectorAll('[data-download]').forEach(function (button) {
    var key = button.getAttribute('data-download');
    var url = cleanUrl(config[key + 'Url']);
    var status = document.querySelector('[data-status="' + key + '"]');
    var note = document.querySelector('[data-note="' + key + '"]');

    if (!url) {
      button.removeAttribute('href');
      button.setAttribute('role', 'link');
      button.setAttribute('aria-disabled', 'true');
      button.setAttribute('tabindex', '-1');
      button.classList.add('is-pending');
      return;
    }

    button.setAttribute('href', url);
    button.setAttribute('target', '_blank');
    button.setAttribute('rel', 'noopener');
    button.removeAttribute('role');
    button.removeAttribute('aria-disabled');
    button.removeAttribute('tabindex');
    button.classList.remove('is-pending');
    if (status) {
      status.textContent = 'Hazır';
      status.classList.add('is-ready');
    }
    if (note) {
      note.textContent = key === 'ios'
        ? 'Safari\'de açılır; Paylaş menüsünden Ana Ekrana Ekle.'
        : 'Bağlantı yeni sekmede açılır.';
    }
  });

  // Optional web link.
  var webLink = document.querySelector('[data-web-link]');
  var webUrl = cleanUrl(config.webUrl);
  if (webLink && webUrl) {
    webLink.setAttribute('href', webUrl);
    webLink.hidden = false;
  }

  // Mobile menu.
  var toggle = document.querySelector('[data-menu-toggle]');
  var nav = document.querySelector('[data-nav]');
  if (toggle && nav) {
    var closeMenu = function () {
      nav.classList.remove('is-open');
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-label', 'Menüyü aç');
    };

    toggle.addEventListener('click', function () {
      var open = nav.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', String(open));
      toggle.setAttribute('aria-label', open ? 'Menüyü kapat' : 'Menüyü aç');
    });

    nav.querySelectorAll('a').forEach(function (link) {
      link.addEventListener('click', closeMenu);
    });

    document.addEventListener('pointerdown', function (event) {
      if (!nav.classList.contains('is-open')) return;
      if (nav.contains(event.target) || toggle.contains(event.target)) return;
      closeMenu();
    });

    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && nav.classList.contains('is-open')) {
        closeMenu();
        toggle.focus();
      }
    });

    window.addEventListener('resize', function () {
      if (window.innerWidth > 860) closeMenu();
    }, { passive: true });
  }

  // Header shadow on scroll.
  var header = document.querySelector('[data-header]');
  if (header) {
    var onScroll = function () {
      header.classList.toggle('is-scrolled', window.scrollY > 12);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
  }

  // Footer year.
  document.querySelectorAll('[data-year]').forEach(function (el) {
    el.textContent = String(new Date().getFullYear());
  });

  // Reveal sections on scroll unless reduced motion is requested.
  // The .js class is added only here, so content stays visible if scripts fail or are blocked.
  document.documentElement.classList.add('js');
  var reducedMotion = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  var revealItems = document.querySelectorAll('.reveal');
  if (reducedMotion || !('IntersectionObserver' in window)) {
    revealItems.forEach(function (item) { item.classList.add('is-visible'); });
  } else {
    try {
      var observer = new IntersectionObserver(function (entries) {
        entries.forEach(function (entry) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            observer.unobserve(entry.target);
          }
        });
      }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
      revealItems.forEach(function (item) { observer.observe(item); });
    } catch (error) {
      revealItems.forEach(function (item) { item.classList.add('is-visible'); });
    }
  }
})();
