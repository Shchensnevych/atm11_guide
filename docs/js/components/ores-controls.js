// @ts-check
// components/ores-controls.js — спільні піктограми, 3D-іконки руд і доступні портальні
// випадаючі списки з іконками модів і типів руд для Атласу руд (#/ores, K44/G10).
import { h, mount } from '../core/dom.js';
import { itemIconUrl } from '../core/store.js';
import { featIcon, clsIcon } from './feat.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const VARIANT_HINTS = ['deepslate', 'nether', 'end_', 'other_', 'undershale', 'dreadrock', 'blackstone', 'slate_', '_natural'];

export const KIND_META = /** @type {Record<string, { label: string, plural: string }>} */ ({
  ore: { label: 'Підземна руда', plural: 'Підземні руди' },
  node: { label: 'Ресурсний вузол', plural: 'Ресурсні вузли' },
  geode: { label: 'Жеода', plural: 'Жеоди' },
  crystal: { label: 'Кристал', plural: 'Кристали' },
});

/** Активне відкрите меню портального дропдауна. @type {(() => void) | null} */
let activeCloseFn = null;

/** Закриває будь-який відкритий портальний список. */
export function closeActiveDropdown() {
  activeCloseFn?.();
}

/** @param {string} tag @param {Record<string, any>} [attrs] @param {...any} children */
function svgEl(tag, attrs = {}, ...children) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v != null && v !== false) el.setAttribute(k, String(v));
  }
  for (const ch of children.flat()) {
    if (ch == null || ch === false) continue;
    el.append(typeof ch === 'string' ? document.createTextNode(ch) : ch);
  }
  return el;
}

/** Векторні значки для типів руд, опції «Усі» та сортування (тільки currentColor).
 * @param {string} kind */
export function kindIconSvg(kind) {
  const mk = (/** @type {any[]} */ ...kids) => svgEl('svg', { class: `ores-dd-svg is-${kind || 'all'}`, viewBox: '0 0 16 16', 'aria-hidden': 'true' }, ...kids);
  if (kind === 'ore') {
    return mk(
      svgEl('polygon', { points: '8,1.5 14,4.8 14,11.2 8,14.5 2,11.2 2,4.8' }),
      svgEl('polyline', { points: '2,4.8 8,8 14,4.8' }),
      svgEl('line', { x1: 8, y1: 8, x2: 8, y2: 14.5 }),
      svgEl('circle', { cx: 5.1, cy: 9.5, r: 0.9, fill: 'currentColor', stroke: 'none' }),
      svgEl('circle', { cx: 10.9, cy: 9.2, r: 0.9, fill: 'currentColor', stroke: 'none' }),
      svgEl('circle', { cx: 8, cy: 4.9, r: 0.85, fill: 'currentColor', stroke: 'none' }),
    );
  }
  if (kind === 'geode') {
    return mk(
      svgEl('polygon', { points: '8,1.5 13.5,4.7 13.5,11.3 8,14.5 2.5,11.3 2.5,4.7' }),
      svgEl('polygon', { points: '8,4.3 11,6.1 11,9.9 8,11.7 5,9.9 5,6.1' }),
      svgEl('circle', { cx: 8, cy: 8, r: 1.1, fill: 'currentColor', stroke: 'none' }),
    );
  }
  if (kind === 'node') {
    return mk(
      svgEl('circle', { cx: 8, cy: 8, r: 4.8 }),
      svgEl('circle', { cx: 8, cy: 8, r: 1.7, fill: 'currentColor', stroke: 'none' }),
      svgEl('line', { x1: 8, y1: 1.2, x2: 8, y2: 3.2 }),
      svgEl('line', { x1: 8, y1: 12.8, x2: 8, y2: 14.8 }),
      svgEl('line', { x1: 1.2, y1: 8, x2: 3.2, y2: 8 }),
      svgEl('line', { x1: 12.8, y1: 8, x2: 14.8, y2: 8 }),
    );
  }
  if (kind === 'crystal') {
    return mk(
      svgEl('polygon', { points: '8,1.3 12.4,6.4 8,14.7 3.6,6.4' }),
      svgEl('polyline', { points: '3.6,6.4 8,8.2 12.4,6.4' }),
      svgEl('line', { x1: 8, y1: 1.3, x2: 8, y2: 14.7 }),
    );
  }
  if (kind === 'mods_all') {
    return mk(
      svgEl('rect', { x: 2, y: 2, width: 5, height: 5, rx: 1.2 }),
      svgEl('rect', { x: 9, y: 2, width: 5, height: 5, rx: 1.2 }),
      svgEl('rect', { x: 2, y: 9, width: 5, height: 5, rx: 1.2 }),
      svgEl('rect', { x: 9, y: 9, width: 5, height: 5, rx: 1.2 }),
    );
  }
  if (kind === 'sort_depth') {
    return mk(
      svgEl('line', { x1: 5, y1: 2.5, x2: 5, y2: 13.5 }),
      svgEl('polyline', { points: '2.5,11 5,13.5 7.5,11' }),
      svgEl('line', { x1: 9.5, y1: 4, x2: 14, y2: 4 }),
      svgEl('line', { x1: 9.5, y1: 8, x2: 13, y2: 8 }),
      svgEl('line', { x1: 9.5, y1: 12, x2: 11.8, y2: 12 }),
    );
  }
  if (kind === 'sort_name') {
    return mk(
      svgEl('line', { x1: 2.5, y1: 4, x2: 13.5, y2: 4 }),
      svgEl('line', { x1: 2.5, y1: 8, x2: 10.5, y2: 8 }),
      svgEl('line', { x1: 2.5, y1: 12, x2: 7.5, y2: 12 }),
    );
  }
  if (kind === 'pack') {
    return mk(
      svgEl('polygon', { points: '8,1.6 9.9,5.6 14.3,6.2 11.1,9.3 11.9,13.7 8,11.6 4.1,13.7 4.9,9.3 1.7,6.2 6.1,5.6' }),
    );
  }
  return mk(
    svgEl('polygon', { points: '8,2 14,5.5 8,9 2,5.5' }),
    svgEl('polyline', { points: '2,8.5 8,12 14,8.5' }),
    svgEl('polyline', { points: '2,11.3 8,14.5 14,11.3' }),
  );
}

