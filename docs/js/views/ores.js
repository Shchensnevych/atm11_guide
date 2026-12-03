// @ts-check
// Атлас руд і вимірів (#/ores[?dim=<id>][&ore=<id>][&tab=special|disabled][&item=<id>], K44).
// Єдине джерело даних — docs/data/ores.json (tools/extract_ores.py).
// Варіант 1 + А:
//   - на десктопі верхня смуга 8 вимірів і шапка виміру закріплені, скролиться лише перелік руд;
//   - у режимі конкретного виміру — 100% ширини без дублювання списку зліва, фільтри в шапці,
//     клік по руді плавно розгортає горизонтальний графік густини прямо під рядком без втрати скролу;
//   - 0 обрізань назв «...»; повне збереження позиції прокрутки й розгорнутої руди між переходами.
import { h, mount, debounce } from '../core/dom.js';
import { ensureNames, itemIconUrl, itemNameUk } from '../core/store.js';
import { getViewState, setViewState } from '../core/view-state.js';
import { featIcon, clsIcon } from '../components/feat.js';
import {
  buildOreChartCard,
  buildDimensionChartCard,
  buildHorizontalStage,
  buildMiniStrataSvg,
  renderSpawnSummaryBlock,
  canZoom,
} from '../components/ore-chart.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const MAP_BAR_W = 760;

const KIND_META = /** @type {Record<string, { label: string, plural: string }>} */ ({
  ore: { label: 'Підземна руда', plural: 'Підземні руди' },
  node: { label: 'Ресурсний вузол', plural: 'Ресурсні вузли' },
  geode: { label: 'Жеода', plural: 'Жеоди' },
  crystal: { label: 'Кристал', plural: 'Кристали' },
});

const VARIANT_HINTS = ['deepslate', 'nether', 'end_', 'other_', 'undershale', 'dreadrock', 'blackstone', 'slate_', '_natural'];

/** Активне відкрите меню кастомного дропдауна (портал у body) — гарантує закриття при переходах.
 * @type {(() => void) | null} */
let closeActiveDd = null;

/** Векторні значки для типів руд, опції «Усі» та сортування (тільки currentColor, без жорстких кольорів).
 * @param {string} kind */
function kindIconSvg(kind) {
  const mk = (/** @type {any[]} */ ...kids) => svgEl('svg', { class: `ores-dd-svg is-${kind || 'all'}`, viewBox: '0 0 16 16', 'aria-hidden': 'true' }, ...kids);
  if (kind === 'ore') {
    // 3D-куб руди з вкрапленнями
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
    // Шестигранна жеода з кристалічним ядром
    return mk(
      svgEl('polygon', { points: '8,1.5 13.5,4.7 13.5,11.3 8,14.5 2.5,11.3 2.5,4.7' }),
      svgEl('polygon', { points: '8,4.3 11,6.1 11,9.9 8,11.7 5,9.9 5,6.1' }),
      svgEl('circle', { cx: 8, cy: 8, r: 1.1, fill: 'currentColor', stroke: 'none' }),
    );
  }
  if (kind === 'node') {
    // Ресурсний вузол (ядро з променями буріння)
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
    // Гранчастий кристал
    return mk(
      svgEl('polygon', { points: '8,1.3 12.4,6.4 8,14.7 3.6,6.4' }),
      svgEl('polyline', { points: '3.6,6.4 8,8.2 12.4,6.4' }),
      svgEl('line', { x1: 8, y1: 1.3, x2: 8, y2: 14.7 }),
    );
  }
  if (kind === 'mods_all') {
    // Сітка всіх модів
    return mk(
      svgEl('rect', { x: 2, y: 2, width: 5, height: 5, rx: 1.2 }),
      svgEl('rect', { x: 9, y: 2, width: 5, height: 5, rx: 1.2 }),
      svgEl('rect', { x: 2, y: 9, width: 5, height: 5, rx: 1.2 }),
      svgEl('rect', { x: 9, y: 9, width: 5, height: 5, rx: 1.2 }),
    );
  }
  if (kind === 'sort_depth') {
    // Сортування за глибиною Y
    return mk(
      svgEl('line', { x1: 5, y1: 2.5, x2: 5, y2: 13.5 }),
      svgEl('polyline', { points: '2.5,11 5,13.5 7.5,11' }),
      svgEl('line', { x1: 9.5, y1: 4, x2: 14, y2: 4 }),
      svgEl('line', { x1: 9.5, y1: 8, x2: 13, y2: 8 }),
      svgEl('line', { x1: 9.5, y1: 12, x2: 11.8, y2: 12 }),
    );
  }
  if (kind === 'sort_name') {
    // Сортування за назвою А–Я
    return mk(
      svgEl('line', { x1: 2.5, y1: 4, x2: 13.5, y2: 4 }),
      svgEl('line', { x1: 2.5, y1: 8, x2: 10.5, y2: 8 }),
      svgEl('line', { x1: 2.5, y1: 12, x2: 7.5, y2: 12 }),
    );
  }
  if (kind === 'pack') {
    // Зірочка / налаштування збірки ATM11
    return mk(
      svgEl('polygon', { points: '8,1.6 9.9,5.6 14.3,6.2 11.1,9.3 11.9,13.7 8,11.6 4.1,13.7 4.9,9.3 1.7,6.2 6.1,5.6' }),
    );
  }
  // Усі типи (шари)
  return mk(
    svgEl('polygon', { points: '8,2 14,5.5 8,9 2,5.5' }),
    svgEl('polyline', { points: '2,8.5 8,12 14,8.5' }),
    svgEl('polyline', { points: '2,11.3 8,14.5 14,11.3' }),
  );
}

/** @type {Map<string, { src: string, item: boolean }>} */
const modIconResolved = new Map();

/** Повертає компактну піктограму мода (18×18) із розумною перевіркою широких банерів (як у modLogo).
 * Універсально працює для всіх 22+ модів (квадратний логотип, 3D-предмет, grass_block для minecraft або fallback).
 * @param {Store} s @param {string} modId @param {string[] | undefined} [fallbackBlocks] */
