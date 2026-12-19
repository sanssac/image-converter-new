/**
 * Google Consent Mode v2 Bootstrap & Conditional AdSense Loader
 */
import { getLang, i18nStrings } from './i18n.js?v=20261219';

const CONSENT_KEY = 'imglab_consent_v1';
const ADSENSE_CLIENT = 'ca-pub-3257318580709851';
const ADSENSE_SRC = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${ADSENSE_CLIENT}`;

// Bootstrap Consent Mode v2 default-denied immediately before any third-party script
window.dataLayer = window.dataLayer || [];
if (typeof window.gtag !== 'function') {
  window.gtag = function () {
    window.dataLayer.push(arguments);
  };
}
window.gtag('consent', 'default', {
  ad_storage: 'denied',
  ad_user_data: 'denied',
  ad_personalization: 'denied',
  analytics_storage: 'denied',
});

let adsenseInjected = false;

function isLegalRoute() {
  const p = window.location.pathname.replace(/\/+$/, '') || '/';
  return p === '/privacy-policy' || p === '/terms';
}

function hasAdSenseMeta() {
  return Boolean(document.querySelector('meta[name="google-adsense-account"]'));
}

function loadAdSenseOnce() {
  if (adsenseInjected) return;
  if (isLegalRoute() || !hasAdSenseMeta()) return;
  if (document.querySelector(`script[src*="pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"]`)) {
    adsenseInjected = true;
    return;
  }
  adsenseInjected = true;
  const s = document.createElement('script');
  s.async = true;
  s.crossOrigin = 'anonymous';
  s.src = ADSENSE_SRC;
  document.head.appendChild(s);
}

function grantConsent() {
  try {
    localStorage.setItem(CONSENT_KEY, 'granted');
  } catch {}
  window.gtag('consent', 'update', {
    ad_storage: 'granted',
    ad_user_data: 'granted',
    ad_personalization: 'granted',
  });
  loadAdSenseOnce();
}

function denyConsent() {
  try {
    localStorage.setItem(CONSENT_KEY, 'denied');
  } catch {}
  window.gtag('consent', 'update', {
    ad_storage: 'denied',
    ad_user_data: 'denied',
    ad_personalization: 'denied',
    analytics_storage: 'denied',
  });
}

function getStoredConsent() {
  try {
    return localStorage.getItem(CONSENT_KEY);
  } catch {
    return null;
  }
}

function ensureConsentBanner(t) {
  let banner = document.getElementById('consentBanner');
  if (!banner) {
    banner = document.createElement('div');
    banner.id = 'consentBanner';
    banner.className = 'consent-banner glass-panel';
    banner.setAttribute('role', 'region');
    banner.setAttribute('aria-label', t.consentTitle);
    banner.hidden = true;
    banner.innerHTML = `
      <div class="consent-content">
        <strong class="consent-title"></strong>
        <p class="consent-body"></p>
      </div>
      <div class="consent-actions">
        <button type="button" id="consentDecline" class="btn-consent-decline" data-consent="decline"></button>
        <button type="button" id="consentAccept" class="btn-consent-accept" data-consent="accept"></button>
      </div>
    `;
    document.body.appendChild(banner);
  }

  const titleEl = banner.querySelector('.consent-title');
  const bodyEl = banner.querySelector('.consent-body');
  const declineBtn = banner.querySelector('#consentDecline, [data-consent="decline"]');
  const acceptBtn = banner.querySelector('#consentAccept, [data-consent="accept"]');

  if (titleEl && !titleEl.textContent.trim()) titleEl.textContent = t.consentTitle;
  if (bodyEl && !bodyEl.textContent.trim()) bodyEl.textContent = t.consentBody;
  if (declineBtn) {
    if (!declineBtn.textContent.trim()) declineBtn.textContent = t.consentDecline;
    declineBtn.style.minWidth = '44px';
    declineBtn.style.minHeight = '44px';
  }
  if (acceptBtn) {
    if (!acceptBtn.textContent.trim()) acceptBtn.textContent = t.consentAccept;
    acceptBtn.style.minWidth = '44px';
    acceptBtn.style.minHeight = '44px';
  }
  return banner;
}

function ensureOpenConsentBtn(t, banner, showBannerFn) {
  let btn = document.getElementById('openConsentBtn');
  if (!btn) {
    const footerBottom = document.querySelector('footer .footer-bottom');
    if (footerBottom) {
      btn = document.createElement('button');
      btn.id = 'openConsentBtn';
      btn.type = 'button';
      btn.className = 'btn-consent-prefs';
      btn.textContent = t.adPreferences;
      footerBottom.appendChild(btn);
    }
  }
  if (btn && btn.dataset.consentBound !== '1') {
    btn.dataset.consentBound = '1';
    if (!btn.textContent.trim()) btn.textContent = t.adPreferences;
    btn.addEventListener('click', () => {
      showBannerFn();
      const firstAction = banner.querySelector('button');
      if (firstAction) firstAction.focus();
    });
  }
}

export function initConsent() {
  if (document.documentElement.dataset.consentInit === '1') return;
  document.documentElement.dataset.consentInit = '1';

  const lang = getLang();
  const t = i18nStrings[lang] || i18nStrings.en;
  const adCapable = !isLegalRoute() && hasAdSenseMeta();

  const stored = getStoredConsent();
  if (stored === 'granted' && adCapable) {
    grantConsent();
  }

  // Do not display ad consent banner or preferences on ad-free legal pages
  if (!adCapable) {
    const existingBanner = document.getElementById('consentBanner');
    if (existingBanner) existingBanner.hidden = true;
    return;
  }

  const banner = ensureConsentBanner(t);

  const showBanner = () => {
    banner.hidden = false;
    banner.style.display = '';
    banner.classList.add('visible');
  };

  const hideBanner = () => {
    banner.hidden = true;
    banner.style.display = 'none';
    banner.classList.remove('visible');
  };

  const acceptBtn = banner.querySelector('#consentAccept, [data-consent="accept"]');
  const declineBtn = banner.querySelector('#consentDecline, [data-consent="decline"]');

  if (acceptBtn && acceptBtn.dataset.consentBound !== '1') {
    acceptBtn.dataset.consentBound = '1';
    acceptBtn.addEventListener('click', () => {
      grantConsent();
      hideBanner();
    });
  }

  if (declineBtn && declineBtn.dataset.consentBound !== '1') {
    declineBtn.dataset.consentBound = '1';
    declineBtn.addEventListener('click', () => {
      denyConsent();
      hideBanner();
    });
  }

  ensureOpenConsentBtn(t, banner, showBanner);

  if (stored === null) {
    showBanner();
  } else {
    hideBanner();
  }
}