/** Вибирає URL 3D-іконки для блоків руди (узгоджено з common.pick_ore_block).
 * @param {Store} s @param {string[] | undefined} blocks */
export function pickOreIcon(s, blocks) {
  const list = Array.isArray(blocks) ? blocks : [];
  for (const b of list) {
    const p = b.split(':')[1] || b;
    if (!VARIANT_HINTS.some((v) => p.includes(v))) {
      const u = itemIconUrl(s, b);
      if (u) return u;
    }
  }
  for (const b of list) {
    const u = itemIconUrl(s, b);
    if (u) return u;
  }
  return null;
}

/** @param {string | null} url @param {'sm' | 'md' | 'lg'} [size] */
export function oreIconEl(url, size = 'sm') {
  if (url) {
    const px = size === 'lg' ? 44 : size === 'md' ? 32 : 24;
    return h(`span.ore-ic.${size}`, null, h('img', { src: url, alt: '', width: px, height: px, loading: 'lazy' }));
  }
  return h(`span.ore-ic.${size}.is-fallback`, null, featIcon('ores', 'Руда'));
}

/** @type {Map<string, { src: string, item: boolean }>} */
const modIconResolved = new Map();

/** Компактна піктограма мода (18×18) із розумною перевіркою широких банерів (≥ 1.6 → 3D-іконка предмета).
 * @param {Store} s @param {string} modId @param {string[] | undefined} [fallbackBlocks] */
