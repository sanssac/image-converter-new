#!/usr/bin/env python3
"""Deterministic static site generator for Image Lab Converter (212 HTML pages + sitemap.xml)."""

from __future__ import annotations

import argparse
import html as html_lib
import json
import sys
from pathlib import Path

ROOT_DEFAULT = Path(__file__).resolve().parent.parent

MEGA_ICONS = {
    "": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="8.5" cy="8.5" r="1.5"/><polyline points="21 15 16 10 5 21"/></svg>',
    "jpg-to-png": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
    "png-to-jpg": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
    "webp-to-jpg": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
    "jpeg-to-webp": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
    "png-to-webp": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
    "svg-to-png": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>',
    "svg-to-jpg": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>',
    "heic-to-jpg": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
    "png-to-ico": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M7 7h10v10H7z"/></svg>',
    "webp-to-png": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
    "jpg-to-avif": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>',
    "png-to-avif": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>',
    "tiff-to-jpg": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
    "jpg-to-tiff": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>',
    "avif-to-jpg": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>',
    "avif-to-png": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 16V8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><polyline points="3.27 6.96 12 12.01 20.73 6.96"/><line x1="12" y1="22.08" x2="12" y2="12"/></svg>',
    "resize-image": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>',
    "crop-image": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M6.13 1L6 16a2 2 0 0 0 2 2h15"/><path d="M1 6.13L16 6a2 2 0 0 1 2 2v15"/></svg>',
    "watermark-image": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 20h9M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z"/></svg>',
    "photo-to-black-and-white": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="9"/><path d="M12 3v18"/></svg>',
    "jpg-to-pdf": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>',
    "compress-image": '<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6"/></svg>',
}

SEARCH_LABELS = {
    "en": "Search",
    "de": "Suchen",
    "es": "Buscar",
    "fr": "Rechercher",
    "hi": "खोजें",
    "zh": "搜索",
}

MEGA_COLUMNS = [
    ("popular", ["", "jpg-to-png", "png-to-jpg", "webp-to-jpg", "jpeg-to-webp", "png-to-webp"]),
    ("advanced", ["svg-to-png", "svg-to-jpg", "heic-to-jpg", "png-to-ico", "webp-to-png"]),
    ("nextgen", ["jpg-to-avif", "png-to-avif", "tiff-to-jpg", "jpg-to-tiff", "avif-to-jpg", "avif-to-png"]),
    ("tools", ["resize-image", "crop-image", "watermark-image", "photo-to-black-and-white", "jpg-to-pdf", "compress-image"]),
]

NEW_SLUGS = {"png-to-webp", "avif-to-jpg", "avif-to-png", "crop-image"}


def esc(val: object) -> str:
    return html_lib.escape("" if val is None else str(val), quote=True)


def route_url(domain: str, lang: str, slug: str) -> str:
    if lang == "en":
        return f"{domain}/" if slug == "" else f"{domain}/{slug}"
    return f"{domain}/{lang}" if slug == "" else f"{domain}/{lang}/{slug}"


def route_href(lang: str, slug: str) -> str:
    if lang == "en":
        return "/" if slug == "" else f"/{slug}"
    return f"/{lang}" if slug == "" else f"/{lang}/{slug}"


def render_mega_link(lang: str, slug: str, loc: dict) -> str:
    name, desc = loc["mega_items"][slug]
    href = route_href(lang, slug)
    svg = MEGA_ICONS[slug]
    badge = f' <span class="mega-badge new-tool">{esc(loc["new_badge"])}</span>' if slug in NEW_SLUGS else ""
    return (
        f'              <a href="{esc(href)}" class="mega-link">\n'
        f'                <div class="mega-icon-wrap">{svg}</div>\n'
        f'                <div class="mega-link-text"><span class="mega-link-name">{esc(name)}{badge}</span>'
        f'<span class="mega-link-desc">{esc(desc)}</span></div>\n'
        f'              </a>'
    )


