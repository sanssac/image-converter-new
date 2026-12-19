import { initStickyHeader } from './modules/sticky-header.js?v=20261219';
import { initAccordions } from './modules/accordion.js?v=20261219';
import { initConsent } from './modules/consent.js?v=20261219';
import { initConverter } from './modules/converter.js?v=20261219';
import { initSearch } from './modules/search.js?v=20261219';
import { getLang, i18nStrings } from './modules/i18n.js?v=20261219';

// ── Vercel Web Analytics Bootstrapper ────────────────
window.va =
  window.va ||
  function () {
    (window.vaq = window.vaq || []).push(arguments);
  };

// ── Global Error Logging ─────────────────────────────
window.addEventListener('unhandledrejection', (event) => {
  console.error('Unhandled rejection:', event.reason);
});

window.addEventListener('error', (event) => {
  if (event.message === 'ResizeObserver loop limit exceeded') return;
  console.error('Global error:', event.error || event.message);
});

// ── Dark Mode Safeguard ──────────────────────────────
try {
  if (localStorage.getItem('theme')) {
    localStorage.removeItem('theme');
  }
} catch {}
if (document.documentElement) document.documentElement.dataset.theme = 'dark';
if (document.body) document.body.dataset.theme = 'dark';

// ── PWA Service Worker ───────────────────────────────
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch((err) => {
      console.warn('SW registration failed:', err);
    });
  });
}

function getVisibleFocusableElements(container) {
  const candidates = container.querySelectorAll(
    'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])'
  );
  return Array.from(candidates).filter((el) => {
    if (el.disabled || el.hasAttribute('disabled')) return false;
    if (el.closest('[inert]') || el.closest('[aria-hidden="true"]')) return false;
    return el.getClientRects().length > 0;
  });
}