function createModMiniIcon(s, modId, fallbackBlocks) {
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
function createIconDropdown(cfg) {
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
    if (closeActiveDd === closeNoFocus) closeActiveDd = null;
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
    closeActiveDd?.();
    isOpen = true;
    closeActiveDd = closeNoFocus;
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

/** @returns {Record<string, string>} */
const readParams = () => Object.fromEntries(new URLSearchParams(location.hash.split('?')[1] || ''));

/** Вибирає URL 3D-іконки для блоків руди (узгоджено з common.pick_ore_block).
 * @param {Store} s @param {string[] | undefined} blocks */
function pickOreIcon(s, blocks) {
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
function oreIconEl(url, size = 'sm') {
  if (url) {
    const px = size === 'lg' ? 44 : size === 'md' ? 32 : 22;
    return h(`span.ore-ic.${size}`, null, h('img', { src: url, alt: '', width: px, height: px, loading: 'lazy' }));
  }
  return h(`span.ore-ic.${size}.is-fallback`, null, featIcon('ores', 'Руда'));
}

/** Розпізнає числовий фільтр висоти Y («-58», «y -58», «Y: 16»). @param {string} raw @returns {number | null} */
function parseYFilter(raw) {
  const m = /^(?:y\s*[:=]?\s*)?(-?\d{1,3})$/i.exec(String(raw || '').trim());
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) && n >= -128 && n <= 512 ? n : null;
}

/** Стислий діапазон висот руди. @param {OreEntry} ore @param {string} dimId */
function oreRangeLabel(ore, dimId) {
  const spawns = dimId ? (ore.spawns || []).filter((sp) => sp.dim === dimId) : (ore.spawns || []);
  const ranged = spawns.filter((sp) => sp.y_min != null && sp.y_max != null);
  if (!ranged.length) {
    if (spawns.some((sp) => sp.dist === 'ocean_floor')) return 'дно водойм';
    if (spawns.some((sp) => sp.dist === 'surface')) return 'поверхня';
    return 'особливе';
  }
  const lo = Math.min(...ranged.map((sp) => /** @type {number} */ (sp.y_min)));
  const hi = Math.max(...ranged.map((sp) => /** @type {number} */ (sp.y_max)));
  return `Y ${lo}..${hi}`;
}

/** @param {string} kind */
function profileKindCls(kind) {
  return kind === 'cavern' ? '.is-cavern' : kind === 'islands' ? '.is-islands' : kind === 'flat' ? '.is-flat' : '';
}

/** @param {any} lm @param {any} prof */
function lmCls(lm, prof) {
  if (lm.kind === 'ceiling') return ' is-ceiling';
  if (lm.kind === 'surface') return ' is-surface';
  if (lm.kind === 'void') return ' is-void';
  if (lm.kind === 'fluid') return prof?.fluid === 'lava' ? ' is-lava' : ' is-fluid';
  return '';
}

/** @param {OreEntry} ore @param {number} yVal @param {string} dimId */
function spawnsAtY(ore, yVal, dimId) {
  const spawns = dimId ? (ore.spawns || []).filter((sp) => sp.dim === dimId) : (ore.spawns || []);
  return spawns.some((sp) => sp.y_min != null && sp.y_max != null && yVal >= sp.y_min && yVal <= sp.y_max);
}

/** @param {OreEntry} ore @param {Record<string, string>} spLabels */
function oreSearchBlob(ore, spLabels) {
  const hosts = (ore.spawns || []).flatMap((sp) => sp.hosts || []);
  const dims = (ore.spawns || []).map((sp) => sp.dim_uk || '');
  const specs = (ore.spawns || []).flatMap((sp) => (sp.special || []).map((k) => spLabels[k] || k));
  return `${ore.name} ${ore.en || ''} ${ore.material || ''} ${ore.mod_name || ''} ${ore.mod} ${(ore.blocks || []).join(' ')} ${hosts.join(' ')} ${dims.join(' ')} ${specs.join(' ')}`.toLowerCase();
}

/** @param {number} n */
function oreWord(n) {
  const m10 = n % 10; const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} руда`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} руди`;
  return `${n} руд`;
}

/** @param {HTMLElement} el @param {string[]} _p @param {Store} s */
export function render(el, _p, s) {
  closeActiveDd?.();
  el.className = 'view wide ores-view';
  const oresData = s.oresData || { ores: [], disabled: [], special_sources: [], meta: {} };
  const ores = oresData.ores || [];
  const specials = oresData.special_sources || [];
  const disabled = oresData.disabled || [];
  const meta = oresData.meta || {};
  const dimsMap = meta.dims || {};
  const dimEntries = Object.entries(dimsMap);
  const spLabels = meta.special_labels || {};

  if (!ores.length) {
    mount(el, h('div.empty', null, 'Дані про генерацію руд відсутні (docs/data/ores.json). Запустіть tools/extract_ores.py та tools/build_data.py.'));
    return;
  }

  const oreById = new Map(ores.map((o) => [o.id, o]));
  const iconCache = new Map(ores.map((o) => [o.id, pickOreIcon(s, o.blocks)]));
  const searchCache = new Map(ores.map((o) => [o.id, oreSearchBlob(o, spLabels)]));

  const par = readParams();
  const hasUrl = Boolean(par.dim || par.ore || par.tab || par.q || par.mod || par.kind || par.item);
  const saved = getViewState('ores', {
    tab: 'ores', dim: '', ore: '', q: '', kind: '', mod: '', sort: 'depth',
    dimScroll: /** @type {Record<string, number>} */ ({}),
    dimExpanded: /** @type {Record<string, string>} */ ({}),
    allListScroll: 0,
    overviewScroll: 0,
  });

  const initTab = par.tab === 'special' || par.tab === 'disabled'
    ? par.tab
    : (!hasUrl && (saved.tab === 'special' || saved.tab === 'disabled') ? saved.tab : 'ores');
  const initDim = par.dim && dimsMap[par.dim]
    ? par.dim
    : (!hasUrl && saved.dim && dimsMap[saved.dim] ? saved.dim : '');
  const initOre = par.ore && oreById.has(par.ore)
    ? par.ore
    : (!hasUrl && saved.ore && oreById.has(saved.ore) ? saved.ore : '');

  const state = {
    tab: initTab,
    dim: initDim,
    ore: initOre,
    q: par.q != null ? par.q : (hasUrl ? '' : String(saved.q || '')),
    kind: par.kind != null ? par.kind : (hasUrl ? '' : String(saved.kind || '')),
    mod: par.mod != null ? par.mod : (hasUrl ? '' : String(saved.mod || '')),
    sort: String(saved.sort || 'depth'),
    item: par.item || '',
    disQ: '',
    disMod: '',
    specQ: '',
    dimScroll: { ...(saved.dimScroll || {}) },
    dimExpanded: { ...(saved.dimExpanded || {}) },
    allListScroll: Number(saved.allListScroll) || 0,
    overviewScroll: Number(saved.overviewScroll) || 0,
  };

  if (par.ore && oreById.has(par.ore)) {
    state.tab = 'ores';
    if (state.dim) state.dimExpanded[state.dim] = par.ore;
  }

  const dimBar = h('div.ores-dim-bar');
  const bodyHost = h('div.ores-body');
  mount(el, dimBar, bodyHost);

  /** Зберігає фільтри, поточний екран та всі позиції прокрутки (у view-state + URL hash). */
  const persistState = (updateUrl = true) => {
    setViewState('ores', {
      tab: state.tab,
      dim: state.dim,
      ore: state.ore,
      q: state.q,
      kind: state.kind,
      mod: state.mod,
      sort: state.sort,
      dimScroll: state.dimScroll,
      dimExpanded: state.dimExpanded,
      allListScroll: state.allListScroll,
      overviewScroll: state.overviewScroll,
    });
    if (!updateUrl) return;
    const p = new URLSearchParams();
    if (state.tab !== 'ores') {
      p.set('tab', state.tab);
      if (state.tab === 'special' && state.item) p.set('item', state.item);
    } else {
      if (state.dim) {
        p.set('dim', state.dim);
        if (state.dimExpanded[state.dim]) p.set('ore', state.dimExpanded[state.dim]);
      } else if (state.ore) {
        p.set('ore', state.ore);
      }
      if (state.q.trim()) p.set('q', state.q.trim());
      if (state.kind) p.set('kind', state.kind);
      if (state.mod) p.set('mod', state.mod);
    }
    const qs = p.toString();
    const targetHash = `#/ores${qs ? `?${qs}` : ''}`;
    if (location.hash !== targetHash) history.replaceState(null, '', targetHash);
  };
  const persistScrollDebounced = debounce(() => persistState(false), 180);

  /** Фільтрує руди за поточним виміром, пошуком / висотою Y, типом і модом. */
  const getFilteredOres = (dimId = state.dim) => {
    const base = dimId ? ores.filter((o) => (o.dims || []).includes(dimId)) : ores;
    const yVal = parseYFilter(state.q);
    const ql = yVal == null ? state.q.trim().toLowerCase() : '';
    return base.filter((o) => {
      if (state.kind && o.kind !== state.kind) return false;
      if (state.mod && o.mod !== state.mod) return false;
      if (yVal != null) return spawnsAtY(o, yVal, dimId);
      if (ql) return (searchCache.get(o.id) || '').includes(ql);
      return true;
    }).sort((a, b) => a.name.localeCompare(b.name, 'uk'));
  };

  /** Оновлює списки опцій із піктограмами у дропдаунах типу й мода під поточну вибірку виміру.
   * @param {ReturnType<typeof createIconDropdown>} kindDd @param {ReturnType<typeof createIconDropdown>} modDd @param {string} dimId */
  const fillFilterDropdowns = (kindDd, modDd, dimId) => {
    const scope = dimId ? ores.filter((o) => (o.dims || []).includes(dimId)) : ores;
    /** @type {Map<string, number>} */
    const kindCnt = new Map();
    /** @type {Map<string, { name: string, n: number, blocks: string[] }>} */
    const modCnt = new Map();
    for (const o of scope) {
      kindCnt.set(o.kind, (kindCnt.get(o.kind) || 0) + 1);
      const prev = modCnt.get(o.mod);
      modCnt.set(o.mod, { name: o.mod_name || o.mod, n: (prev?.n || 0) + 1, blocks: prev?.blocks || o.blocks || [] });
    }
    const kindOpts = [
      { value: '', label: 'Усі типи', count: scope.length, icon: () => h('span.ores-dd-ico', null, kindIconSvg('all')) },
      ...Object.entries(KIND_META)
        .filter(([k]) => kindCnt.has(k) || state.kind === k)
        .map(([k, km]) => ({
          value: k,
          label: km.plural,
          count: kindCnt.get(k) || 0,
          icon: () => h('span.ores-dd-ico', null, kindIconSvg(k)),
        })),
    ];
    kindDd.setOptions(kindOpts, state.kind);

    const sortedMods = [...modCnt.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name, 'uk'));
    const modOpts = [
      { value: '', label: 'Усі моди', count: sortedMods.length, icon: () => createModMiniIcon(s, '') },
      ...sortedMods.map(([mid, info]) => ({
        value: mid,
        label: info.name,
        count: info.n,
        icon: () => createModMiniIcon(s, mid, info.blocks),
      })),
    ];
    modDd.setOptions(modOpts, state.mod);
  };

  /** Верхня нерухома смуга 8 вимірів + Особливі / Вимкнено. */
  const drawDimBar = () => {
    const dimBtns = [
      h(`button.ores-dpill${state.tab === 'ores' && !state.dim ? '.on' : ''}`, {
        type: 'button',
        onclick: () => { state.tab = 'ores'; state.dim = ''; drawAll(); },
      }, 'Усі виміри', h('span.ores-dcnt', null, String(ores.length))),
      ...dimEntries.map(([did, dm]) => h(`button.ores-dpill${state.tab === 'ores' && state.dim === did ? '.on' : ''}`, {
        type: 'button',
        title: `${dm.name} · Y ${dm.y_min}..${dm.y_max}`,
        onclick: () => { state.tab = 'ores'; state.dim = did; drawAll(); },
      }, dm.name, h('span.ores-dcnt', null, String(dm.ores)))),
    ];
    const extraBtns = [
      h(`button.ores-dpill.is-extra${state.tab === 'special' ? '.on' : ''}`, {
        type: 'button',
        onclick: () => { state.tab = 'special'; drawAll(); },
      }, 'Особливі джерела', h('span.ores-dcnt', null, String(specials.length))),
      h(`button.ores-dpill.is-extra${state.tab === 'disabled' ? '.on' : ''}`, {
        type: 'button',
        onclick: () => { state.tab = 'disabled'; drawAll(); },
      }, 'Вимкнено в ATM11', h('span.ores-dcnt', null, String(disabled.length))),
    ];
    mount(dimBar,
      h('div.ores-dim-group', null, dimBtns),
      h('div.ores-dim-group.is-right', null, extraBtns));
  };

  /** Будує інтерактивну панель горизонтального графіка + деталей однієї руди (спільна для inline-акордеона й картки в «Усі виміри»).
   * @param {OreEntry} ore @param {{ preferredDim?: string | null, markY?: number | null, onClose?: () => void, inline?: boolean }} [opts] */
  const buildOreDetailPanel = (ore, opts = {}) => {
    const card = buildOreChartCard(ore, meta, { preferredDim: opts.preferredDim || null });
    const dims = card?.dimensions || [];
    let dIdx = card ? (card.defaultDimIdx || 0) : 0;
    let zoom = false;

    const chartHost = h('div.ores-drawer-chart');
    const infoHost = h('div.ores-drawer-info');
    const modObj = s.modById.get(ore.mod);

    const blocksList = h('ul.ores-blocks-list');
    const drawBlocks = () => {
      mount(blocksList, (ore.blocks || []).map((b) => {
        const ic = itemIconUrl(s, b);
        return h('li.ores-block-row', null,
          ic ? h('img.ores-block-ic', { src: ic, alt: '', width: 18, height: 18, loading: 'lazy' }) : h('span.ores-block-dot'),
          h('span.ores-block-uk', null, itemNameUk(s, b)),
          h('code.small.muted', null, b));
      }));
    };
    drawBlocks();
    if (!s.names) ensureNames(s).then(() => { if (blocksList.isConnected) drawBlocks(); });

    const drawParts = () => {
      const dim = dims[dIdx] || dims[0];
      const zoomable = dim ? canZoom(dim) : false;
      const otherDims = (ore.dims || []).filter((did) => did !== (opts.preferredDim || '') && dimsMap[did]);

      if (dim) {
        const tabRow = (dims.length > 1 || zoomable)
          ? h('div.soc-tabs-row', null,
            h('div.soc-tabs', null, dims.length > 1
              ? dims.map((/** @type {any} */ d, /** @type {number} */ i) => h(`button.soc-tab${i === dIdx ? '.is-active' : ''}`, {
                type: 'button',
                onclick: () => { dIdx = i; zoom = false; drawParts(); },
              }, h('span.soc-tab-txt', null, d.name)))
              : [h('span.soc-tab.is-active', null, h('span.soc-tab-txt', null, dim.name))]),
            zoomable ? h(`button.soc-zoom${zoom ? '.is-active' : ''}`, {
              type: 'button',
              onclick: () => { zoom = !zoom; drawParts(); },
            }, zoom ? 'Весь вимір' : '🔍 Зум') : null)
          : null;

        mount(chartHost,
          tabRow,
          !opts.inline || (opts.preferredDim && dim.dimId !== opts.preferredDim)
            ? h('div.soc-banner', null,
              h(`span.soc-kind${profileKindCls(dim.profile?.kind)}`, null, dim.profile?.kindUk || 'вимір'),
              h('span.soc-summary', null, dim.profile?.summary || ''))
            : null,
          buildHorizontalStage(dim, zoomable && zoom, { markY: opts.markY }),
          dim.profile?.note ? h('div.soc-note', null, `ℹ ${dim.profile.note}`) : null);
      }

      const spawnBlock = dim?.spawnSummary ? renderSpawnSummaryBlock(dim.spawnSummary) : null;
      mount(infoHost,
        h('div.ores-drawer-head', null,
          h('div.ores-drawer-title-wrap', null,
            oreIconEl(iconCache.get(ore.id) || null, opts.inline ? 'md' : 'lg'),
            h('div', null,
              h('div.ores-drawer-name', null, ore.name),
              ore.en && ore.en !== ore.name ? h('div.small.muted', null, ore.en) : null,
              h('div.ores-hero-pills', { style: { marginTop: '4px' } },
                h('span.ores-pill.is-kind', null, kindIconSvg(ore.kind), KIND_META[ore.kind]?.label || ore.kind),
                h('span.ores-pill.is-mod', null, createModMiniIcon(s, ore.mod, ore.blocks), ore.mod_name || ore.mod)))),
          h('div.ores-drawer-actions', null,
            modObj ? h('a.btn.small.primary', { href: `#/mod/${modObj.id}` }, `${modObj.name} →`) : null,
            opts.onClose ? h('button.btn.small', { type: 'button', title: 'Згорнути', onclick: opts.onClose }, '✕') : null)),
        h('div.ores-drawer-sec', null,
          h('div.ores-drawer-sec-title', null, `Спавн · ${dim?.name || ''}`),
          spawnBlock),
        h('div.ores-drawer-sec', null,
          h('div.ores-drawer-sec-title', null, `Блоки (${(ore.blocks || []).length})`),
          blocksList,
          ore.tag ? h('div.small.muted.ores-tag-row', null, 'Тег: ', h('code', null, `#${ore.tag}`)) : null),
        otherDims.length ? h('div.ores-drawer-others', null,
          h('span.small.muted', null, opts.inline ? 'Також є у вимірах:' : 'Відкрити на карті виміру:'),
          ...otherDims.map((did) => h('button.ores-pill.is-dim', {
            type: 'button',
            onclick: () => {
              state.dim = did;
              state.dimExpanded[did] = ore.id;
              drawAll();
            },
          }, `${dimsMap[did].name} →`))) : null);
    };

    drawParts();
    return h(`div.ores-inline-drawer${opts.inline ? '' : '.is-standalone'}`, null, chartHost, infoHost);
  };

  // ============================================================================
  // РЕЖИМ A: КОНКРЕТНИЙ ВИМІР (100% ширини, без дубля списку зліва, inline-акордеон)
  // ============================================================================
  const renderDimensionMode = (/** @type {string} */ dimId) => {
    const dm = dimsMap[dimId];
    if (!dm) { state.dim = ''; drawAll(); return; }
    const prof = dm.profile;
    const strataTopDown = [...(prof?.strata || [])].sort((a, b) => b.y_max - a.y_max);
    const scopeTotal = ores.filter((o) => (o.dims || []).includes(dimId)).length;

    const searchInp = /** @type {HTMLInputElement} */ (h('input.ores-search.ores-tb-search', {
      type: 'search',
      value: state.q,
      placeholder: 'Пошук руди, породи або висоти Y (напр. 15)…',
      'aria-label': 'Пошук руд у вимірі або висоти Y',
      oninput: debounce((/** @type {Event} */ e) => {
        state.q = /** @type {HTMLInputElement} */ (e.target).value;
        drawDimMapBody(false);
      }, 110),
    }));
    const kindDd = createIconDropdown({
      ariaLabel: 'Тип руди',
      className: 'ores-tb-sel',
      onChange: (val) => { state.kind = val; drawDimMapBody(false); },
    });
    const modDd = createIconDropdown({
      ariaLabel: 'Мод',
      className: 'ores-tb-sel',
      onChange: (val) => { state.mod = val; drawDimMapBody(false); },
    });
    const sortDd = createIconDropdown({
      ariaLabel: 'Сортування',
      className: 'ores-tb-sel',
      onChange: (val) => { state.sort = val; drawDimMapBody(false); },
    });
    sortDd.setOptions([
      { value: 'depth', label: 'За глибиною Y', icon: () => h('span.ores-dd-ico', null, kindIconSvg('sort_depth')) },
      { value: 'name', label: 'За назвою А–Я', icon: () => h('span.ores-dd-ico', null, kindIconSvg('sort_name')) },
    ], state.sort === 'name' ? 'name' : 'depth');

    const statusWrap = h('div.ores-tb-status');
    const strataStrip = strataTopDown.length
      ? h('div.ores-strata-grid', null, strataTopDown.map((st) => {
        const ic = st.block ? itemIconUrl(s, st.block) : null;
        return h('div.ores-stratum', null,
          h(`span.ores-stratum-swatch.soc-st-${st.role || 'stone'}`),
          ic ? h('img.ores-stratum-ic', { src: ic, alt: '', width: 16, height: 16, loading: 'lazy' }) : null,
          h('span.ores-stratum-lbl', null, st.label),
          h('span.ores-stratum-y', null, st.y_min === st.y_max ? `Y ${st.y_min}` : `Y ${st.y_min}..${st.y_max}`));
      }))
      : null;

    const heroCard = h('div.card.ores-dim-hero', null,
      h('div.ores-dim-hero-row', null,
        h('div.ores-dim-title-box', null,
          h('h1', null, dm.name),
          prof ? h(`span.soc-kind${profileKindCls(prof.kind)}`, null, prof.kind_uk) : null,
          h('span.ores-pill', null, `Y ${dm.y_min}..${dm.y_max}`),
          h('span.ores-pill', null, oreWord(scopeTotal))),
        h('div.ores-dim-toolbar', null, searchInp, kindDd.el, modDd.el, sortDd.el, statusWrap)),
      h('div.ores-dim-meta-row', null,
        prof?.summary ? h('span.ores-dim-summary', null, prof.summary) : null,
        prof?.note ? h('span.small.muted', null, `· ℹ ${prof.note}`) : null),
      strataStrip);

    const mapHeadHost = h('div.ores-map-head');
    const mapScrollHost = h('div.ores-map-scroll');
    mapScrollHost.addEventListener('scroll', () => {
      state.dimScroll[dimId] = mapScrollHost.scrollTop;
      persistScrollDebounced();
    }, { passive: true });

    const mapShell = h('div.ores-map-shell', null, mapHeadHost, mapScrollHost);
    mount(bodyHost, heroCard, mapShell);

    /** Оновлює лінійку осі Y та перелік руд у скрол-області; вміє відновлювати scrollTop. */
    const drawDimMapBody = (restoreScroll = true) => {
      const prevScroll = restoreScroll ? (state.dimScroll[dimId] || 0) : mapScrollHost.scrollTop;
      persistState();
      fillFilterDropdowns(kindDd, modDd, dimId);
      const filtered = getFilteredOres(dimId);
      const yVal = parseYFilter(state.q);
      const hasFilter = Boolean(state.q.trim() || state.kind || state.mod);

      mount(statusWrap,
        hasFilter ? h('span.small.muted', null, yVal != null ? `Y = ${yVal}: ${filtered.length}` : `${filtered.length} із ${scopeTotal}`) : null,
        hasFilter ? h('button.ores-clear-btn', {
          type: 'button',
          onclick: () => { state.q = ''; state.kind = ''; state.mod = ''; searchInp.value = ''; drawDimMapBody(false); },
        }, 'Скинути') : null);

      const dimCard = buildDimensionChartCard(dimId, filtered, meta);
      const yMin = dimCard ? dimCard.yMin : dm.y_min;
      const yMax = dimCard ? dimCard.yMax : dm.y_max;
      const span = Math.max(1, yMax - yMin);
      const xOf = (/** @type {number} */ y) => ((Math.max(yMin, Math.min(yMax, y)) - yMin) / span) * MAP_BAR_W;
      const nProf = dimCard?.profile || { strata: [], landmarks: [] };
      const lms = nProf.landmarks || [];
      const markY = yVal != null && yVal >= yMin && yVal <= yMax ? yVal : null;

      // 1) Фіксована лінійка осі Y і легенда орієнтирів (над скрол-списком)
      const axKids = [];
      for (const st of nProf.strata || []) {
        const x1 = xOf(st.yMin);
        axKids.push(svgEl('rect', { class: `soc-st-${st.role || 'stone'}`, x: x1.toFixed(1), y: 14, width: Math.max(1.5, xOf(st.yMax) - x1).toFixed(1), height: 9 },
          svgEl('title', {}, `${st.label} (Y ${st.yMin}..${st.yMax})`)));
      }
      axKids.push(svgEl('rect', { class: 'soc-frame', x: 0, y: 14, width: MAP_BAR_W, height: 9, rx: 2 }));
      for (const l of lms) {
        const cls = lmCls(l, nProf);
        if (cls) {
          const lx = xOf(l.y);
          axKids.push(svgEl('line', { class: `soc-lm-line${cls}`, x1: lx.toFixed(1), y1: 12, x2: lx.toFixed(1), y2: 25 }));
        }
      }
      /** @type {number[]} */
      const chosenAx = [yMin, yMax];
      for (const l of lms) {
        const x = xOf(l.y);
        if (chosenAx.every((ey) => Math.abs(xOf(ey) - x) >= 38)) chosenAx.push(l.y);
      }
      const stepAx = span > 300 ? 64 : span > 160 ? 32 : 16;
      for (let y = Math.ceil(yMin / stepAx) * stepAx; y < yMax; y += stepAx) {
        const x = xOf(y);
        if (chosenAx.every((ey) => Math.abs(xOf(ey) - x) >= 42)) chosenAx.push(y);
      }
      for (const ty of chosenAx.sort((a, b) => a - b)) {
        const x = xOf(ty);
        axKids.push(svgEl('text', { class: 'soc-tick', x: x.toFixed(1), y: 10, 'text-anchor': x < 16 ? 'start' : x > MAP_BAR_W - 16 ? 'end' : 'middle' }, String(ty)));
      }
      if (markY != null) {
        const mx = xOf(markY);
        axKids.push(svgEl('line', { class: 'soc-player-line', x1: mx.toFixed(1), y1: 11, x2: mx.toFixed(1), y2: 27 }));
      }

      const legendItems = lms.map((/** @type {any} */ l) => ({ lm: l, cls: lmCls(l, nProf) })).filter((/** @type {any} */ x) => x.cls);
      const legendEl = (legendItems.length || markY != null)
        ? h('div.soc-dim-legend.ores-map-legend', null,
          ...legendItems.map((/** @type {any} */ { lm, cls }) => h(`span.soc-dim-leg-item${cls.trim() ? `.${cls.trim()}` : ''}`, null,
            h(`span.soc-dim-leg-dot${cls.trim() ? `.${cls.trim()}` : ''}`), `${lm.label} (${lm.y})`)),
          markY != null ? h('span.soc-dim-leg-item.is-player', null, h('span.soc-dim-leg-dot.is-player'), `Фільтр Y ${markY}`) : null,
          h('span.ores-map-hint', null, 'Клік по руді — розгорнути горизонтальний графік густини'))
        : h('div.soc-dim-legend.ores-map-legend', null, h('span.ores-map-hint', null, 'Клік по руді — розгорнути горизонтальний графік густини'));

      mount(mapHeadHost,
        legendEl,
        h('div.ores-map-ruler', null,
          h('span.ores-map-head-col', null, 'Руда / мод'),
          h('span.ores-map-bar', null, svgEl('svg', { viewBox: `0 0 ${MAP_BAR_W} 28`, 'aria-hidden': 'true' }, ...axKids)),
          h('span.ores-map-head-y', null, 'Висота Y')));

      // 2) Перелік руд (тільки він скролиться!) + плавне inline-розгортання на місці без перерендера списку
      if (!dimCard || !dimCard.ores?.length) {
        mount(mapScrollHost, h('div.empty', null, 'За поточними фільтрами в цьому вимірі руд не знайдено.'));
        return;
      }

      const rows = state.sort === 'name'
        ? [...dimCard.ores].sort((a, b) => a.name.localeCompare(b.name, 'uk'))
        : dimCard.ores;

      /** @type {Map<string, { itemEl: HTMLElement, btnEl: HTMLElement, slotEl: HTMLElement }>} */
      const rowRefs = new Map();
      let openOreId = state.dimExpanded[dimId] || '';
      if (openOreId && !rows.some((r) => r.id === openOreId)) openOreId = '';

      /** Вставляє або згортає inline-акордеон без знищення списку й без стрибків прокрутки. */
      const toggleRow = (/** @type {string} */ oreId, scrollInto = false) => {
        const nextId = openOreId === oreId ? '' : oreId;
        if (openOreId && rowRefs.has(openOreId)) {
          const prev = rowRefs.get(openOreId);
          prev?.itemEl.classList.remove('is-open');
          prev?.btnEl.setAttribute('aria-expanded', 'false');
          if (prev?.slotEl) mount(prev.slotEl);
        }
        openOreId = nextId;
        if (nextId) state.dimExpanded[dimId] = nextId;
        else delete state.dimExpanded[dimId];
        persistState();
        if (nextId && rowRefs.has(nextId)) {
          const cur = rowRefs.get(nextId);
          const oreObj = oreById.get(nextId);
          if (cur && oreObj) {
            cur.itemEl.classList.add('is-open');
            cur.btnEl.setAttribute('aria-expanded', 'true');
            const drawer = buildOreDetailPanel(oreObj, {
              preferredDim: dimId,
              markY,
              inline: true,
              onClose: () => toggleRow(nextId, false),
            });
            mount(cur.slotEl, drawer);
            if (scrollInto) {
              requestAnimationFrame(() => cur.itemEl.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
            }
          }
        }
      };

      const itemEls = rows.map((/** @type {any} */ o) => {
        const bKids = [];
        for (const lm of lms) {
          const lx = xOf(lm.y);
          bKids.push(svgEl('line', { class: `soc-lm-line${lmCls(lm, nProf)}`, x1: lx.toFixed(1), y1: 1, x2: lx.toFixed(1), y2: 21 }));
        }
        if (markY != null) {
          const mx = xOf(markY);
          bKids.push(svgEl('line', { class: 'soc-player-line', x1: mx.toFixed(1), y1: 0, x2: mx.toFixed(1), y2: 22 }));
        }
        for (const sp of o.spans || []) {
          const x1 = xOf(sp.yMin);
          const bw = Math.max(4, xOf(sp.yMax) - x1);
          bKids.push(svgEl('rect', { class: 'soc-bar-span', x: x1.toFixed(1), y: 6.5, width: bw.toFixed(1), height: 9, rx: 2.5 }));
        }
        if (o.peakY != null) {
          const px = xOf(o.peakY);
          bKids.push(svgEl('polygon', { class: 'soc-bar-peak', points: `${px.toFixed(1)},3 ${(px + 4).toFixed(1)},11 ${px.toFixed(1)},19 ${(px - 4).toFixed(1)},11` }));
        }
        const yRangeTxt = o.surfaceOnly ? 'поверхня' : `Y ${o.yMin}..${o.yMax}`;
        const slotEl = h('div.ores-inline-slot');
        const btnEl = h('button.ores-map-row', {
          type: 'button',
          'aria-expanded': 'false',
          onclick: () => toggleRow(o.id, true),
        },
        h('span.ores-map-name', null,
          oreIconEl(iconCache.get(o.id) || null, 'sm'),
          h('span.ores-map-name-box', null,
            h('span.ores-map-title', null, o.name),
            h('span.ores-map-mod', null, o.mod || ''))),
        h('span.ores-map-bar', null, svgEl('svg', { viewBox: `0 0 ${MAP_BAR_W} 22`, 'aria-hidden': 'true' }, ...bKids)),
        h('span.ores-map-y', null,
          h('span', null, yRangeTxt),
          h('span.ores-map-chev', { 'aria-hidden': 'true' }, '▾')));
        const itemEl = h('div.ores-map-item', { 'data-ore-id': o.id }, btnEl, slotEl);
        rowRefs.set(o.id, { itemEl, btnEl, slotEl });
        return itemEl;
      });

      mount(mapScrollHost, itemEls);

      // Якщо є збережена або передана з URL розгорнута руда — відкриваємо її
      if (openOreId && rowRefs.has(openOreId)) {
        const targetId = openOreId;
        openOreId = '';
        toggleRow(targetId, false);
      }

      // Відновлення точної позиції прокрутки (або показ рядка з URL згори, щоб було видно і заголовок, і графік)
      requestAnimationFrame(() => {
        if (prevScroll > 0) {
          mapScrollHost.scrollTop = prevScroll;
        } else if (openOreId && rowRefs.has(openOreId)) {
          rowRefs.get(openOreId)?.itemEl.scrollIntoView({ block: 'start' });
        }
      });
    };

    drawDimMapBody(true);
  };

  // ============================================================================
  // РЕЖИМ B: «УСІ ВИМІРИ» (список 132 руд без обрізань зліва + 8 карток / графік справа)
  // ============================================================================
  const renderAllDimsMode = () => {
    const searchInp = /** @type {HTMLInputElement} */ (h('input.ores-search', {
      type: 'search',
      value: state.q,
      placeholder: 'Руда, мод, порода або висота Y (напр. -58)…',
      'aria-label': 'Пошук руд або висоти Y',
      oninput: debounce((/** @type {Event} */ e) => {
        state.q = /** @type {HTMLInputElement} */ (e.target).value;
        drawAllPanels(true);
      }, 110),
    }));
    const kindDd = createIconDropdown({
      ariaLabel: 'Фільтр за типом руди',
      onChange: (val) => { state.kind = val; drawAllPanels(true); },
    });
    const modDd = createIconDropdown({
      ariaLabel: 'Фільтр за модом',
      onChange: (val) => { state.mod = val; drawAllPanels(true); },
    });
    const filterNote = h('div.ores-filter-bar');
    const listHost = h('div.ores-list');
    const mainHost = h('section.ores-main');

    listHost.addEventListener('scroll', () => {
      state.allListScroll = listHost.scrollTop;
      persistScrollDebounced();
    }, { passive: true });
    mainHost.addEventListener('scroll', () => {
      if (!state.ore) {
        state.overviewScroll = mainHost.scrollTop;
        persistScrollDebounced();
      }
    }, { passive: true });

    const aside = h('aside.ores-aside', null,
      searchInp,
      h('div.ores-filters', null, kindDd.el, modDd.el),
      filterNote,
      listHost);
    mount(bodyHost, h('div.ores-layout', null, aside, mainHost));

    /** @type {Map<string, HTMLElement>} */
    const rowMap = new Map();

    const drawMainOnly = (/** @type {OreEntry[]} */ filtered) => {
      const activeOre = state.ore ? oreById.get(state.ore) : null;
      const yVal = parseYFilter(state.q);
      if (activeOre) {
        const backBtn = h('button.btn.small', {
          type: 'button',
          onclick: () => {
            state.ore = '';
            persistState();
            rowMap.forEach((btn) => btn.classList.remove('on'));
            drawMainOnly(getFilteredOres(''));
            requestAnimationFrame(() => { mainHost.scrollTop = state.overviewScroll || 0; });
          },
        }, '← Огляд усіх 8 вимірів');
        mount(mainHost,
          h('div.ores-detail-nav', null, backBtn),
          buildOreDetailPanel(activeOre, { preferredDim: null, markY: yVal, inline: false }));
        mainHost.scrollTop = 0;
        return;
      }

      const hasFilter = Boolean(state.q.trim() || state.kind || state.mod);
      const dimCards = dimEntries.map(([did, dm]) => {
        const inDim = filtered.filter((o) => (o.dims || []).includes(did));
        const prof = dm.profile;
        const preview = (inDim.length ? inDim : ores.filter((o) => (o.dims || []).includes(did))).slice(0, 6);
        return h(`button.card.ores-dcard${hasFilter && !inDim.length ? '.is-dimmed' : ''}`, {
          type: 'button',
          onclick: () => { state.dim = did; drawAll(); },
        },
        h('div.ores-dcard-top', null,
          h('strong.ores-dcard-title', null, dm.name),
          prof ? h(`span.soc-kind${profileKindCls(prof.kind)}`, null, prof.kind_uk) : null),
        h('div.ores-dcard-meta', null,
          h('span', null, `Y ${dm.y_min}..${dm.y_max}`),
          h('span', null, hasFilter ? `${inDim.length} із ${dm.ores} руд` : oreWord(dm.ores))),
        buildMiniStrataSvg(prof, dm.y_min, dm.y_max),
        prof?.summary ? h('p.small.muted.ores-dcard-sum', null, prof.summary) : null,
        h('div.ores-dcard-icons', null,
          ...preview.map((o) => {
            const u = iconCache.get(o.id);
            return u ? h('img', { src: u, alt: o.name, title: o.name, width: 22, height: 22, loading: 'lazy' }) : null;
          }),
          h('span.ores-dcard-go', null, 'Карта виміру →')));
      });

      mount(mainHost,
        h('div.ores-head', null,
          h('h1', null, 'Атлас руд і вимірів ATM11'),
          h('p.muted', null, 'Оберіть вимір для повної карти висот на всю ширину екрана або клікніть будь-яку руду в списку зліва для горизонтального графіка густини. У пошуку можна вводити висоту числом (напр. «-58»).'),
          h('div.ores-stats', null,
            h('span.ores-stat', null, h('b', null, String(ores.length)), ' активних руд'),
            h('span.ores-stat', null, h('b', null, String(meta.active_blocks || 0)), ' блоків'),
            h('span.ores-stat', null, h('b', null, String(dimEntries.length)), ' вимірів'),
            h('span.ores-stat', null, h('b', null, String(specials.length)), ' особливих джерел'),
            h('span.ores-stat', null, h('b', null, String(disabled.length)), ' вимкнено в ATM11')),
          meta.overworld_clones_note ? h('p.small.muted', { style: { margin: '6px 0 0' } }, `ℹ ${meta.overworld_clones_note}`) : null),
        yVal != null ? h('div.ores-y-banner', null, `Пошук за висотою `, h('strong', null, `Y = ${yVal}`), `: знайдено ${oreWord(filtered.length)} у списку зліва.`) : null,
        h('div.ores-dim-grid', null, dimCards));

      requestAnimationFrame(() => { mainHost.scrollTop = state.overviewScroll || 0; });
    };

    const drawAllPanels = (rebuildList = true) => {
      const keepListScroll = listHost.scrollTop || state.allListScroll || 0;
      persistState();
      fillFilterDropdowns(kindDd, modDd, '');
      const filtered = getFilteredOres('');
      const yVal = parseYFilter(state.q);
      const hasFilter = Boolean(state.q.trim() || state.kind || state.mod);

      mount(filterNote,
        h('span.small.muted', null, yVal != null ? `Y = ${yVal} · знайдено ${filtered.length}` : `Показано ${filtered.length} із ${ores.length}`),
        hasFilter ? h('button.ores-clear-btn', {
          type: 'button',
          onclick: () => { state.q = ''; state.kind = ''; state.mod = ''; searchInp.value = ''; drawAllPanels(true); },
        }, 'Скинути') : null);

      if (rebuildList) {
        rowMap.clear();
        mount(listHost, filtered.length
          ? filtered.map((o) => {
            const btn = h(`button.ores-row${state.ore === o.id ? '.on' : ''}`, {
              type: 'button',
              onclick: () => {
                // НЕ перемальовуємо лівий список — позиція скролу лишається на місці!
                const prev = state.ore ? rowMap.get(state.ore) : null;
                prev?.classList.remove('on');
                state.ore = state.ore === o.id ? '' : o.id;
                if (state.ore) rowMap.get(state.ore)?.classList.add('on');
                persistState();
                drawMainOnly(filtered);
                if (window.innerWidth <= 980 && state.ore) mainHost.scrollIntoView({ behavior: 'smooth', block: 'start' });
              },
            },
            oreIconEl(iconCache.get(o.id) || null, 'sm'),
            h('span.ores-row-mid', null,
              h('span.ores-row-name', null, o.name),
              h('span.ores-row-meta', null,
                h('span.ores-row-mod', null, o.mod_name || o.mod),
                h('span.ores-row-y', null, oreRangeLabel(o, '')))));
            rowMap.set(o.id, btn);
            return btn;
          })
          : h('div.small.muted.pad', null, 'Нічого не знайдено.'));

        requestAnimationFrame(() => {
          if (keepListScroll > 0) listHost.scrollTop = keepListScroll;
          else if (state.ore && rowMap.has(state.ore)) rowMap.get(state.ore)?.scrollIntoView({ block: 'center' });
        });
      }
      drawMainOnly(filtered);
    };

    drawAllPanels(true);
  };

  // ============================================================================
  // ВКЛАДКИ «ОСОБЛИВІ ДЖЕРЕЛА» ТА «ВИМКНЕНО В ATM11» (фіксована шапка + власний скрол)
  // ============================================================================
  const renderSpecialTab = () => {
    persistState();
    const specList = h('div.ores-extra-grid');
    const scrollBox = h('div.ores-extra-scroll', null, specList);
    const drawSpec = () => {
      const ql = state.specQ.trim().toLowerCase();
      const rows = specials.filter((sp) => !ql || `${sp.name} ${sp.en || ''} ${sp.mod_name || ''} ${sp.how || ''} ${sp.dim_uk || ''}`.toLowerCase().includes(ql));
      mount(specList, rows.length ? rows.map((sp) => {
        const ic = pickOreIcon(s, sp.blocks);
        const modObj = s.modById.get(sp.mod);
        const hi = state.item && state.item === sp.id;
        return h(`div.card.ores-spec-card${hi ? '.is-hl' : ''}`, null,
          h('div.ores-spec-top', null,
            oreIconEl(ic, 'md'),
            h('div.ores-spec-head', null,
              h('strong', null, sp.name),
              sp.en && sp.en !== sp.name ? h('div.small.muted', null, sp.en) : null)),
          h('div.ores-hero-pills', null,
            sp.dim_uk ? h('span.ores-pill', null, sp.dim_uk) : null,
            modObj ? h('a.ores-pill.is-link', { href: `#/mod/${modObj.id}` }, `${modObj.name} →`) : h('span.ores-pill', null, sp.mod_name || sp.mod)),
          h('p.ores-spec-how', null, sp.how),
          sp.src ? h('div.small.muted', null, `Джерело: ${sp.src}`) : null);
      }) : h('div.empty', null, 'За фільтром нічого не знайдено.'));
    };
    const inp = /** @type {HTMLInputElement} */ (h('input.ores-search', {
      type: 'search',
      value: state.specQ,
      placeholder: 'Фільтр особливих джерел…',
      oninput: (/** @type {Event} */ e) => { state.specQ = /** @type {HTMLInputElement} */ (e.target).value; drawSpec(); },
    }));
    mount(bodyHost,
      h('div.ores-extra-page', null,
        h('div.ores-extra-head', null,
          h('div', null,
            h('h1', null, `Особливі джерела руд (${specials.length})`),
            h('p.muted', null, 'Ресурси, які не генеруються звичайними підземними жилами: метеорити AE2, перетворення рідинами Just Dire Things, структури й спеціальні біоми.')),
          h('div.ores-extra-tools', null, inp)),
        scrollBox));
    drawSpec();
    scrollBox.querySelector('.ores-spec-card.is-hl')?.scrollIntoView({ block: 'center' });
  };

  const renderDisabledTab = () => {
    persistState();
    const disList = h('div.ores-dis-list');
    const scrollBox = h('div.ores-extra-scroll', null, disList);
    /** @type {Map<string, { label: string, modId: string, n: number, blocks: string[] }>} */
    const disModMap = new Map();
    for (const d of disabled) {
      const label = d.mod_name || d.mod || 'Інше';
      const prev = disModMap.get(label);
      disModMap.set(label, { label, modId: prev?.modId || d.mod || '', n: (prev?.n || 0) + 1, blocks: prev?.blocks || d.blocks || [] });
    }
    const disMods = [...disModMap.values()].sort((a, b) => a.label.localeCompare(b.label, 'uk'));
    const drawDis = () => {
      const ql = state.disQ.trim().toLowerCase();
      const rows = disabled.filter((d) => {
        if (state.disMod && (d.mod_name || d.mod || 'Інше') !== state.disMod) return false;
        if (!ql) return true;
        return `${d.name} ${d.en || ''} ${d.mod_name || ''} ${d.reason || ''} ${(d.blocks || []).join(' ')}`.toLowerCase().includes(ql);
      });
      mount(disList, rows.length ? rows.map((d) => h('div.card.ores-dis-row', null,
        h('div.ores-dis-main', null,
          h('strong', null, d.name),
          d.en && d.en !== d.name ? h('span.small.muted', null, ` · ${d.en}`) : null,
          h('div.small.ores-dis-reason', null, d.reason)),
        h('div.ores-dis-meta', null,
          h('span.ores-pill.is-mod', null, createModMiniIcon(s, d.mod || '', d.blocks), d.mod_name || d.mod || 'ATM11'),
          d.blocks?.length ? h('code.small.muted', null, d.blocks.slice(0, 2).join(', ') + (d.blocks.length > 2 ? ` +${d.blocks.length - 2}` : '')) : null)))
        : h('div.empty', null, 'За фільтром нічого не знайдено.'));
    };
    const inp = /** @type {HTMLInputElement} */ (h('input.ores-search', {
      type: 'search',
      value: state.disQ,
      placeholder: 'Пошук серед вимкнених руд…',
      oninput: (/** @type {Event} */ e) => { state.disQ = /** @type {HTMLInputElement} */ (e.target).value; drawDis(); },
    }));
    const disDd = createIconDropdown({
      ariaLabel: 'Фільтр вимкнених за джерелом',
      className: 'ores-dis-sel',
      onChange: (val) => { state.disMod = val; drawDis(); },
    });
    disDd.setOptions([
      { value: '', label: 'Усі джерела', count: disabled.length, icon: () => createModMiniIcon(s, '') },
      ...disMods.map((m) => ({
        value: m.label,
        label: m.label,
        count: m.n,
        icon: () => createModMiniIcon(s, m.modId, m.blocks),
      })),
    ], state.disMod);

    mount(bodyHost,
      h('div.ores-extra-page', null,
        h('div.ores-extra-head', null,
          h('div', null,
            h('h1', null, `Вимкнено у збірці ATM11 (${disabled.length})`),
            h('p.muted', null, 'Ці руди або жеоди є в файлах модів, але в ATM11 їхня генерація вимкнена через KubeJS, конфіги чи порожній тег біомів — копати їх під землею марно.')),
          h('div.ores-extra-tools', null, inp, disDd.el)),
        scrollBox));
    drawDis();
  };

  const drawAll = () => {
    closeActiveDd?.();
    drawDimBar();
    if (state.tab === 'special') renderSpecialTab();
    else if (state.tab === 'disabled') renderDisabledTab();
    else if (state.dim) renderDimensionMode(state.dim);
    else renderAllDimsMode();
  };

  drawAll();
}