def render_header(lang: str, slug: str, is_tool: bool, loc: dict, all_locales: dict) -> str:
    lp_home = "/" if lang == "en" else f"/{lang}"
    blog_hreflang = ' hreflang="en"' if lang != "en" else ""

    lang_order = ["en", "es", "de", "fr", "hi", "zh"]
    lang_links_lines = []
    for code in lang_order:
        lname = all_locales[code]["lang_name"]
        href = route_href(code, slug) if is_tool else ("/" if code == "en" else f"/{code}")
        active = " active" if code == lang else ""
        lang_links_lines.append(f'          <a href="{esc(href)}" class="lang-opt{active}">{esc(lname)}</a>')
    lang_links_html = "\n".join(lang_links_lines)

    mega_cols_html = []
    drawer_sections_html = []
    for cat_key, col_slugs in MEGA_COLUMNS:
        cat_title = loc["nav_categories"][cat_key]
        links = "\n".join(render_mega_link(lang, s, loc) for s in col_slugs)
        mega_cols_html.append(
            f'        <div class="mega-column">\n'
            f'          <h4>{esc(cat_title)}</h4>\n'
            f'{links}\n'
            f'        </div>'
        )
        drawer_sections_html.append(f'                <h5 class="drawer-cat-title">{esc(cat_title)}</h5>\n{links}')

    capsule = loc["capsule"]
    return f'''  <header>
    <a href="{esc(lp_home)}" class="logo-link">
      <div class="logo">
        <img src="/apple-touch-icon.png" alt="Image Lab Converter" width="44" height="44" decoding="async" />
      </div>
      <div class="site-title">Image Lab <span>Converter</span></div>
    </a>
    <div class="header-features-capsule">
      <span class="capsule-item"><span class="capsule-icon" aria-hidden="true">⚡</span> {esc(capsule["fast"])}</span>
      <span class="capsule-dot" aria-hidden="true">•</span>
      <span class="capsule-item"><span class="capsule-pulse-dot" aria-hidden="true"></span><span class="capsule-icon" aria-hidden="true">🔒</span> {esc(capsule["private"])}</span>
      <span class="capsule-dot" aria-hidden="true">•</span>
      <span class="capsule-item"><span class="capsule-icon" aria-hidden="true">♾️</span> {esc(capsule["unlimited"])}</span>
    </div>
    <div class="header-right">
      <nav class="desktop-nav">
        <div class="mega-menu-wrapper">
          <button type="button" class="mega-btn" aria-expanded="false">
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><rect x="3" y="3" width="7" height="7"/><rect x="14" y="3" width="7" height="7"/><rect x="14" y="14" width="7" height="7"/><rect x="3" y="14" width="7" height="7"/></svg>
            {esc(loc["all_tools"])}
            <svg aria-hidden="true" class="mega-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
          </button>
        </div>
        <a href="/blog"{blog_hreflang}>{esc(loc["blog"])}</a>
        <div class="lang-switcher">
          <button type="button" class="lang-btn" aria-expanded="false" aria-haspopup="true">
            <svg aria-hidden="true" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>
            <span>{esc(loc["lang_name"])}</span>
            <svg aria-hidden="true" class="lang-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>
          </button>
          <div class="lang-menu">
{lang_links_html}
          </div>
        </div>
      </nav>
      <div class="header-actions">
        <button type="button" class="search-trigger" id="searchTrigger" aria-label="{esc(SEARCH_LABELS.get(lang, 'Search'))}" aria-haspopup="dialog" aria-expanded="false">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <span class="search-trigger-label">{esc(SEARCH_LABELS.get(lang, 'Search'))}</span>
          <kbd class="search-trigger-kbd" aria-hidden="true">/</kbd>
        </button>
        <button type="button" class="hamburger-toggle" aria-label="{esc(loc["toggle_menu"])}" aria-expanded="false">
          <svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
            <line class="line-top" x1="4" y1="6" x2="20" y2="6"></line>
            <line class="line-mid" x1="4" y1="12" x2="20" y2="12"></line>
            <line class="line-bot" x1="4" y1="18" x2="20" y2="18"></line>
          </svg>
        </button>
      </div>
    </div>

    <div class="mega-dropdown">
      <div class="mega-grid">
{chr(10).join(mega_cols_html)}
      </div>
    </div>

    <div class="drawer-backdrop"></div>
    <div class="mobile-drawer" id="mobileDrawer" role="dialog" aria-modal="true" aria-label="{esc(loc["mobile_nav_label"])}" aria-hidden="true" inert>
      <div class="drawer-header">
        <div class="drawer-logo">
          <img src="/apple-touch-icon.png" alt="Image Lab Converter" width="34" height="34" decoding="async" />
          <span>Image Lab Converter</span>
        </div>
        <button type="button" class="drawer-close" aria-label="{esc(loc["close_menu"])}">
          <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><line x1="18" y1="6" x2="6" y2="18"></line><line x1="6" y1="6" x2="18" y2="18"></line></svg>
        </button>
      </div>
      <div class="drawer-body">
        <button type="button" class="drawer-search-btn" data-search-open aria-haspopup="dialog">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
          <span>{esc(SEARCH_LABELS.get(lang, 'Search'))}...</span>
        </button>
        <div class="drawer-nav">
          <div class="drawer-section">
            <button type="button" class="drawer-accordion-btn" aria-expanded="false">
              <span>{esc(loc["all_tools"])}</span>
              <svg aria-hidden="true" class="accordion-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
            </button>
            <div class="drawer-accordion-content" aria-hidden="true" inert>
              <div class="drawer-mega-links">
{chr(10).join(drawer_sections_html)}
              </div>
            </div>
          </div>
          <div class="drawer-section no-accordion">
            <a href="/blog" class="drawer-link"{blog_hreflang}>{esc(loc["blog"])}</a>
          </div>
          <div class="drawer-section">
            <button type="button" class="drawer-accordion-btn" aria-expanded="false">
              <span>{esc(loc["lang_name"])}</span>
              <svg aria-hidden="true" class="accordion-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polyline points="6 9 12 15 18 9"/></svg>
            </button>
            <div class="drawer-accordion-content" aria-hidden="true" inert>
              <div class="drawer-lang-options">
{lang_links_html}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  </header>'''