function initApp() {
  if (document.documentElement.dataset.appInit === '1') return;
  document.documentElement.dataset.appInit = '1';

  if (document.body) document.body.dataset.theme = 'dark';

  // Initialize core modular features
  initConsent();
  initStickyHeader();
  initAccordions();
  initConverter();
  initSearch();

  // ── Navigation & Tools Mega Menu ───────────────────
  const megaWrapper = document.querySelector('.mega-menu-wrapper');
  const megaDropdown = document.querySelector('.mega-dropdown');
  if (megaWrapper && megaDropdown) {
    const megaBtn = megaWrapper.querySelector('.mega-btn');
    if (megaBtn) {
      megaBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const isExpanded = megaBtn.getAttribute('aria-expanded') === 'true';
        megaBtn.setAttribute('aria-expanded', String(!isExpanded));
        megaDropdown.classList.toggle('open');
      });

      document.addEventListener('keydown', (e) => {
        if (e.key === 'Escape' && megaDropdown.classList.contains('open')) {
          megaBtn.setAttribute('aria-expanded', 'false');
          megaDropdown.classList.remove('open');
          megaBtn.focus();
        }
      });

      document.addEventListener('click', (e) => {
        if (!megaWrapper.contains(e.target) && !megaDropdown.contains(e.target)) {
          megaBtn.setAttribute('aria-expanded', 'false');
          megaDropdown.classList.remove('open');
        }
      });
    }
  }

  // ── Language Switcher Component ────────────────────
  const langSwitcher = document.querySelector('.lang-switcher');
  if (langSwitcher) {
    const langBtn = langSwitcher.querySelector('.lang-btn');
    const langMenu = langSwitcher.querySelector('.lang-menu');
    if (langBtn && langMenu) {
      langBtn.addEventListener('click', (e) => {
        e.preventDefault();
        e.stopPropagation();
        const isExpanded = langBtn.getAttribute('aria-expanded') === 'true';
        langBtn.setAttribute('aria-expanded', String(!isExpanded));
        langMenu.classList.toggle('open');
      });

      langSwitcher.addEventListener('keydown', (e) => {
        if (e.key === 'Escape') {
          langBtn.setAttribute('aria-expanded', 'false');
          langMenu.classList.remove('open');
          langBtn.focus();
        }
      });

      document.addEventListener('click', (e) => {
        if (!langSwitcher.contains(e.target)) {
          langBtn.setAttribute('aria-expanded', 'false');
          langMenu.classList.remove('open');
        }
      });
    }
  }

  // ── Active Nav Link Highlight ──────────────────────
  const currentPath = window.location.pathname.replace(/\/$/, '') || '/';
  document.querySelectorAll('header nav a').forEach((link) => {
    try {
      const linkPath = new URL(link.href, window.location.origin).pathname.replace(/\/$/, '') || '/';
      if (linkPath === currentPath) link.classList.add('nav-active');
    } catch {}
  });

  // ── Mobile Slide-Out Drawer & Accessibility ────────
  const hamburgerToggle = document.querySelector('.hamburger-toggle');
  const mobileDrawer = document.getElementById('mobileDrawer');
  const drawerBackdrop = document.querySelector('.drawer-backdrop');
  const drawerClose = document.querySelector('.drawer-close');

  if (hamburgerToggle && mobileDrawer && drawerBackdrop) {
    if (!mobileDrawer.classList.contains('open')) {
      mobileDrawer.inert = true;
      mobileDrawer.setAttribute('aria-hidden', 'true');
    }

    const openDrawer = () => {
      mobileDrawer.inert = false;
      mobileDrawer.removeAttribute('inert');
      mobileDrawer.setAttribute('aria-hidden', 'false');
      mobileDrawer.classList.add('open');
      drawerBackdrop.classList.add('open');
      hamburgerToggle.setAttribute('aria-expanded', 'true');
      document.body.style.overflow = 'hidden';
      void mobileDrawer.offsetWidth;

      const targetFocus = drawerClose || getVisibleFocusableElements(mobileDrawer)[0];
      if (targetFocus && typeof targetFocus.focus === 'function') {
        targetFocus.focus();
        if (document.activeElement !== targetFocus) {
          requestAnimationFrame(() => {
            if (mobileDrawer.classList.contains('open')) targetFocus.focus();
          });
        }
      }
    };

    const closeDrawer = () => {
      mobileDrawer.inert = true;
      mobileDrawer.setAttribute('aria-hidden', 'true');
      mobileDrawer.classList.remove('open');
      drawerBackdrop.classList.remove('open');
      hamburgerToggle.setAttribute('aria-expanded', 'false');
      document.body.style.overflow = '';
      hamburgerToggle.focus();
    };

    mobileDrawer.addEventListener('keydown', (e) => {
      if (e.key !== 'Tab' || !mobileDrawer.classList.contains('open')) return;
      const focusable = getVisibleFocusableElements(mobileDrawer);
      if (!focusable.length) return;
      const firstEl = focusable[0];
      const lastEl = focusable[focusable.length - 1];

      if (e.shiftKey) {
        if (document.activeElement === firstEl || !mobileDrawer.contains(document.activeElement)) {
          e.preventDefault();
          lastEl.focus();
        }
      } else if (document.activeElement === lastEl || !mobileDrawer.contains(document.activeElement)) {
        e.preventDefault();
        firstEl.focus();
      }
    });

    hamburgerToggle.addEventListener('click', (e) => {
      e.stopPropagation();
      if (mobileDrawer.classList.contains('open')) {
        closeDrawer();
      } else {
        openDrawer();
      }
    });

    if (drawerClose) {
      drawerClose.addEventListener('click', closeDrawer);
    }

    drawerBackdrop.addEventListener('click', closeDrawer);

    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && mobileDrawer.classList.contains('open')) {
        e.stopPropagation();
        closeDrawer();
      }
    });
  }

  // ── Idempotent Header Capsule Fallback (if missing in HTML) ──
  const headerEl = document.querySelector('header');
  const headerRight = document.querySelector('header .header-right');
  if (headerEl && headerRight && !document.querySelector('.header-features-capsule')) {
    const lang = getLang();
    const t = i18nStrings[lang] || i18nStrings.en;
    const capsule = document.createElement('div');
    capsule.className = 'header-features-capsule';
    capsule.innerHTML = `
      <span class="capsule-item"><span class="capsule-icon">⚡</span> ${t.capsuleFast}</span>
      <span class="capsule-dot">•</span>
      <span class="capsule-item"><span class="capsule-pulse-dot"></span><span class="capsule-icon">🔒</span> ${t.capsulePrivate}</span>
      <span class="capsule-dot">•</span>
      <span class="capsule-item"><span class="capsule-icon">♾️</span> ${t.capsuleUnlimited}</span>
    `;
    headerEl.insertBefore(capsule, headerRight);
  }

  // ── Idempotent Footer Brand Fallback (if missing in HTML) ──
  const footerEl = document.querySelector('footer');
  if (footerEl && !footerEl.querySelector('.footer-brand')) {
    const brand = document.createElement('div');
    brand.className = 'footer-brand';
    brand.innerHTML = `
      <div class="footer-logo"><img src="/apple-touch-icon.png" alt="Logo" width="32" height="32" decoding="async" style="width: 32px; height: 32px; object-fit: contain; border-radius: 8px;"></div>
      <div class="footer-name">Image Lab <span>Converter</span></div>
    `;
    footerEl.insertBefore(brand, footerEl.firstChild);
  }

  // ── CLS-Free Opacity Scroll Reveal ─────────────────
  const revealEls = document.querySelectorAll('.related-tools, .seo-article');
  revealEls.forEach((el) => el.classList.add('scroll-reveal'));
  if ('IntersectionObserver' in window) {
    const revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add('in-view');
            revealObserver.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.1, rootMargin: '0px 0px -40px 0px' }
    );
    revealEls.forEach((el) => revealObserver.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add('in-view'));
  }
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', initApp);
} else {
  initApp();
}