export function createModMiniIcon(s, modId, fallbackBlocks) {
  const wrap = h('span.ores-dd-ico');
  if (!modId) {
    wrap.append(kindIconSvg('mods_all'));
    return wrap;
  }
  const cached = modIconResolved.get(modId);
  if (cached) {
    wrap.append(h(`img.ores-mod-ic${cached.item ? '.is-item' : ''}`, { src: cached.src, alt: '', width: 18, height: 18, loading: 'lazy' }));
    return wrap;
  }

  const m = s.modById.get(modId);
  const itemSrc = (m?.icons || []).map((x) => s.items?.[x]?.img).find(Boolean)
    || itemIconUrl(s, `${modId}:grass_block`)
    || (fallbackBlocks ? pickOreIcon(s, fallbackBlocks) : null)
    || '';
  const logoSrc = m?.logo || '';
  const clsId = m?.cls?.[0] || '';
  const color = clsId ? (s.classById?.get(clsId)?.color || 'var(--muted)') : 'var(--accent)';

  const putFallback = () => {
    mount(wrap, clsId ? (clsIcon(clsId, color) || kindIconSvg('pack')) : kindIconSvg('pack'));
  };

  const src = logoSrc || itemSrc;
  if (!src) {
    putFallback();
    return wrap;
  }

  let swapped = !logoSrc;
  const img = /** @type {HTMLImageElement} */ (h(`img.ores-mod-ic${swapped ? '.is-item' : ''}`, { src, alt: '', width: 18, height: 18, loading: 'lazy' }));
  const swapToItem = () => {
    if (swapped || !itemSrc) return false;
    swapped = true;
    img.classList.add('is-item');
    img.src = itemSrc;
    modIconResolved.set(modId, { src: itemSrc, item: true });
    return true;
  };
  const checkBanner = () => {
    if (!swapped && img.naturalHeight > 0) {
      const ratio = img.naturalWidth / img.naturalHeight;
      if (ratio >= 1.6 && itemSrc) { swapToItem(); return; }
      if (ratio >= 2.2 && !itemSrc) { putFallback(); return; }
      modIconResolved.set(modId, { src: logoSrc, item: false });
    } else if (swapped && img.naturalWidth > 0) {
      modIconResolved.set(modId, { src: itemSrc, item: true });
    }
  };
  img.addEventListener('load', checkBanner);
  img.addEventListener('error', () => { if (!swapToItem()) putFallback(); });
  if (img.complete && img.naturalWidth > 0) checkBanner();
  wrap.append(img);
  return wrap;
}

/** Доступний кастомний випадаючий список із піктограмами (портал у document.body, без обрізання overflow).
 * @typedef {{ value: string, label: string, count?: number | string | null, icon?: () => HTMLElement | SVGElement }} DdOption
 * @param {{ ariaLabel: string, className?: string, onChange: (val: string) => void }} cfg */