def render_footer(lang: str, is_legal: bool, loc: dict) -> str:
    f = loc["footer"]
    cats = loc["nav_categories"]
    mi = loc["mega_items"]
    en_hl = ' hreflang="en"' if lang != "en" else ""

    popular_slugs = ["jpg-to-png", "png-to-jpg", "webp-to-jpg", "heic-to-jpg", "svg-to-png", "svg-to-jpg"]
    tool_slugs = ["compress-image", "resize-image", "crop-image", "watermark-image", "photo-to-black-and-white", "jpg-to-pdf", "png-to-ico"]

    pop_links = "\n".join(
        f'            <li><a href="{esc(route_href(lang, s))}">{esc(mi[s][0])}</a></li>'
        for s in popular_slugs
    )
    tool_links = "\n".join(
        f'            <li><a href="{esc(route_href(lang, s))}">{esc(mi[s][0])}</a></li>'
        for s in tool_slugs
    )
    consent_btn = (
        f'\n        <button type="button" id="openConsentBtn" class="btn-consent-prefs">{esc(f["ad_preferences"])}</button>'
        if not is_legal
        else ""
    )
    return f'''  <footer>
    <div class="footer-container">
      <div class="footer-grid">
        <div class="footer-col footer-col-brand">
          <div class="footer-brand">
            <div class="footer-logo"><img src="/apple-touch-icon.png" alt="Image Lab Converter" width="32" height="32" decoding="async" /></div>
            <div class="footer-name">Image Lab <span>Converter</span></div>
          </div>
          <p class="footer-tagline">{esc(f["tagline"])}</p>
          <div class="footer-privacy-pill">
            <span class="privacy-dot" aria-hidden="true"></span> {esc(f["pill"])}
          </div>
        </div>

        <div class="footer-col">
          <h4>{esc(cats["popular"])}</h4>
          <ul>
{pop_links}
          </ul>
        </div>

        <div class="footer-col">
          <h4>{esc(cats["tools"])}</h4>
          <ul>
{tool_links}
          </ul>
        </div>

        <div class="footer-col">
          <h4>{esc(f["company"])}</h4>
          <ul>
            <li><a href="/about"{en_hl}>{esc(f["about"])}</a></li>
            <li><a href="/blog"{en_hl}>{esc(loc["blog"])}</a></li>
            <li><a href="/contact"{en_hl}>{esc(f["contact"])}</a></li>
            <li><a href="/privacy-policy"{en_hl}>{esc(f["privacy"])}</a></li>
            <li><a href="/terms"{en_hl}>{esc(f["terms"])}</a></li>
          </ul>
        </div>
      </div>

      <div class="footer-bottom">
        <div class="footer-copy">
          {esc(f["copy"])}
        </div>
        <div class="footer-legal-badges">
          <span>{esc(f["badge1"])}</span>
          <span aria-hidden="true">&bull;</span>
          <span>{esc(f["badge2"])}</span>{consent_btn}
        </div>
      </div>
    </div>
  </footer>'''


def render_head(
    *,
    lang: str,
    title: str,
    desc: str,
    keywords: str,
    og_title: str,
    og_type: str,
    canonical_url: str,
    hreflangs: list[tuple[str, str]],
    schemas: list[dict],
    asset_version: str,
    adsense_client: str,
    is_legal: bool,
    loc: dict,
) -> str:
    kw_tag = f'\n  <meta name="keywords" content="{esc(keywords)}" />' if keywords else ""
    adsense_meta = (
        f'\n  <meta name="google-adsense-account" content="{esc(adsense_client)}" />'
        if not is_legal
        else ""
    )
    hreflang_tags = "\n".join(
        f'  <link rel="alternate" hreflang="{esc(hl)}" href="{esc(href)}" />'
        for hl, href in hreflangs
    )
    schema_tags = "\n".join(
        f'  <script type="application/ld+json">\n{json.dumps(s, ensure_ascii=False, indent=2)}\n  </script>'
        for s in schemas
    )
    return f'''<head>
  <link rel="icon" type="image/svg+xml" href="/favicon.svg" />
  <link rel="alternate icon" type="image/x-icon" href="/favicon.ico" sizes="any" />
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
  <link rel="manifest" href="/manifest.json" />
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>{esc(title)}</title>
  <meta name="description" content="{esc(desc)}" />{kw_tag}
  <meta name="robots" content="index, follow" />
  <meta name="theme-color" content="#09090b" />
  <meta name="author" content="Image Lab Converter" />
  <link rel="canonical" href="{esc(canonical_url)}" />
  <link rel="stylesheet" href="/assets/css/style.css?v={esc(asset_version)}" />
  <script defer src="/_vercel/insights/script.js"></script>{adsense_meta}
  <meta property="og:type" content="{esc(og_type)}" />
  <meta property="og:locale" content="{esc(loc["og_locale"])}" />
  <meta property="og:url" content="{esc(canonical_url)}" />
  <meta property="og:title" content="{esc(og_title)}" />
  <meta property="og:description" content="{esc(desc)}" />
  <meta property="og:image" content="https://www.imglabconverter.com/assets/images/og-banner.png" />
  <meta property="og:image:width" content="1200" />
  <meta property="og:image:height" content="630" />
  <meta property="og:image:type" content="image/png" />
  <meta property="og:image:alt" content="{esc(loc["og_image_alt"])}" />
  <meta name="twitter:card" content="summary_large_image" />
  <meta name="twitter:title" content="{esc(og_title)}" />
  <meta name="twitter:description" content="{esc(desc)}" />
  <meta name="twitter:image" content="https://www.imglabconverter.com/assets/images/og-banner.png" />
{hreflang_tags}
{schema_tags}
</head>'''


