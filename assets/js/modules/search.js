/**
 * Client-side Search Modal (Command Palette)
 * Lazily loads /assets/data/search-index.json (precached in SW for offline use).
 */
import { getLang, i18nStrings } from './i18n.js?v=20261219';

const ASSET_VER = '20261219';
const POPULAR_SLUGS = [
  '',
  'compress-image',
  'compress-image-to-100kb',
  'heic-to-jpg',
  'png-to-jpg',
  'jpg-to-png',
  'webp-to-jpg',
  'resize-image',
  'crop-image',
  'jpg-to-pdf',
];

let indexPromise = null;
let cachedIndex = null;

function escapeHtml(str) {
  if (str == null) return '';
  return String(str).replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      case "'":
        return '&#39;';
      default:
        return ch;
    }
  });
}

function normalize(str) {
  return String(str || '')
    .toLowerCase()
    .replace(/[-_/]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const QUERY_ALIASES = [
  [/\bjfif\b/g, 'jpg'],
  [/\bjpeg\b/g, 'jpg'],
  [/\bheif\b/g, 'heic'],
  [/\biphone\b/g, 'heic'],
  [/\btif\b/g, 'tiff'],
  [/\bfavicon\b/g, 'ico'],
  [/\bicon\b/g, 'ico'],
  [/\bgrayscale\b/g, 'black white'],
  [/\bgreyscale\b/g, 'black white'],
  [/\bmonochrome\b/g, 'black white'],
  [/\bb&w\b/g, 'black white'],
  [/\bbw\b/g, 'black white'],
  [/\bsize reducer\b/g, 'compress'],
  [/\breduce size\b/g, 'compress'],
  [/\bshrink\b/g, 'compress'],
  [/\bsmaller\b/g, 'compress'],
  [/\bmb to kb\b/g, 'compress'],
  [/\bcompres+\b/g, 'compress'],
  [/\bcomprss\b/g, 'compress'],
  [/\bconvet\b/g, 'convert'],
  [/\bconveter\b/g, 'convert'],
  [/\breszie\b/g, 'resize'],
  [/\bdimensions\b/g, 'resize'],
  [/\bscale\b/g, 'resize'],
  [/\bcut\b/g, 'crop'],
  [/\btrim\b/g, 'crop'],
  [/\bwatemark\b/g, 'watermark'],
  [/\bwatermakr\b/g, 'watermark'],
  [/\bcopyright\b/g, 'watermark'],
  [/\bstamp\b/g, 'watermark'],
  [/\bdoc\b/g, 'pdf'],
  [/\bdocument\b/g, 'pdf'],
  [/\b2\b/g, 'to'],
  [/([a-z])2([a-z])/g, '$1 to $2'],
];

function expandQueryAliases(rawQuery) {
  let expanded = rawQuery;
  for (const [pattern, replacement] of QUERY_ALIASES) {
    expanded = expanded.replace(pattern, replacement);
  }
  return normalize(expanded);
}

function loadIndex() {
  if (cachedIndex) return Promise.resolve(cachedIndex);
  if (!indexPromise) {
    indexPromise = fetch(`/assets/data/search-index.json?v=${ASSET_VER}`)
      .then((res) => {
        if (!res.ok) throw new Error(`Search index HTTP ${res.status}`);
        return res.json();
      })
      .then((data) => {
        cachedIndex = data;
        return data;
      })
      .catch((err) => {
        indexPromise = null;
        throw err;
      });
  }
  return indexPromise;
}

function scoreEntry(entry, rawQuery, tokens) {
  const titleNorm = normalize(entry.title);
  const slugNorm = normalize(entry.slug || entry.url);
  const kwNorm = normalize(entry.keywords);
  const descNorm = normalize(entry.desc);
  const compactTitle = titleNorm.replace(/\s+/g, '');
  const compactSlug = slugNorm.replace(/\s+/g, '');
  const compactQuery = rawQuery.replace(/\s+/g, '');

  let score = 0;
  if (titleNorm === rawQuery || slugNorm === rawQuery) score += 200;
  else if (titleNorm.startsWith(rawQuery)) score += 120;
  else if (titleNorm.includes(rawQuery) || compactTitle.includes(compactQuery)) score += 80;

  if (slugNorm.includes(rawQuery) || compactSlug.includes(compactQuery)) score += 60;
  if (kwNorm.includes(rawQuery)) score += 35;
  if (descNorm.includes(rawQuery)) score += 20;

  // Require every token to appear somewhere in the combined fields
  const combined = `${titleNorm} ${slugNorm} ${kwNorm} ${descNorm}`;
  const compactCombined = combined.replace(/\s+/g, '');
  for (const tok of tokens) {
    if (titleNorm.includes(tok) || compactTitle.includes(tok)) {
      score += 25;
    } else if (slugNorm.includes(tok) || compactSlug.includes(tok)) {
      score += 18;
    } else if (kwNorm.includes(tok)) {
      score += 12;
    } else if (descNorm.includes(tok)) {
      score += 6;
    } else if (compactCombined.includes(tok)) {
      score += 5;
    } else {
      return 0;
    }
  }

  return score;
}

export function initSearch() {
  const trigger = document.getElementById('searchTrigger');
  if (!trigger || document.getElementById('searchModal')) return;

  const lang = getLang();
  const t = i18nStrings[lang] || i18nStrings.en;
  const labels = {
    placeholder: t.searchPlaceholder || 'Search tools, formats, or guides (e.g. HEIC, 100KB, PDF)...',
    dialogLabel: t.searchDialogLabel || 'Search Image Lab Converter',
    popular: t.searchPopular || 'Popular Tools',
    tools: t.searchTools || 'Tools',
    guides: t.searchGuides || 'Guides',
    noResults: t.searchNoResults || 'No matching tools or guides found.',
    error: t.searchError || 'Unable to load search index right now.',
    close: t.searchClose || 'Close search',
    hintNavigate: t.searchHintNavigate || 'Navigate',
    hintOpen: t.searchHintOpen || 'Open',
    hintClose: t.searchHintClose || 'Close',
  };

  const modal = document.createElement('div');
  modal.id = 'searchModal';
  modal.className = 'search-modal';
  modal.setAttribute('role', 'dialog');
  modal.setAttribute('aria-modal', 'true');
  modal.setAttribute('aria-label', labels.dialogLabel);
  modal.setAttribute('aria-hidden', 'true');
  modal.hidden = true;

  modal.innerHTML = `
    <div class="search-backdrop" data-search-close></div>
    <div class="search-dialog" role="document">
      <div class="search-input-row">
        <svg class="search-input-icon" aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
        <input type="search" id="searchInput" class="search-input" autocomplete="off" spellcheck="false" placeholder="${escapeHtml(labels.placeholder)}" aria-label="${escapeHtml(labels.dialogLabel)}" aria-controls="searchResults" aria-autocomplete="list" />
        <button type="button" class="search-close-btn" data-search-close aria-label="${escapeHtml(labels.close)}">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
        </button>
      </div>
      <div id="searchResults" class="search-results" role="listbox"></div>
      <div class="search-footer">
        <span><kbd>↑</kbd><kbd>↓</kbd> ${escapeHtml(labels.hintNavigate)}</span>
        <span><kbd>Enter</kbd> ${escapeHtml(labels.hintOpen)}</span>
        <span><kbd>Esc</kbd> ${escapeHtml(labels.hintClose)}</span>
      </div>
    </div>
  `;
  document.body.appendChild(modal);

  const input = document.getElementById('searchInput');
  const resultsEl = document.getElementById('searchResults');
  let activeIndex = -1;
  let lastFocus = null;

  function getResultLinks() {
    return Array.from(resultsEl.querySelectorAll('.search-result-item'));
  }

  function setActiveIndex(next) {
    const links = getResultLinks();
    if (!links.length) {
      activeIndex = -1;
      return;
    }
    const clamped = ((next % links.length) + links.length) % links.length;
    links.forEach((el, idx) => {
      const isAct = idx === clamped;
      el.classList.toggle('active', isAct);
      el.setAttribute('aria-selected', String(isAct));
      if (isAct) el.scrollIntoView({ block: 'nearest' });
    });
    activeIndex = clamped;
  }

  function renderSection(heading, items, badgeLabel) {
    if (!items.length) return '';
    const rows = items
      .map(
        (item) => `
          <a href="${escapeHtml(item.url)}" class="search-result-item" role="option" aria-selected="false">
            <div class="search-result-main">
              <span class="search-result-title">${escapeHtml(item.title)}</span>
              ${badgeLabel ? `<span class="search-result-badge">${escapeHtml(badgeLabel)}</span>` : ''}
            </div>
            <span class="search-result-desc">${escapeHtml(item.desc)}</span>
          </a>
        `
      )
      .join('');
    return `<div class="search-section-label">${escapeHtml(heading)}</div>${rows}`;
  }

  function renderResults(query) {
    if (!cachedIndex) return;
    const tools = cachedIndex.tools[lang] || cachedIndex.tools.en || [];
    const blog = cachedIndex.blog || [];
    const rawQuery = normalize(query);

    if (!rawQuery) {
      const popular = POPULAR_SLUGS.map((slug) => tools.find((item) => item.slug === slug)).filter(Boolean);
      resultsEl.innerHTML = renderSection(labels.popular, popular, '');
      activeIndex = popular.length ? 0 : -1;
      if (activeIndex === 0) setActiveIndex(0);
      return;
    }

    const tokens = rawQuery.split(' ').filter(Boolean);
    const aliasQuery = expandQueryAliases(rawQuery);
    const aliasTokens = aliasQuery !== rawQuery ? aliasQuery.split(' ').filter(Boolean) : [];

    const bestScore = (entry) => {
      const primary = scoreEntry(entry, rawQuery, tokens);
      if (!aliasTokens.length) return primary;
      const aliased = Math.round(scoreEntry(entry, aliasQuery, aliasTokens) * 0.9);
      return Math.max(primary, aliased);
    };

    const matchedTools = tools
      .map((entry) => ({ entry, score: bestScore(entry) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 12)
      .map((x) => x.entry);

    const matchedBlog = blog
      .map((entry) => ({ entry, score: bestScore(entry) }))
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((x) => x.entry);

    if (!matchedTools.length && !matchedBlog.length) {
      resultsEl.innerHTML = `<div class="search-empty">${escapeHtml(labels.noResults)}</div>`;
      activeIndex = -1;
      return;
    }

    resultsEl.innerHTML =
      renderSection(labels.tools, matchedTools, '') +
      renderSection(labels.guides, matchedBlog, 'Guide');
    setActiveIndex(0);
  }

  function openModal(returnFocusEl) {
    if (!modal.hidden) return;
    lastFocus = returnFocusEl || document.activeElement;
    modal.hidden = false;
    modal.setAttribute('aria-hidden', 'false');
    modal.classList.add('open');
    trigger.setAttribute('aria-expanded', 'true');
    document.body.style.overflow = 'hidden';

    input.focus();
    loadIndex()
      .then(() => {
        if (!modal.hidden) renderResults(input.value);
      })
      .catch(() => {
        resultsEl.innerHTML = `<div class="search-empty">${escapeHtml(labels.error)}</div>`;
      });
  }

  function closeModal() {
    if (modal.hidden) return;
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    modal.hidden = true;
    trigger.setAttribute('aria-expanded', 'false');
    document.body.style.overflow = '';
    if (lastFocus && typeof lastFocus.focus === 'function') {
      lastFocus.focus();
    } else {
      trigger.focus();
    }
  }

  trigger.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    openModal();
  });

  document.querySelectorAll('[data-search-open]').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.preventDefault();
      e.stopPropagation();
      const drawer = document.getElementById('mobileDrawer');
      if (drawer && drawer.classList.contains('open')) {
        drawer.inert = true;
        drawer.setAttribute('aria-hidden', 'true');
        drawer.classList.remove('open');
        const backdrop = document.querySelector('.drawer-backdrop');
        if (backdrop) backdrop.classList.remove('open');
        const hamburger = document.querySelector('.hamburger-toggle');
        if (hamburger) hamburger.setAttribute('aria-expanded', 'false');
      }
      openModal(trigger);
    });
  });

  modal.querySelectorAll('[data-search-close]').forEach((el) => {
    el.addEventListener('click', closeModal);
  });

  input.addEventListener('input', () => {
    if (cachedIndex) {
      renderResults(input.value);
    } else {
      loadIndex()
        .then(() => renderResults(input.value))
        .catch(() => {
          resultsEl.innerHTML = `<div class="search-empty">${escapeHtml(labels.error)}</div>`;
        });
    }
  });

  input.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIndex(activeIndex + 1);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIndex(activeIndex - 1);
    } else if (e.key === 'Enter') {
      const links = getResultLinks();
      if (activeIndex >= 0 && links[activeIndex]) {
        e.preventDefault();
        links[activeIndex].click();
      }
    }
  });

  resultsEl.addEventListener('mousemove', (e) => {
    const item = e.target.closest('.search-result-item');
    if (!item) return;
    const links = getResultLinks();
    const idx = links.indexOf(item);
    if (idx !== -1 && idx !== activeIndex) {
      links.forEach((el, i) => {
        el.classList.toggle('active', i === idx);
        el.setAttribute('aria-selected', String(i === idx));
      });
      activeIndex = idx;
    }
  });

  document.addEventListener('keydown', (e) => {
    const isK = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k';
    if (isK) {
      e.preventDefault();
      if (modal.hidden) openModal();
      else closeModal();
      return;
    }

    if (e.key === 'Escape' && !modal.hidden) {
      e.preventDefault();
      e.stopPropagation();
      closeModal();
      return;
    }

    if (e.key === '/' && modal.hidden && !e.ctrlKey && !e.metaKey && !e.altKey) {
      const tag = (document.activeElement?.tagName || '').toLowerCase();
      const editable = document.activeElement?.isContentEditable;
      if (tag !== 'input' && tag !== 'textarea' && tag !== 'select' && !editable) {
        e.preventDefault();
        openModal();
      }
    }
  });
}