export function createIconDropdown(cfg) {
  /** @type {DdOption[]} */
  let options = [];
  let curValue = '';
  let isOpen = false;
  let activeIdx = 0;
  /** @type {HTMLElement | null} */
  let menuEl = null;
  /** @type {(() => void) | null} */
  let detachGlobal = null;

  const icoSlot = h('span.ores-dd-ico-slot');
  const lblSlot = h('span.ores-dd-label');
  const cntSlot = h('span.ores-dd-cnt');
  const chev = h('span.ores-dd-chev', { 'aria-hidden': 'true' }, '▾');

  const btn = /** @type {HTMLButtonElement} */ (h(`button.ores-dd-btn${cfg.className ? `.${cfg.className.split(/\s+/).join('.')}` : ''}`, {
    type: 'button',
    'aria-haspopup': 'listbox',
    'aria-expanded': 'false',
    'aria-label': cfg.ariaLabel,
  }, icoSlot, lblSlot, cntSlot, chev));

  const renderTrigger = () => {
    const cur = options.find((o) => o.value === curValue) || options[0];
    mount(icoSlot, cur?.icon ? cur.icon() : null);
    lblSlot.textContent = cur ? cur.label : '';
    const hasCnt = cur && cur.count != null && cur.count !== '';
    cntSlot.textContent = hasCnt ? `(${cur.count})` : '';
    cntSlot.hidden = !hasCnt;
    btn.classList.toggle('is-filtered', Boolean(curValue));
    btn.title = cur ? `${cur.label}${hasCnt ? ` (${cur.count})` : ''}` : cfg.ariaLabel;
  };

  const close = (restoreFocus = false) => {
    if (!isOpen) return;
    isOpen = false;
    btn.setAttribute('aria-expanded', 'false');
    btn.classList.remove('is-open');
    if (menuEl) { menuEl.remove(); menuEl = null; }
    if (detachGlobal) { detachGlobal(); detachGlobal = null; }
    if (activeCloseFn === closeNoFocus) activeCloseFn = null;
    if (restoreFocus && btn.isConnected) btn.focus();
  };
  const closeNoFocus = () => close(false);

  const selectValue = (/** @type {string} */ val) => {
    const changed = val !== curValue;
    curValue = val;
    renderTrigger();
    close(true);
    if (changed) cfg.onChange(val);
  };

  const positionMenu = () => {
    if (!menuEl || !btn.isConnected) { close(false); return; }
    const r = btn.getBoundingClientRect();
    const spaceBelow = window.innerHeight - r.bottom - 10;
    const spaceAbove = r.top - 10;
    const openUp = spaceBelow < 190 && spaceAbove > spaceBelow;
    const maxH = Math.max(150, Math.min(340, openUp ? spaceAbove : spaceBelow));
    const minW = Math.max(Math.round(r.width), 216);
    const maxW = Math.min(340, window.innerWidth - 16);
    menuEl.style.minWidth = `${minW}px`;
    menuEl.style.maxWidth = `${maxW}px`;
    menuEl.style.maxHeight = `${Math.round(maxH)}px`;
    if (openUp) {
      menuEl.style.bottom = `${Math.round(window.innerHeight - r.top + 4)}px`;
      menuEl.style.top = 'auto';
    } else {
      menuEl.style.top = `${Math.round(r.bottom + 4)}px`;
      menuEl.style.bottom = 'auto';
    }
    const mr = menuEl.getBoundingClientRect();
    const w = Math.max(minW, Math.round(mr.width));
    const left = Math.max(8, Math.min(Math.round(r.left), window.innerWidth - w - 8));
    menuEl.style.left = `${left}px`;
  };

  const highlightIdx = (/** @type {number} */ idx) => {
    if (!menuEl || !options.length) return;
    activeIdx = Math.max(0, Math.min(options.length - 1, idx));
    const items = menuEl.querySelectorAll('.ores-dd-opt');
    items.forEach((el, i) => el.classList.toggle('is-active', i === activeIdx));
    const cur = /** @type {HTMLElement | undefined} */ (items[activeIdx]);
    cur?.scrollIntoView({ block: 'nearest' });
  };

  const open = () => {
    if (isOpen || !options.length) return;
    activeCloseFn?.();
    isOpen = true;
    activeCloseFn = closeNoFocus;
    btn.setAttribute('aria-expanded', 'true');
    btn.classList.add('is-open');
    activeIdx = Math.max(0, options.findIndex((o) => o.value === curValue));

    menuEl = h('div.ores-dd-menu', { role: 'listbox', 'aria-label': cfg.ariaLabel },
      options.map((opt, idx) => {
        const sel = opt.value === curValue;
        const hasCnt = opt.count != null && opt.count !== '';
        return h(`button.ores-dd-opt${sel ? '.is-selected' : ''}${idx === activeIdx ? '.is-active' : ''}`, {
          type: 'button',
          role: 'option',
          'aria-selected': sel ? 'true' : 'false',
          onmouseenter: () => highlightIdx(idx),
          onclick: (/** @type {MouseEvent} */ e) => { e.stopPropagation(); selectValue(opt.value); },
        },
        opt.icon ? opt.icon() : null,
        h('span.ores-dd-opt-lbl', null, opt.label),
        hasCnt ? h('span.ores-dd-opt-cnt', null, String(opt.count)) : null,
        sel ? h('span.ores-dd-opt-chk', { 'aria-hidden': 'true' }, '✓') : null);
      }));

    document.body.append(menuEl);
    positionMenu();
    highlightIdx(activeIdx);

    const onDown = (/** @type {MouseEvent} */ e) => {
      const t = /** @type {Node} */ (e.target);
      if (btn.contains(t) || menuEl?.contains(t)) return;
      close(false);
    };
    const onKey = (/** @type {KeyboardEvent} */ e) => {
      if (e.key === 'Escape') { e.preventDefault(); close(true); }
      else if (e.key === 'ArrowDown') { e.preventDefault(); highlightIdx(activeIdx + 1); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); highlightIdx(activeIdx - 1); }
      else if (e.key === 'Home') { e.preventDefault(); highlightIdx(0); }
      else if (e.key === 'End') { e.preventDefault(); highlightIdx(options.length - 1); }
      else if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const opt = options[activeIdx];
        if (opt) selectValue(opt.value);
      } else if (e.key === 'Tab') {
        close(false);
      }
    };
    const onScroll = (/** @type {Event} */ e) => {
      if (menuEl && e.target instanceof Node && menuEl.contains(e.target)) return;
      close(false);
    };
    const onResize = () => close(false);

    document.addEventListener('pointerdown', onDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('hashchange', onResize);
    detachGlobal = () => {
      document.removeEventListener('pointerdown', onDown, true);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('hashchange', onResize);
    };
  };

  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (isOpen) close(false);
    else open();
  });
  btn.addEventListener('keydown', (e) => {
    if (!isOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Enter' || e.key === ' ')) {
      e.preventDefault();
      open();
    }
  });

  return {
    el: btn,
    /** @param {DdOption[]} nextOptions @param {string} nextVal */
    setOptions(nextOptions, nextVal) {
      options = nextOptions;
      curValue = nextVal;
      renderTrigger();
      if (isOpen) close(false);
    },
    close: closeNoFocus,
  };
}