def render_ad_slot(adsense_client: str) -> str:
    return (
        '      <div class="ad-slot-wrapper">\n'
        f'        <ins class="adsbygoogle" style="display:block" data-ad-client="{esc(adsense_client)}" '
        'data-ad-format="auto" data-full-width-responsive="true"></ins>\n'
        '      </div>'
    )


def render_format_tabs(tool: dict, td: dict, lang: str, loc: dict) -> str:
    slug = tool["slug"]
    c = loc["common"]
    if tool["has_reverse_capsule"]:
        rev_href = route_href(lang, tool["reverse_target"])
        rev_label = c["switch_to"].replace("{target}", tool["reverse_label"])
        return f'''      <div class="format-tabs-container">
        <div class="format-tabs glass-panel reverse-capsule-bar" id="formatTabs">
          <div class="flow-indicator">
            <span class="fmt-pill from-fmt">{esc(tool["reverse_from"])}</span>
            <span class="fmt-arrow" aria-hidden="true">→</span>
            <span class="fmt-pill to-fmt active">{esc(tool["reverse_to"])}</span>
          </div>
          <a href="{esc(rev_href)}" class="btn-reverse-swap" aria-label="{esc(rev_label)}" title="{esc(rev_label)}">
            <svg aria-hidden="true" class="swap-icon" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">
              <path d="M7 16V4M7 4L3 8M7 4l4 4M17 8v12M17 20l4-4M17 20l-4-4"/>
            </svg>
            <span class="swap-text">{esc(rev_label)}</span>
          </a>
        </div>
      </div>'''

    tabs = td.get("tabs", [])
    if not tabs:
        return ""

    btns = []
    for idx, tab in enumerate(tabs):
        active = " active" if idx == 0 else ""
        btns.append(f'          <button type="button" class="tab{active}" data-target="{esc(tab["target"])}">{esc(tab["text"])}</button>')

    more_select = ""
    if slug == "":
        more_select = f'''
          <select class="tab select-tab" id="moreFormatsSelect" aria-label="{esc(c["more_formats_aria"])}">
            <option value="" disabled selected>{esc(c["more_formats_placeholder"])}</option>
            <option value="image/avif">{esc(c["to_avif"])}</option>
            <option value="image/x-icon">{esc(c["to_ico"])}</option>
          </select>'''

    return f'''      <div class="format-tabs-container">
        <div class="format-tabs glass-panel" id="formatTabs">
{chr(10).join(btns)}{more_select}
        </div>
      </div>'''


def render_tool_controls(tool: dict, loc: dict) -> str:
    slug = tool["slug"]
    c = loc["common"]
    blocks = []

    if slug == "resize-image":
        rp = loc["resize_panel"]
        blocks.append(f'''      <div id="resizeControls" class="resize-panel glass-panel">
        <div class="resize-header">
          <h2 class="resize-title">{esc(rp["heading"])}</h2>
        </div>
        <div class="resize-presets" role="group" aria-label="{esc(rp["presets_label"])}">
          <button type="button" class="resize-preset-btn" data-scale="0.25">25%</button>
          <button type="button" class="resize-preset-btn" data-scale="0.5">50%</button>
          <button type="button" class="resize-preset-btn" data-scale="0.75">75%</button>
          <button type="button" class="resize-preset-btn" data-scale="1">100%</button>
          <button type="button" class="resize-preset-btn" data-scale="1.5">150%</button>
          <button type="button" class="resize-preset-btn" data-scale="2">200%</button>
        </div>
        <div class="resize-inputs-grid">
          <div class="resize-input-group">
            <label for="resizeWidth">{esc(rp["width_label"])}</label>
            <input type="number" id="resizeWidth" min="1" placeholder="{esc(rp["placeholder"])}" />
          </div>
          <div class="resize-separator" aria-hidden="true">&times;</div>
          <div class="resize-input-group">
            <label for="resizeHeight">{esc(rp["height_label"])}</label>
            <input type="number" id="resizeHeight" min="1" placeholder="{esc(rp["placeholder"])}" />
          </div>
        </div>
        <div class="resize-ratio-row">
          <input type="checkbox" id="maintainRatio" checked />
          <label for="maintainRatio">{esc(rp["maintain_ratio"])}</label>
        </div>
        <div id="resizeFeedback" class="resize-feedback" aria-live="polite"></div>
      </div>''')

    elif slug == "crop-image":
        cp = loc["crop_panel"]
        ratios_html = "\n".join(
            f'            <option value="{esc(k)}"{" selected" if k == "1:1" else ""}>{esc(v)}</option>'
            for k, v in cp["ratios"].items()
        )
        blocks.append(f'''      <div id="cropControls" class="glass-panel">
        <h2>{esc(cp["heading"])}</h2>
        <div>
          <label for="cropRatio">{esc(cp["ratio_label"])}</label>
          <select id="cropRatio" aria-label="{esc(cp["ratio_label"])}">
{ratios_html}
          </select>
        </div>
        <div id="customCropInputs" class="crop-custom-grid" style="display:none;">
          <div>
            <label for="cropX">{esc(cp["x_label"])}</label>
            <input type="number" id="cropX" min="0" value="0" />
          </div>
          <div>
            <label for="cropY">{esc(cp["y_label"])}</label>
            <input type="number" id="cropY" min="0" value="0" />
          </div>
          <div>
            <label for="cropW">{esc(cp["w_label"])}</label>
            <input type="number" id="cropW" min="1" placeholder="{esc(cp["auto_placeholder"])}" />
          </div>
          <div>
            <label for="cropH">{esc(cp["h_label"])}</label>
            <input type="number" id="cropH" min="1" placeholder="{esc(cp["auto_placeholder"])}" />
          </div>
        </div>
        <div id="cropPreviewContainer" class="crop-preview-container" hidden>
          <canvas id="cropPreviewCanvas" class="crop-preview-canvas"></canvas>
        </div>
      </div>''')

    elif slug == "watermark-image":
        wp = loc["watermark_panel"]
        pos_html = "\n".join(
            f'              <option value="{esc(k)}">{esc(v)}</option>'
            for k, v in wp["positions"].items()
        )
        blocks.append(f'''      <div id="watermarkControls" class="glass-panel">
        <h2>{esc(wp["heading"])}</h2>
        <div>
          <label for="watermarkText">{esc(wp["text_label"])}</label>
          <input type="text" id="watermarkText" placeholder="{esc(wp["text_placeholder"])}" />
        </div>
        <div class="resize-inputs-grid">
          <div class="resize-input-group">
            <label for="watermarkSize">{esc(wp["size_label"])}</label>
            <input type="number" id="watermarkSize" min="1" value="32" />
          </div>
          <div class="resize-input-group">
            <label for="watermarkPos">{esc(wp["pos_label"])}</label>
            <select id="watermarkPos">
{pos_html}
            </select>
          </div>
        </div>
        <div id="watermarkPreviewContainer" class="watermark-preview-container" hidden>
          <canvas id="watermarkPreviewCanvas" class="watermark-preview-canvas"></canvas>
        </div>
      </div>''')

    elif slug == "jpg-to-pdf":
        blocks.append(f'''      <div class="pdf-options-panel glass-panel">
        <label for="pdfOrientation">{esc(c["pdf_orientation_label"])}</label>
        <select id="pdfOrientation" aria-label="{esc(c["pdf_orientation_label"])}">
          <option value="auto" selected>{esc(c["orientation_auto"])}</option>
          <option value="portrait">{esc(c["orientation_portrait"])}</option>
          <option value="landscape">{esc(c["orientation_landscape"])}</option>
        </select>
      </div>''')

    elif slug == "compress-image":
        cp = loc["compress_panel"]
        pills = []
        for size_val in ("10", "50", "100", "200", "500", "1024", "custom"):
            active = " active" if size_val == "500" else ""
            if size_val == "1024":
                label = cp["under_1mb"]
            elif size_val == "custom":
                label = cp["custom"]
            else:
                label = cp["under_kb"].replace("{n}", size_val)
            pills.append(f'          <button type="button" class="preset-pill{active}" data-size="{size_val}">{esc(label)}</button>')
        blocks.append(f'''      <div class="settings-panel glass-panel" id="settingsPanel" role="group" aria-labelledby="targetSizeHeading">
        <h2 id="targetSizeHeading">{esc(cp["heading"])}</h2>
        <div class="size-presets" id="sizePresets">
{chr(10).join(pills)}
        </div>
        <div id="customSizeWrapper" style="display:none;">
          <div class="resize-inputs-grid">
            <input type="number" id="customSizeInput" aria-label="{esc(cp["size_aria"])}" min="1" placeholder="{esc(cp["placeholder"])}" />
            <select id="customSizeUnit" aria-label="{esc(cp["unit_aria"])}">
              <option value="KB">KB</option>
              <option value="MB">MB</option>
            </select>
          </div>
        </div>
        <p>{esc(cp["helper"])}</p>
      </div>''')

    if tool["has_quality_slider"]:
        dq = tool["default_quality"]
        blocks.append(f'''      <div class="quality-control glass-panel" id="qualityControl">
        <div class="quality-header">
          <label for="qualitySlider">{esc(c["quality_label"])}</label>
          <span id="qualityValue">{dq}%</span>
        </div>
        <input type="range" id="qualitySlider" min="10" max="100" step="1" value="{dq}" />
      </div>''')

    return "\n".join(blocks)


def render_tool_page(tool: dict, lang: str, loc: dict, all_locales: dict, tools_cfg: dict) -> str:
    slug = tool["slug"]
    td = loc["tools"][slug]
    c = loc["common"]
    domain = tools_cfg["domain"]
    canonical_url = route_url(domain, lang, slug)

    hreflangs = [("x-default", route_url(domain, "en", slug))]
    for l_code in tools_cfg["locales"]:
        hreflangs.append((l_code, route_url(domain, l_code, slug)))

    # JSON-LD: WebApplication, BreadcrumbList, FAQPage, HowTo
    web_app_schema = {
        "@context": "https://schema.org",
        "@type": "WebApplication",
        "name": td["title"],
        "url": canonical_url,
        "applicationCategory": "MultimediaApplication",
        "operatingSystem": "All",
        "browserRequirements": "Requires JavaScript. Requires HTML5 Canvas.",
        "offers": {"@type": "Offer", "price": "0", "priceCurrency": "USD"},
        "description": td["desc"],
    }

    home_url = route_url(domain, lang, "")
    bc_items = [{"@type": "ListItem", "position": 1, "name": "Image Lab Converter", "item": home_url}]
    if slug != "":
        bc_items.append({"@type": "ListItem", "position": 2, "name": td["h1"], "item": canonical_url})
    breadcrumb_schema = {
        "@context": "https://schema.org",
        "@type": "BreadcrumbList",
        "itemListElement": bc_items,
    }

    schemas = [web_app_schema, breadcrumb_schema]

    faqs = td.get("faqs", [])
    if faqs:
        schemas.append({
            "@context": "https://schema.org",
            "@type": "FAQPage",
            "mainEntity": [
                {
                    "@type": "Question",
                    "name": fq["q"],
                    "acceptedAnswer": {"@type": "Answer", "text": fq["a"]},
                }
                for fq in faqs
            ],
        })

    ht = loc["howto"]
    is_compress = tool["mode"] == "compress"
    schemas.append({
        "@context": "https://schema.org",
        "@type": "HowTo",
        "name": ht["compress_title"] if is_compress else ht["convert_title"],
        "step": [
            {"@type": "HowToStep", "name": ht["step1_name"], "text": ht["step1_text"], "url": canonical_url},
            {
                "@type": "HowToStep",
                "name": ht["step2_compress_name"] if is_compress else ht["step2_convert_name"],
                "text": ht["step2_compress_text"] if is_compress else ht["step2_convert_text"],
                "url": canonical_url,
            },
            {"@type": "HowToStep", "name": ht["step3_name"], "text": ht["step3_text"], "url": canonical_url},
        ],
    })

    head_html = render_head(
        lang=lang,
        title=td["title"],
        desc=td["desc"],
        keywords=td.get("keywords", ""),
        og_title=td["title"],
        og_type="website",
        canonical_url=canonical_url,
        hreflangs=hreflangs,
        schemas=schemas,
        asset_version=tools_cfg["asset_version"],
        adsense_client=tools_cfg["adsense_client"],
        is_legal=False,
        loc=loc,
    )

    body_attrs = []
    if tool["mode"] is not None:
        body_attrs.append(f'data-mode="{esc(tool["mode"])}"')
    if tool["target_mime"] is not None:
        body_attrs.append(f'data-target-mime="{esc(tool["target_mime"])}"')
    if tool["target_size"] is not None:
        body_attrs.append(f'data-target-size="{esc(tool["target_size"])}"')
    body_attr_str = (" " + " ".join(body_attrs)) if body_attrs else ""

    if slug == "":
        hero_html = f'''      <div class="hero-content">
        <h1 class="hero-title">{esc(td["h1"])}</h1>
        <p class="hero-subtitle">{esc(td["sub"])}</p>
      </div>'''
    else:
        hero_html = f'      <h1 class="page-title">{esc(td["h1"])}</h1>'

    tabs_html = render_format_tabs(tool, td, lang, loc)
    controls_html = render_tool_controls(tool, loc)
    dz_p_html = f'\n        <p>{esc(td["dz_p"])}</p>' if td.get("dz_p") else ""

    result_header_txt = c["result_success_compress"] if is_compress else c["result_success"]

    rel_links = []
    for r_slug in tool["related_slugs"]:
        r_href = route_href(lang, r_slug)
        r_label = loc["related_labels"].get(r_slug, r_slug)
        rel_links.append(f'        <a href="{esc(r_href)}">{esc(r_label)}</a>')

    faq_items_html = []
    for idx, fq in enumerate(faqs):
        open_cls = " open" if idx == 0 else ""
        expanded = "true" if idx == 0 else "false"
        faq_items_html.append(
            f'          <div class="faq-item{open_cls}">\n'
            f'            <button type="button" class="faq-question" aria-expanded="{expanded}">{esc(fq["q"])}</button>\n'
            f'            <div class="faq-answer">{fq["a"]}</div>\n'
            f'          </div>'
        )
    faq_section_html = ""
    if faq_items_html:
        faq_section_html = f'''
        <div class="faq-section">
          <h2>{esc(c["faq_heading"])}</h2>
{chr(10).join(faq_items_html)}
        </div>'''

    header_html = render_header(lang, slug, True, loc, all_locales)
    footer_html = render_footer(lang, False, loc)
    ad_slot_html = render_ad_slot(tools_cfg["adsense_client"])

    optional_sections = "\n".join(x for x in (tabs_html, controls_html) if x)
    if optional_sections:
        optional_sections = "\n" + optional_sections

    return f'''<!DOCTYPE html>
<html lang="{esc(lang)}">
{head_html}
<body{body_attr_str}>
  <div class="mesh-glow mesh-1" aria-hidden="true"></div>
  <div class="mesh-glow mesh-2" aria-hidden="true"></div>
  <div id="toastContainer" role="status" aria-live="polite" aria-atomic="true"></div>
{header_html}
  <div class="page-container">
    <main>
{hero_html}
      <div class="trust-badge">
        <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
        </svg>
        {esc(loc["trust_badge"])}
      </div>{optional_sections}
      <div class="drop-zone glass-panel" id="dropZone" role="button" tabindex="0" aria-label="{esc(td["dz_h2"])}">
        <div class="icon">
          <svg aria-hidden="true" width="28" height="28" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
        </div>
        <h2>{esc(td["dz_h2"])}</h2>{dz_p_html}
        <button type="button" class="btn-primary" id="btnLocal">
          <svg aria-hidden="true" viewBox="0 0 24 24" width="16" height="16" fill="currentColor" stroke="none"><path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z"/></svg>
          {esc(td["btn_local"])}
        </button>
        <input type="file" id="fileInput" aria-label="{esc(c["upload_aria"])}" accept="{esc(tool["accept"])}" multiple />
      </div>
      <div class="file-gallery" id="fileGallery"></div>
      <div class="convert-action-row">
        <button type="button" class="btn-convert" id="convertBtn">
          <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3v3m6.366-.366-2.12 2.12M21 12h-3m.366 6.366-2.12-2.12M12 21v-3m-6.366.366 2.12-2.12M3 12h3m-.366-6.366 2.12 2.12"/></svg>
          <span id="convertBtnText">{esc(td["cta"])}</span>
        </button>
        <button type="button" class="btn-cancel" id="cancelBtn" hidden>{esc(c["cancel"])}</button>
      </div>
      <div class="progress-container" id="progressContainer" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0" aria-label="{esc(c["progress_aria"])}">
        <div class="progress-fill" id="progressFill"></div>
      </div>
      <div id="progressLabel" class="progress-label" role="status" aria-live="polite" hidden></div>
      <div class="result-card glass-panel" id="resultCard">
        <div class="result-header">
          <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>
          <span class="result-header-text">{esc(result_header_txt)}</span>
        </div>
        <div class="stats">
          <span id="batchCountText"></span>
          <span id="batchSizeOrig"></span>
          <span id="batchSizeNew"></span>
        </div>
        <div class="action-row">
          <button type="button" class="btn-download" id="downloadBtn" style="flex:1">
            <svg aria-hidden="true" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>
            <span id="downloadText">{esc(td["dl_cta"])}</span>
          </button>
          <button type="button" class="btn-copy" id="copyBtn" title="{esc(c["copy_to_clipboard"])}" aria-label="{esc(c["copy_to_clipboard"])}">
            <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>
          </button>
        </div>
      </div>
{ad_slot_html}
      <section class="related-tools glass-panel">
        <h2>{esc(c["related_heading"])}</h2>
{chr(10).join(rel_links)}
      </section>
      <article class="seo-article glass-panel">
      {td["article_html"]}{faq_section_html}
      </article>
    </main>
  </div>
  <canvas id="canvas"></canvas>
{footer_html}
  <script type="module" src="/assets/js/app.js?v={esc(tools_cfg["asset_version"])}"></script>
</body>
</html>
'''


def render_en_only_page(route_cfg: dict, page_data: dict, en_loc: dict, all_locales: dict, tools_cfg: dict) -> str:
    route = route_cfg["route"]
    is_legal = route_cfg["is_legal"]
    domain = tools_cfg["domain"]
    canonical_url = f"{domain}/{route}"

    head_html = render_head(
        lang="en",
        title=page_data["title"],
        desc=page_data["desc"],
        keywords=page_data.get("keywords", ""),
        og_title=page_data.get("og_title", page_data["title"]),
        og_type=route_cfg["og_type"],
        canonical_url=canonical_url,
        hreflangs=[("x-default", canonical_url), ("en", canonical_url)],
        schemas=page_data.get("schemas", []),
        asset_version=tools_cfg["asset_version"],
        adsense_client=tools_cfg["adsense_client"],
        is_legal=is_legal,
        loc=en_loc,
    )
    header_html = render_header("en", route, False, en_loc, all_locales)
    footer_html = render_footer("en", is_legal, en_loc)
    ad_slot_html = "" if is_legal else "\n" + render_ad_slot(tools_cfg["adsense_client"])

    return f'''<!DOCTYPE html>
<html lang="en">
{head_html}
<body>
  <div class="mesh-glow mesh-1" aria-hidden="true"></div>
  <div class="mesh-glow mesh-2" aria-hidden="true"></div>
  <div id="toastContainer" role="status" aria-live="polite" aria-atomic="true"></div>
{header_html}
  <div class="page-container">
    <main>
      {page_data["main_html"]}{ad_slot_html}
    </main>
  </div>
{footer_html}
  <script type="module" src="/assets/js/app.js?v={esc(tools_cfg["asset_version"])}"></script>
</body>
</html>
'''


def render_sitemap(tools_cfg: dict) -> str:
    domain = tools_cfg["domain"]
    lastmod = tools_cfg["lastmod"]
    entries: list[tuple[str, str, str]] = []

    for tool in tools_cfg["tools"]:
        slug = tool["slug"]
        prio = "1.0" if slug == "" else "0.9" if not slug.startswith("compress-") else "0.8"
        freq = "weekly"
        for lang in tools_cfg["locales"]:
            entries.append((route_url(domain, lang, slug), freq, prio if lang == "en" else "0.8"))

    for rc in tools_cfg["en_only_routes"]:
        entries.append((f"{domain}/{rc['route']}", rc["changefreq"], rc["priority"]))

    entries.sort(key=lambda item: item[0])

    url_blocks = []
    for loc_url, freq, prio in entries:
        url_blocks.append(
            f"  <url>\n"
            f"    <loc>{esc(loc_url)}</loc>\n"
            f"    <lastmod>{esc(lastmod)}</lastmod>\n"
            f"    <changefreq>{esc(freq)}</changefreq>\n"
            f"    <priority>{esc(prio)}</priority>\n"
            f"  </url>"
        )
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
        + "\n".join(url_blocks)
        + "\n</urlset>\n"
    )


def render_search_index(tools_cfg: dict, all_locales: dict, en_pages: dict) -> str:
    tools_by_lang: dict[str, list[dict]] = {}
    for lang in tools_cfg["locales"]:
        loc = all_locales[lang]
        mega_map = loc.get("mega_items", {})
        items: list[dict] = []
        for tool in tools_cfg["tools"]:
            slug = tool["slug"]
            td = loc["tools"][slug]
            url = "/" if (lang == "en" and slug == "") else (f"/{lang}" if slug == "" else (f"/{slug}" if lang == "en" else f"/{lang}/{slug}"))
            mega = mega_map.get(slug)
            title = (mega[0] if isinstance(mega, list) and mega else None) or td.get("h1") or td.get("title", "")
            items.append(
                {
                    "slug": slug,
                    "url": url,
                    "title": title,
                    "desc": td.get("sub") or td.get("desc", ""),
                    "keywords": td.get("keywords", ""),
                    "cat": tool.get("category", "popular"),
                    "mode": tool.get("mode") or "",
                }
            )
        tools_by_lang[lang] = items

    blog_items: list[dict] = []
    for rc in tools_cfg["en_only_routes"]:
        route = rc["route"]
        if not route.startswith("blog/"):
            continue
        page_meta = en_pages.get(route, {})
        raw_title = page_meta.get("og_title") or page_meta.get("title") or route
        clean_title = raw_title.split(" | ")[0].strip()
        blog_items.append(
            {
                "url": f"/{route}",
                "title": clean_title,
                "desc": page_meta.get("desc", ""),
                "keywords": page_meta.get("keywords", ""),
                "cat": "blog",
            }
        )

    payload = {"tools": tools_by_lang, "blog": blog_items}
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":")) + "\n"


def build_all(root: Path, check_only: bool = False) -> int:
    data_dir = root / "data"
    tools_cfg = json.loads((data_dir / "tools.json").read_text(encoding="utf-8"))
    en_pages = json.loads((data_dir / "editorial" / "en_pages.json").read_text(encoding="utf-8"))
    all_locales = {
        lang: json.loads((data_dir / "locales" / f"{lang}.json").read_text(encoding="utf-8"))
        for lang in tools_cfg["locales"]
    }

    outputs: dict[Path, str] = {}

    for tool in tools_cfg["tools"]:
        slug = tool["slug"]
        for lang in tools_cfg["locales"]:
            loc = all_locales[lang]
            if lang == "en":
                out_path = root / ("index.html" if slug == "" else f"{slug}/index.html")
            else:
                out_path = root / (f"{lang}/index.html" if slug == "" else f"{lang}/{slug}/index.html")
            outputs[out_path] = render_tool_page(tool, lang, loc, all_locales, tools_cfg)

    for rc in tools_cfg["en_only_routes"]:
        route = rc["route"]
        out_path = root / route / "index.html"
        outputs[out_path] = render_en_only_page(rc, en_pages[route], all_locales["en"], all_locales, tools_cfg)

    outputs[root / "sitemap.xml"] = render_sitemap(tools_cfg)
    outputs[root / "assets" / "data" / "search-index.json"] = render_search_index(tools_cfg, all_locales, en_pages)

    changed = 0
    for out_path, content in sorted(outputs.items()):
        existing = out_path.read_text(encoding="utf-8") if out_path.exists() else None
        if existing != content:
            changed += 1
            if check_only:
                print(f"OUT-OF-DATE: {out_path.relative_to(root)}")
            else:
                out_path.parent.mkdir(parents=True, exist_ok=True)
                out_path.write_text(content, encoding="utf-8")

    if check_only:
        if changed:
            print(f"{changed} file(s) out of date.")
            return 1
        print(f"All {len(outputs)} generated files are up to date.")
        return 0

    print(f"Built {len(outputs)} files ({changed} updated, {len(outputs) - changed} unchanged).")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Build all 212 HTML files and sitemap.xml from data/.")
    parser.add_argument("--check", action="store_true", help="Verify generated output matches disk without writing.")
    parser.add_argument("--root", type=Path, default=ROOT_DEFAULT, help="Repository root directory.")
    args = parser.parse_args()
    return build_all(args.root.resolve(), check_only=args.check)


if __name__ == "__main__":
    raise SystemExit(main())
