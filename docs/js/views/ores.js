// @ts-check
// Атлас руд і вимірів (#/ores[?dim=<id>][&ore=<id>][&y=<N>][&pin=a,b][&tab=special|disabled][&item=<id>], K44 → G10).
// Єдине джерело даних — docs/data/ores.json (tools/extract_ores.py) + 16×16 текстури порід docs/img/strata/ (extract_icons.py --strata).
// Варіант 1 (G10):
//   - на десктопі 2 колонки на 100% висоти екрана без горизонтального скролу;
//   - зліва закріплена вертикальна «шахта Terraria» (небо зверху → бедрок знизу) із реальними текстурами порід,
//     шахтарським сканером глибини Y (hover + клік-фільтр за спаданням густини), зумом і порівнянням 2–3 закріплених руд;
//   - жива світна лінія-виноска linkLine між піком ★ Y на шахті й карткою руди праворуч;
//   - справа чистий скрол-список руд із вертикальними мініатюрами глибини, повними назвами без «…» та інлайн «Пам'яткою шахтаря».
import { h, mount, debounce } from '../core/dom.js';
import { ensureNames, itemIconUrl, itemNameUk } from '../core/store.js';
import { getViewState, setViewState } from '../core/view-state.js';
import {
  buildOreChartCard,
  buildVerticalStage,
  buildMiniStrataSvg,
  computeDensityCurve,
  densityAt,
  summarizeSpawns,
  renderSpawnSummaryBlock,
  canZoom,
  registerStrataMeta,
} from '../components/ore-chart.js';
import {
  CMP_COLORS,
  pinIconSvg,
  buildMiniVerticalSvg,
  renderDimensionShaft,
  drawOreLinkLine,
} from '../components/ore-shaft.js';
import {
  KIND_META,
  kindIconSvg,
  pickOreIcon,
  oreIconEl,
  createModMiniIcon,
  createIconDropdown,
  closeActiveDropdown,
} from '../components/ores-controls.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

/** Прибиральник активних слухачів/ResizeObserver попереднього рендера. @type {(() => void) | null} */
let cleanupDimListeners = null;

/** @returns {Record<string, string>} */
const readParams = () => Object.fromEntries(new URLSearchParams(location.hash.split('?')[1] || ''));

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
  const m10 = n % 10;
  const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return `${n} руда`;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return `${n} руди`;
  return `${n} руд`;
}

/** @param {HTMLElement} el @param {string[]} _p @param {Store} s */
export function render(el, _p, s) {
  closeActiveDropdown();
  cleanupDimListeners?.();
  cleanupDimListeners = null;

  el.className = 'view wide ores-view';
  const oresData = s.oresData || { ores: [], disabled: [], special_sources: [], meta: {} };
  const ores = oresData.ores || [];
  const specials = oresData.special_sources || [];
  const disabled = oresData.disabled || [];
  const meta = oresData.meta || {};
  registerStrataMeta(meta);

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
  const hasUrl = Boolean(par.dim || par.ore || par.tab || par.q || par.mod || par.kind || par.item || par.y || par.pin);
  const saved = getViewState('ores', {
    tab: 'ores', dim: '', ore: '', q: '', kind: '', mod: '', sort: 'depth',
    dimScroll: /** @type {Record<string, number>} */ ({}),
    dimExpanded: /** @type {Record<string, string>} */ ({}),
    dimPinned: /** @type {Record<string, string[]>} */ ({}),
    dimScanY: /** @type {Record<string, number | null>} */ ({}),
    dimZoom: /** @type {Record<string, boolean>} */ ({}),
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
    dimPinned: { ...(saved.dimPinned || {}) },
    dimScanY: { ...(saved.dimScanY || {}) },
    dimZoom: { ...(saved.dimZoom || {}) },
    allListScroll: Number(saved.allListScroll) || 0,
    overviewScroll: Number(saved.overviewScroll) || 0,
  };

  if (state.dim && hasUrl) {
    state.dimScanY[state.dim] = par.y != null ? parseYFilter(par.y) : null;
    state.dimPinned[state.dim] = par.pin
      ? par.pin.split(',').filter((id) => oreById.has(id)).slice(0, 3)
      : [];
  }
  if (par.ore && oreById.has(par.ore)) {
    state.tab = 'ores';
    if (state.dim) state.dimExpanded[state.dim] = par.ore;
  }

  const dimBar = h('div.ores-dim-bar');
  const bodyHost = h('div.ores-body');
  mount(el, dimBar, bodyHost);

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
      dimPinned: state.dimPinned,
      dimScanY: state.dimScanY,
      dimZoom: state.dimZoom,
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
        if (state.dimScanY[state.dim] != null) p.set('y', String(state.dimScanY[state.dim]));
        const pins = (state.dimPinned[state.dim] || []).filter(Boolean);
        if (pins.length) p.set('pin', pins.join(','));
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

  /** @param {ReturnType<typeof createIconDropdown>} kindDd @param {ReturnType<typeof createIconDropdown>} modDd @param {string} dimId */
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
    kindDd.setOptions([
      { value: '', label: 'Усі типи', count: scope.length, icon: () => h('span.ores-dd-ico', null, kindIconSvg('all')) },
      ...Object.entries(KIND_META)
        .filter(([k]) => kindCnt.has(k) || state.kind === k)
        .map(([k, km]) => ({
          value: k,
          label: km.plural,
          count: kindCnt.get(k) || 0,
          icon: () => h('span.ores-dd-ico', null, kindIconSvg(k)),
        })),
    ], state.kind);

    const sortedMods = [...modCnt.entries()].sort((a, b) => a[1].name.localeCompare(b[1].name, 'uk'));
    modDd.setOptions([
      { value: '', label: 'Усі моди', count: sortedMods.length, icon: () => createModMiniIcon(s, '') },
      ...sortedMods.map(([mid, info]) => ({
        value: mid,
        label: info.name,
        count: info.n,
        icon: () => createModMiniIcon(s, mid, info.blocks),
      })),
    ], state.mod);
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

  /** Список блоків руди з лінивим підвантаженням українських назв із names.json. @param {OreEntry} ore */
  const buildBlocksList = (ore) => {
    const listEl = h('ul.ores-blocks-list');
    const draw = () => {
      mount(listEl, (ore.blocks || []).map((b) => {
        const ic = itemIconUrl(s, b);
        return h('li.ores-block-row', null,
          ic ? h('img.ores-block-ic', { src: ic, alt: '', width: 18, height: 18, loading: 'lazy' }) : h('span.ores-block-dot'),
          h('span.ores-block-uk', null, itemNameUk(s, b)),
          h('code.small.muted', null, b));
      }));
    };
    draw();
    if (!s.names) ensureNames(s).then(() => { if (listEl.isConnected) draw(); });
    return listEl;
  };

  // ============================================================================
  // РЕЖИМ A (G10 ВАРІАНТ 1): ВЕРТИКАЛЬНИЙ ГЕОЛОГІЧНИЙ РОЗРІЗ У СТИЛІ TERRARIA
  // Зліва: закріплена шахта + сканер Y + порівняння 2–3 руд + зум.
  // Між колонками: жива світна лінія-виноска linkLine.
  // Справа: чистий скрол-список руд із вертикальними мініатюрами й інлайн «Пам'яткою шахтаря».
  // ============================================================================
  const renderDimensionMode = (/** @type {string} */ dimId) => {
    const dm = dimsMap[dimId];
    const prof = dm?.profile;
    if (!dm || !prof) { state.dim = ''; drawAll(); return; }

    const yMin = prof.y_min;
    const yMax = prof.y_max;
    const dimOres = ores.filter((o) => (o.dims || []).includes(dimId));
    const entries = dimOres.map((o) => {
      const spawns = (o.spawns || []).filter((sp) => sp.dim === dimId);
      const curve = computeDensityCurve(spawns, yMin, yMax, prof.surface_y ?? prof.sea_level ?? null);
      const summary = summarizeSpawns(spawns, spLabels, curve);
      const spans = spawns
        .filter((sp) => sp.y_min != null && sp.y_max != null)
        .map((sp) => ({ yMin: Math.max(yMin, /** @type {number} */ (sp.y_min)), yMax: Math.min(yMax, /** @type {number} */ (sp.y_max)) }));
      return { ore: o, id: o.id, spawns, curve, summary, spans, icon: iconCache.get(o.id) || null };
    });
    const entryById = new Map(entries.map((e) => [e.id, e]));

    // Фоновий профіль «багатства глибин» (скільки активних руд на кожному рівні Y)
    const wStep = Math.max(2, Math.round((yMax - yMin) / 72));
    /** @type {{ y: number, cnt: number }[]} */
    const wealthPts = [];
    let maxWealth = 1;
    for (let y = yMin; y <= yMax; y += wStep) {
      let cnt = 0;
      for (const e of entries) {
        if (!e.curve.surfaceOnly && densityAt(e.curve.points, y) > 0) cnt++;
      }
      if (cnt > maxWealth) maxWealth = cnt;
      wealthPts.push({ y, cnt });
    }

    const countOresAtY = (/** @type {number} */ yVal) => {
      let cnt = 0;
      for (const e of entries) {
        if (!e.curve.surfaceOnly && densityAt(e.curve.points, yVal) > 0) cnt++;
      }
      return cnt;
    };
    const getStratumAtY = (/** @type {number} */ yVal) => (prof.strata || []).find((st) => yVal >= st.y_min && yVal <= st.y_max) || null;

    // Стан поточного виміру
    let pinned = (state.dimPinned[dimId] || []).filter((id) => entryById.has(id)).slice(0, 3);
    state.dimPinned[dimId] = pinned;
    let openOreId = state.dimExpanded[dimId] && entryById.has(state.dimExpanded[dimId]) ? state.dimExpanded[dimId] : '';
    let scanY = state.dimScanY[dimId] != null && state.dimScanY[dimId] >= yMin && state.dimScanY[dimId] <= yMax
      ? /** @type {number} */ (state.dimScanY[dimId])
      : null;
    let zoom = Boolean(state.dimZoom[dimId]);
    let hoverOreId = '';
    /** @type {number | null} */
    let hoverY = null;

    // Якщо руда не вибрана й немає закріплених/сканера, показуємо найзнаковішу руду виміру на шахті з 1-ї секунди
    const defaultHighlightId = (() => {
      const preferred = dimId === 'minecraft:overworld' ? 'minecraft:diamond'
        : dimId === 'allthemodium:mining' ? 'allthemodium:allthemodium'
        : dimId === 'minecraft:the_nether' ? 'minecraft:netherite_scrap'
        : dimId === 'minecraft:the_end' ? 'allthemodium:unobtainium'
        : '';
      return preferred && entryById.has(preferred) ? preferred : (entries[0]?.id || '');
    })();
    if (!openOreId && !pinned.length && scanY == null && !state.q.trim() && !state.kind && !state.mod && defaultHighlightId) {
      openOreId = defaultHighlightId;
      state.dimExpanded[dimId] = openOreId;
    }

    // DOM-каркас Варіанта 1
    const shaftHead = h('div.ores-shaft-head');
    const shaftStage = h('div.ores-shaft-stage');
    const scannerBar = h('div.ores-scanner-bar');
    const shaftPanel = h('section.ores-shaft-panel', { 'aria-label': `Вертикальний геологічний розріз: ${dm.name}` },
      shaftHead, shaftStage, scannerBar);

    const searchInp = /** @type {HTMLInputElement} */ (h('input.ores-search.ores-tb-search', {
      type: 'search',
      value: state.q,
      placeholder: 'Пошук руди, породи або висоти Y (напр. -58)…',
      'aria-label': 'Пошук руд у вимірі або висоти Y',
      oninput: debounce((/** @type {Event} */ e) => {
        state.q = /** @type {HTMLInputElement} */ (e.target).value;
        const parsedY = parseYFilter(state.q);
        if (parsedY != null && parsedY >= yMin && parsedY <= yMax) {
          scanY = parsedY;
          state.dimScanY[dimId] = scanY;
        }
        drawShaft();
        drawList(false);
        scheduleLink();
      }, 110),
    }));
    const kindDd = createIconDropdown({
      ariaLabel: 'Тип руди',
      className: 'ores-tb-sel',
      onChange: (val) => { state.kind = val; drawList(false); scheduleLink(); },
    });
    const modDd = createIconDropdown({
      ariaLabel: 'Мод',
      className: 'ores-tb-sel',
      onChange: (val) => { state.mod = val; drawList(false); scheduleLink(); },
    });
    const sortDd = createIconDropdown({
      ariaLabel: 'Сортування',
      className: 'ores-tb-sel',
      onChange: (val) => { state.sort = val; drawList(false); scheduleLink(); },
    });
    sortDd.setOptions([
      { value: 'depth', label: 'За глибиною Y', icon: () => h('span.ores-dd-ico', null, kindIconSvg('sort_depth')) },
      { value: 'name', label: 'За назвою А–Я', icon: () => h('span.ores-dd-ico', null, kindIconSvg('sort_name')) },
    ], state.sort === 'name' ? 'name' : 'depth');

    const listMetaRow = h('div.ores-list-meta');
    const scanBannerSlot = h('div');
    const listHead = h('div.ores-list-head', null,
      h('div.ores-list-tools', null, searchInp, kindDd.el, modDd.el, sortDd.el),
      listMetaRow,
      scanBannerSlot);

    const listScroll = h('div.ores-list-scroll');
    const listPanel = h('section.ores-list-panel', { 'aria-label': `Список руд: ${dm.name}` }, listHead, listScroll);
    const linkSvg = /** @type {SVGSVGElement} */ (document.createElementNS(SVG_NS, 'svg'));
    linkSvg.setAttribute('class', 'ores-link-svg');
    linkSvg.setAttribute('aria-hidden', 'true');

    const splitStage = h('div.ores-split', null, shaftPanel, listPanel, linkSvg);
    mount(bodyHost, splitStage);

    /** @type {ReturnType<typeof renderDimensionShaft> | null} */
    let shaftGeo = null;
    /** @type {Map<string, { cardEl: HTMLElement, slotEl: HTMLElement }>} */
    const cardRefs = new Map();
    let rafLinkId = 0;

    const getActiveCurves = () => {
      /** @type {{ entry: any, color: string, mode: string }[]} */
      const list = [];
      if (pinned.length) {
        pinned.forEach((id, idx) => {
          const e = entryById.get(id);
          if (e) list.push({ entry: e, color: CMP_COLORS[idx % CMP_COLORS.length], mode: 'pinned' });
        });
        const extra = hoverOreId || openOreId;
        if (extra && entryById.has(extra) && !pinned.includes(extra)) {
          list.push({ entry: entryById.get(extra), color: 'var(--text)', mode: 'preview' });
        }
      } else {
        const focus = hoverOreId || openOreId;
        if (focus && entryById.has(focus)) {
          list.push({
            entry: entryById.get(focus),
            color: CMP_COLORS[0],
            mode: hoverOreId && hoverOreId !== openOreId ? 'hover' : 'selected',
          });
        }
      }
      return list;
    };

    const canZoomNow = () => {
      const ranged = getActiveCurves().filter((c) => !c.entry.curve.surfaceOnly && c.entry.curve.oreMin != null);
      if (!ranged.length) return false;
      const lo = Math.min(...ranged.map((c) => c.entry.curve.oreMin));
      const hi = Math.max(...ranged.map((c) => c.entry.curve.oreMax));
      return ((hi - lo) / Math.max(1, yMax - yMin)) < 0.56;
    };

    const scheduleLink = () => {
      if (rafLinkId) cancelAnimationFrame(rafLinkId);
      rafLinkId = requestAnimationFrame(() => {
        rafLinkId = 0;
        const targetId = hoverOreId || openOreId || (pinned.length === 1 ? pinned[0] : '');
        const ref = targetId ? cardRefs.get(targetId) : null;
        drawOreLinkLine(linkSvg, splitStage, shaftPanel, listScroll, ref?.cardEl, shaftGeo, targetId);
      });
    };

    const setScanY = (/** @type {number | null} */ nextY) => {
      scanY = nextY == null ? null : Math.max(yMin, Math.min(yMax, nextY));
      state.dimScanY[dimId] = scanY;
      // Якщо пошук містив лише число Y, скидаємо його разом зі сканером
      if (scanY == null && parseYFilter(state.q) != null) {
        state.q = '';
        searchInp.value = '';
      }
      persistState();
      drawShaft();
      drawList(false);
      scheduleLink();
    };

    const togglePin = (/** @type {string} */ oreId) => {
      const idx = pinned.indexOf(oreId);
      if (idx >= 0) pinned = pinned.filter((x) => x !== oreId);
      else pinned = [...pinned.slice(-2), oreId];
      state.dimPinned[dimId] = pinned;
      persistState();
      drawShaftHead();
      drawShaft();
      drawList(false);
      scheduleLink();
    };

    const drawScannerBar = () => {
      const yVal = hoverY != null ? hoverY : scanY;
      const locked = hoverY == null && scanY != null;
      scannerBar.className = `ores-scanner-bar${locked ? ' is-locked' : ''}`;
      if (yVal == null) {
        mount(scannerBar,
          h('span.ores-sc-y', null, '⛏ Сканер Y'),
          h('span.ores-sc-rock.is-hint', null, 'Наведіть на розріз — живий скан · клік по глибині фільтрує список справа'));
        return;
      }
      const st = getStratumAtY(yVal);
      const cnt = countOresAtY(yVal);
      const densBits = getActiveCurves()
        .filter((c) => c.mode !== 'preview')
        .map((c) => h('span', { style: { color: c.color } }, `${densityAt(c.entry.curve.points, yVal)}%`));

      mount(scannerBar,
        h('span.ores-sc-y', null, `${locked ? '⛏ Скан ' : ''}Y ${yVal}`),
        h('span.ores-sc-rock', null, st ? st.label : dm.name),
        densBits.length ? h('span.ores-sc-dens', { title: 'Густина вибраної/закріплених руд на цій висоті' }, densBits) : null,
        h('span.ores-sc-cnt', null, oreWord(cnt)),
        locked ? h('span.ores-sc-step', null,
          h('button.ores-sc-btn', { type: 'button', title: 'Глибше −4', onclick: () => setScanY(yVal - 4) }, '−4'),
          h('button.ores-sc-btn', { type: 'button', title: 'Глибше −1', onclick: () => setScanY(yVal - 1) }, '−1'),
          h('button.ores-sc-btn', { type: 'button', title: 'Вище +1', onclick: () => setScanY(yVal + 1) }, '+1'),
          h('button.ores-sc-btn', { type: 'button', title: 'Вище +4', onclick: () => setScanY(yVal + 4) }, '+4'),
          h('button.ores-sc-btn', { type: 'button', title: 'Скинути сканер (Esc)', onclick: () => setScanY(null) }, '✕')) : null);
    };

    const drawShaftHead = () => {
      const zoomOk = canZoomNow();
      if (!zoomOk && zoom) {
        zoom = false;
        state.dimZoom[dimId] = false;
      }
      const subKids = [];
      if (pinned.length) {
        subKids.push(h('span', null, 'Порівняння:'));
        pinned.forEach((id, idx) => {
          const e = entryById.get(id);
          if (!e) return;
          const col = CMP_COLORS[idx % CMP_COLORS.length];
          subKids.push(h('span.ores-cmp-chip', { style: { '--cc': col } },
            h('span.ores-cmp-dot'),
            e.icon ? h('img.ores-cmp-ic', { src: e.icon, alt: '', width: 15, height: 15 }) : null,
            h('span', null, e.ore.name),
            e.curve.peakY != null ? h('span.ores-cmp-pk', null, `★${e.curve.peakY}`) : null,
            h('button.ores-cmp-x', { type: 'button', title: 'Зняти з порівняння', onclick: () => togglePin(id) }, '✕')));
        });
        if (pinned.length < 3) {
          subKids.push(h('span.ores-cmp-more', null, `(+${3 - pinned.length} через `, pinIconSvg(), ')'));
        }
        subKids.push(h('button.ores-clear-btn', {
          type: 'button',
          onclick: () => { pinned = []; state.dimPinned[dimId] = []; persistState(); drawShaftHead(); drawShaft(); drawList(false); scheduleLink(); },
        }, 'Очистити'));
      } else {
        const active = openOreId ? entryById.get(openOreId) : null;
        if (active) {
          subKids.push(h('span.ores-cmp-chip', { style: { '--cc': CMP_COLORS[0] } },
            h('span.ores-cmp-dot'),
            active.icon ? h('img.ores-cmp-ic', { src: active.icon, alt: '', width: 15, height: 15 }) : null,
            h('span', null, active.ore.name),
            active.curve.peakY != null ? h('span.ores-cmp-pk', null, `★ Y ${active.curve.peakY}`) : null));
          subKids.push(h('button.ores-clear-btn.is-ic', {
            type: 'button',
            onclick: () => togglePin(active.id),
          }, pinIconSvg(), 'Закріпити для порівняння'));
        } else {
          subKids.push(h('span', null, prof.summary || `${dm.name} · Y ${yMin}..${yMax}`));
        }
      }

      mount(shaftHead,
        h('div.ores-shaft-top', null,
          h('div.ores-shaft-title-box', null,
            h('h1', null, dm.name),
            h(`span.soc-kind${profileKindCls(prof.kind)}`, null, prof.kind_uk),
            h('span.ores-pill.is-mono', null, `Y ${yMin}..${yMax}`),
            h('span.ores-pill.is-mono', null, oreWord(entries.length))),
          h('div.ores-shaft-controls', null,
            h(`button.ores-tool-btn${zoom ? '.is-active' : ''}`, {
              type: 'button',
              disabled: !zoomOk,
              title: zoomOk ? 'Наблизити до діапазону вибраних руд' : 'Оберіть або закріпіть руду з вужчим діапазоном висот',
              onclick: () => {
                zoom = !zoom;
                state.dimZoom[dimId] = zoom;
                persistState(false);
                drawShaftHead();
                drawShaft();
                scheduleLink();
              },
            }, zoom ? 'Весь вимір' : '🔍 Зум'))),
        h('div.ores-shaft-sub', null, subKids),
        prof.note ? h('div.ores-shaft-note', null, `ℹ ${prof.note}`) : null);
    };

    const drawShaft = () => {
      shaftGeo = renderDimensionShaft(shaftStage, {
        dimId,
        dimName: dm.name,
        prof,
        wealthPts,
        maxWealth,
        activeCurves: getActiveCurves(),
        frontOreId: hoverOreId || openOreId,
        zoom,
        canZoom: canZoomNow(),
        scanY,
        countOresAtY,
        onHoverY: (y) => { hoverY = y; drawScannerBar(); },
        onClickY: (y) => { setScanY(scanY === y ? null : y); },
      });
      drawScannerBar();
    };

    /** Будує інлайн-панель «Пам'ятка шахтаря + міні-табличка жил + блоки» під рядком руди. */
    const buildInlineDrawer = (/** @type {(typeof entries)[number]} */ entry, /** @type {() => void} */ onClose) => {
      const o = entry.ore;
      const modObj = s.modById.get(o.mod);
      const isPinned = pinned.includes(o.id);
      const otherDims = (o.dims || []).filter((did) => did !== dimId && dimsMap[did]);

      return h('div.ores-card-drawer', null,
        h('div.ores-drawer-top', null,
          h('div.ores-drawer-sub', null,
            o.en && o.en !== o.name ? `${o.en} · ` : '',
            KIND_META[o.kind]?.label || o.kind),
          h('div.ores-drawer-acts', null,
            h(`button.ores-tool-btn${isPinned ? '.is-active' : ''}`, {
              type: 'button',
              onclick: (/** @type {MouseEvent} */ e) => { e.stopPropagation(); togglePin(o.id); },
            }, isPinned ? '✓ У порівнянні' : [pinIconSvg(), ' Порівняти']),
            modObj ? h('a.btn.small.primary', { href: `#/mod/${modObj.id}` }, `${modObj.name} →`) : null,
            h('button.ores-tool-btn', {
              type: 'button',
              title: 'Згорнути',
              onclick: (/** @type {MouseEvent} */ e) => { e.stopPropagation(); onClose(); },
            }, 'Згорнути ▴'))),
        entry.summary ? renderSpawnSummaryBlock(entry.summary) : null,
        h('div.ores-drawer-sec', null,
          h('div.ores-drawer-sec-title', null, `Блоки (${(o.blocks || []).length})`),
          buildBlocksList(o),
          o.tag ? h('div.small.muted.ores-tag-row', null, 'Тег: ', h('code', null, `#${o.tag}`)) : null),
        otherDims.length ? h('div.ores-drawer-others', null,
          h('span.small.muted', null, 'Також є у вимірах:'),
          ...otherDims.map((did) => h('button.ores-pill.is-dim', {
            type: 'button',
            onclick: (/** @type {MouseEvent} */ e) => {
              e.stopPropagation();
              state.dim = did;
              state.dimExpanded[did] = o.id;
              drawAll();
            },
          }, `${dimsMap[did].name} →`))) : null);
    };

    const drawList = (restoreScroll = true) => {
      const prevScroll = restoreScroll ? (state.dimScroll[dimId] || 0) : listScroll.scrollTop;
      persistState();
      fillFilterDropdowns(kindDd, modDd, dimId);

      const qY = parseYFilter(state.q);
      const yFilter = scanY != null ? scanY : (qY != null && qY >= yMin && qY <= yMax ? qY : null);
      const ql = qY == null ? state.q.trim().toLowerCase() : '';
      const hasFilter = Boolean(state.q.trim() || state.kind || state.mod || scanY != null);

      let filtered = entries.filter((e) => {
        if (state.kind && e.ore.kind !== state.kind) return false;
        if (state.mod && e.ore.mod !== state.mod) return false;
        if (yFilter != null) {
          if (e.curve.surfaceOnly) return false;
          return densityAt(e.curve.points, yFilter) > 0;
        }
        if (ql) return (searchCache.get(e.id) || '').includes(ql);
        return true;
      });

      if (yFilter != null) {
        filtered = [...filtered].sort((a, b) =>
          (densityAt(b.curve.points, yFilter) - densityAt(a.curve.points, yFilter))
          || a.ore.name.localeCompare(b.ore.name, 'uk'));
      } else if (state.sort === 'name') {
        filtered = [...filtered].sort((a, b) => a.ore.name.localeCompare(b.ore.name, 'uk'));
      } else {
        filtered = [...filtered].sort((a, b) =>
          ((a.ore.kind === 'ore' ? 0 : 1) - (b.ore.kind === 'ore' ? 0 : 1))
          || ((a.curve.peakY ?? a.curve.oreMin ?? 999) - (b.curve.peakY ?? b.curve.oreMin ?? 999))
          || a.ore.name.localeCompare(b.ore.name, 'uk'));
      }

      mount(listMetaRow,
        h('span', null, yFilter != null
          ? `Фільтр Y ${yFilter}: ${oreWord(filtered.length)}`
          : `Показано ${filtered.length} із ${entries.length} · наведи для підсвітки й лінії, клік — Пам'ятка шахтаря`),
        hasFilter ? h('button.ores-clear-btn', {
          type: 'button',
          onclick: () => {
            state.q = '';
            state.kind = '';
            state.mod = '';
            searchInp.value = '';
            scanY = null;
            state.dimScanY[dimId] = null;
            drawShaft();
            drawList(false);
            scheduleLink();
          },
        }, 'Скинути все') : null);

      if (scanY != null) {
        const st = getStratumAtY(scanY);
        mount(scanBannerSlot, h('div.ores-scan-banner', null,
          h('span', null, '⛏ Що можна знайти на ', h('strong', null, `Y ${scanY}`),
            st ? ` (${st.label})` : '', ' — ', h('strong', null, oreWord(filtered.length)), ' за густиною'),
          h('span.ores-sc-step', null,
            h('button.ores-sc-btn', { type: 'button', title: 'Глибше −1', onclick: () => setScanY(/** @type {number} */ (scanY) - 1) }, '−1'),
            h('button.ores-sc-btn', { type: 'button', title: 'Вище +1', onclick: () => setScanY(/** @type {number} */ (scanY) + 1) }, '+1'),
            h('button.ores-clear-btn', { type: 'button', onclick: () => setScanY(null) }, 'Скинути'))));
      } else {
        mount(scanBannerSlot);
      }

      cardRefs.clear();
      if (!filtered.length) {
        mount(listScroll, h('div.empty', null, 'За поточними фільтрами в цьому вимірі руд не знайдено.'));
        return;
      }

      /** Прокручує лише внутрішній контейнер списку руд (не чіпаючи вікно браузера). */
      const scrollCardIntoList = (/** @type {HTMLElement} */ cardEl, smooth = false) => {
        if (listScroll.scrollHeight <= listScroll.clientHeight + 2) return;
        const sr = listScroll.getBoundingClientRect();
        const cr = cardEl.getBoundingClientRect();
        const rowEl = /** @type {HTMLElement} */ (cardEl.querySelector('.ores-card-row') || cardEl);
        const rr = rowEl.getBoundingClientRect();
        const topDelta = rr.top - sr.top;
        const botDelta = cr.bottom - sr.bottom;
        let nextTop = listScroll.scrollTop;
        if (!smooth) {
          nextTop = Math.max(0, listScroll.scrollTop + topDelta - 8);
        } else if (topDelta < 6) {
          nextTop = Math.max(0, listScroll.scrollTop + topDelta - 8);
        } else if (botDelta > -6) {
          const maxShift = Math.max(0, topDelta - 8);
          nextTop = listScroll.scrollTop + Math.min(botDelta + 10, maxShift);
        } else {
          return;
        }
        listScroll.scrollTo({ top: nextTop, behavior: smooth ? 'smooth' : 'auto' });
      };

      /** Плавне інлайн-розгортання / згортання на місці без перерендеру списку й стрибків скролу. */
      const toggleOpen = (/** @type {string} */ targetId, scrollInto = false) => {
        const nextId = openOreId === targetId ? '' : targetId;
        if (openOreId && cardRefs.has(openOreId)) {
          const prev = cardRefs.get(openOreId);
          prev?.cardEl.classList.remove('is-open');
          prev?.cardEl.querySelector('.ores-card-row')?.setAttribute('aria-expanded', 'false');
          if (prev?.slotEl) mount(prev.slotEl);
        }
        openOreId = nextId;
        if (nextId) state.dimExpanded[dimId] = nextId;
        else delete state.dimExpanded[dimId];
        persistState();

        if (nextId && cardRefs.has(nextId)) {
          const cur = cardRefs.get(nextId);
          const ent = entryById.get(nextId);
          if (cur && ent) {
            cur.cardEl.classList.add('is-open');
            cur.cardEl.querySelector('.ores-card-row')?.setAttribute('aria-expanded', 'true');
            mount(cur.slotEl, buildInlineDrawer(ent, () => toggleOpen(nextId, false)));
            if (scrollInto) {
              requestAnimationFrame(() => {
                scrollCardIntoList(cur.cardEl, true);
                scheduleLink();
              });
            }
          }
        }
        drawShaftHead();
        drawShaft();
        scheduleLink();
      };

      const cards = filtered.map((entry) => {
        const o = entry.ore;
        const pinIdx = pinned.indexOf(o.id);
        const isPinned = pinIdx >= 0;
        const pinColor = isPinned ? CMP_COLORS[pinIdx % CMP_COLORS.length] : CMP_COLORS[0];
        const densAtScan = yFilter != null ? densityAt(entry.curve.points, yFilter) : null;
        const yRangeTxt = entry.curve.surfaceOnly
          ? (entry.curve.surfaceKind === 'ocean_floor' ? 'дно водойм' : 'поверхня')
          : `Y ${entry.curve.oreMin}..${entry.curve.oreMax}`;
        const pkTxt = !entry.curve.surfaceOnly && entry.curve.peakY != null ? `пік ${entry.curve.peakY}` : '';
        const maxAir = Math.max(0, ...(entry.summary?.rows || []).map((/** @type {any} */ r) => r.airPct || 0));
        const caveExp = (entry.spawns || []).some((sp) => (sp.special || []).some((k) => k === 'cave_exposed_up' || k === 'cave_exposed_down'));

        const slotEl = h('div.ores-inline-slot');
        const rowEl = h('div.ores-card-row', {
          role: 'button',
          tabindex: '0',
          'aria-expanded': 'false',
          onclick: () => toggleOpen(o.id, true),
          onkeydown: (/** @type {KeyboardEvent} */ e) => {
            if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); toggleOpen(o.id, true); }
          },
        },
        buildMiniVerticalSvg(prof, entry.spans, entry.curve.peakY, { colorVar: pinColor, scanY: yFilter }),
        oreIconEl(entry.icon, 'sm'),
        h('div.ores-card-info', null,
          h('div.ores-card-name', null, o.name),
          h('div.ores-card-sub', null,
            h('span', null, o.mod_name || o.mod),
            o.kind !== 'ore' ? h('span.ores-mini-tag.is-info', null, KIND_META[o.kind]?.label || o.kind) : null,
            maxAir >= 99 ? h('span.ores-mini-tag', null, 'лише в породі') : null,
            caveExp ? h('span.ores-mini-tag.is-info', null, 'у печерах') : null)),
        h('div.ores-card-right', null,
          densAtScan != null ? h('span.ores-dens-pill', { title: `Густина на Y ${yFilter}` }, `${densAtScan}%`) : null,
          h('div.ores-card-ybox', null,
            h('span.ores-card-y', null, yRangeTxt),
            pkTxt ? h('span.ores-card-pk', null, pkTxt) : null),
          h(`button.ores-pin-btn${isPinned ? '.is-pinned' : ''}`, {
            type: 'button',
            style: isPinned ? { '--pin-c': pinColor } : null,
            title: isPinned ? 'Зняти з порівняння' : 'Закріпити на розрізі для порівняння (до 3)',
            'aria-pressed': isPinned ? 'true' : 'false',
            onclick: (/** @type {MouseEvent} */ e) => { e.stopPropagation(); togglePin(o.id); },
          }, pinIconSvg()),
          h('span.ores-chev', { 'aria-hidden': 'true' }, '▾')));

        const cardEl = h(`div.ores-card${isPinned ? '.is-pinned' : ''}`, {
          'data-ore-id': o.id,
          style: isPinned ? { '--pin-c': pinColor } : null,
          onmouseenter: () => {
            if (hoverOreId !== o.id) {
              hoverOreId = o.id;
              drawShaft();
              scheduleLink();
            }
          },
          onmouseleave: () => {
            if (hoverOreId === o.id) {
              hoverOreId = '';
              drawShaft();
              scheduleLink();
            }
          },
        }, rowEl, slotEl);

        cardRefs.set(o.id, { cardEl, slotEl });
        return cardEl;
      });

      mount(listScroll, cards);

      // Відновлюємо розгорнуту руду, якщо вона є у відфільтрованому списку
      if (openOreId && cardRefs.has(openOreId)) {
        const cur = cardRefs.get(openOreId);
        const ent = entryById.get(openOreId);
        if (cur && ent) {
          cur.cardEl.classList.add('is-open');
          cur.cardEl.querySelector('.ores-card-row')?.setAttribute('aria-expanded', 'true');
          mount(cur.slotEl, buildInlineDrawer(ent, () => toggleOpen(openOreId, false)));
        }
      }

      requestAnimationFrame(() => {
        if (restoreScroll && prevScroll > 0) listScroll.scrollTop = prevScroll;
        if (openOreId && cardRefs.has(openOreId)) {
          const curEl = cardRefs.get(openOreId)?.cardEl;
          if (curEl) {
            const sr = listScroll.getBoundingClientRect();
            const rowEl = /** @type {HTMLElement} */ (curEl.querySelector('.ores-card-row') || curEl);
            const rr = rowEl.getBoundingClientRect();
            const rowVisible = rr.top >= sr.top + 4 && rr.bottom <= sr.bottom - 4;
            if (!rowVisible || (restoreScroll && prevScroll === 0)) {
              scrollCardIntoList(curEl, false);
            }
          }
        }
        scheduleLink();
      });
    };

    const onScroll = () => {
      state.dimScroll[dimId] = listScroll.scrollTop;
      persistScrollDebounced();
      scheduleLink();
    };
    const onResize = () => { drawShaft(); scheduleLink(); };
    const onKeyDown = (/** @type {KeyboardEvent} */ e) => {
      if (e.key === 'Escape' && scanY != null) setScanY(null);
    };
    const ro = new ResizeObserver(() => {
      if (!shaftStage.isConnected) { ro.disconnect(); return; }
      drawShaft();
      scheduleLink();
    });

    listScroll.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onResize);
    window.addEventListener('keydown', onKeyDown);
    ro.observe(shaftStage);

    const onHash = () => {
      if (!location.hash.startsWith('#/ores')) {
        cleanupDimListeners?.();
        cleanupDimListeners = null;
      }
    };
    window.addEventListener('hashchange', onHash);

    cleanupDimListeners = () => {
      if (rafLinkId) { cancelAnimationFrame(rafLinkId); rafLinkId = 0; }
      ro.disconnect();
      listScroll.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onResize);
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('hashchange', onHash);
    };

    drawShaftHead();
    drawShaft();
    drawList(true);
  };

  // ============================================================================
  // РЕЖИМ B: «УСІ ВИМІРИ» (список 132 руд зліва + 8 карток із текстурами / вертикальний розріз руди)
  // ============================================================================
  const buildStandaloneOrePanel = (/** @type {OreEntry} */ ore, /** @type {number | null} */ markY) => {
    const card = buildOreChartCard(ore, meta);
    const dims = card?.dimensions || [];
    let dIdx = card ? (card.defaultDimIdx || 0) : 0;
    let zoom = false;

    const chartHost = h('div.ores-drawer-chart');
    const infoHost = h('div.ores-drawer-info');
    const modObj = s.modById.get(ore.mod);
    const blocksList = buildBlocksList(ore);

    const drawParts = () => {
      const dim = dims[dIdx] || dims[0];
      const zoomable = dim ? canZoom(dim) : false;
      const otherDims = (ore.dims || []).filter((did) => dimsMap[did]);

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
          h('div.soc-banner', null,
            h(`span.soc-kind${profileKindCls(dim.profile?.kind)}`, null, dim.profile?.kindUk || 'вимір'),
            h('span.soc-summary', null, dim.profile?.summary || '')),
          buildVerticalStage(dim, zoomable && zoom, { markY }),
          dim.profile?.note ? h('div.soc-note', null, `ℹ ${dim.profile.note}`) : null);
      }

      const spawnBlock = dim?.spawnSummary ? renderSpawnSummaryBlock(dim.spawnSummary) : null;
      mount(infoHost,
        h('div.ores-drawer-head', null,
          h('div.ores-drawer-title-wrap', null,
            oreIconEl(iconCache.get(ore.id) || null, 'lg'),
            h('div', null,
              h('div.ores-drawer-name', null, ore.name),
              ore.en && ore.en !== ore.name ? h('div.small.muted', null, ore.en) : null,
              h('div.ores-hero-pills', { style: { marginTop: '4px' } },
                h('span.ores-pill.is-kind', null, kindIconSvg(ore.kind), KIND_META[ore.kind]?.label || ore.kind),
                h('span.ores-pill.is-mod', null, createModMiniIcon(s, ore.mod, ore.blocks), ore.mod_name || ore.mod)))),
          h('div.ores-drawer-actions', null,
            modObj ? h('a.btn.small.primary', { href: `#/mod/${modObj.id}` }, `${modObj.name} →`) : null)),
        h('div.ores-drawer-sec', null,
          h('div.ores-drawer-sec-title', null, `Спавн · ${dim?.name || ''}`),
          spawnBlock),
        h('div.ores-drawer-sec', null,
          h('div.ores-drawer-sec-title', null, `Блоки (${(ore.blocks || []).length})`),
          blocksList,
          ore.tag ? h('div.small.muted.ores-tag-row', null, 'Тег: ', h('code', null, `#${ore.tag}`)) : null),
        otherDims.length ? h('div.ores-drawer-others', null,
          h('span.small.muted', null, 'Відкрити в шахті виміру:'),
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
    return h('div.ores-inline-drawer.is-standalone', null, chartHost, infoHost);
  };

  const renderAllDimsMode = () => {
    const getFilteredAll = () => {
      const yVal = parseYFilter(state.q);
      const ql = yVal == null ? state.q.trim().toLowerCase() : '';
      return ores.filter((o) => {
        if (state.kind && o.kind !== state.kind) return false;
        if (state.mod && o.mod !== state.mod) return false;
        if (yVal != null) return spawnsAtY(o, yVal, '');
        if (ql) return (searchCache.get(o.id) || '').includes(ql);
        return true;
      }).sort((a, b) => a.name.localeCompare(b.name, 'uk'));
    };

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
    const kindDd = createIconDropdown({ ariaLabel: 'Фільтр за типом руди', onChange: (val) => { state.kind = val; drawAllPanels(true); } });
    const modDd = createIconDropdown({ ariaLabel: 'Фільтр за модом', onChange: (val) => { state.mod = val; drawAllPanels(true); } });
    const filterNote = h('div.ores-filter-bar');
    const listHost = h('div.ores-list');
    const mainHost = h('section.ores-main');

    listHost.addEventListener('scroll', () => { state.allListScroll = listHost.scrollTop; persistScrollDebounced(); }, { passive: true });
    mainHost.addEventListener('scroll', () => { if (!state.ore) { state.overviewScroll = mainHost.scrollTop; persistScrollDebounced(); } }, { passive: true });

    mount(bodyHost, h('div.ores-layout', null,
      h('aside.ores-aside', null, searchInp, h('div.ores-filters', null, kindDd.el, modDd.el), filterNote, listHost),
      mainHost));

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
            drawMainOnly(getFilteredAll());
            requestAnimationFrame(() => { mainHost.scrollTop = state.overviewScroll || 0; });
          },
        }, '← Огляд усіх 8 вимірів');
        mount(mainHost, h('div.ores-detail-nav', null, backBtn), buildStandaloneOrePanel(activeOre, yVal));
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
        buildMiniStrataSvg(prof, dm.y_min, dm.y_max, did),
        prof?.summary ? h('p.small.muted.ores-dcard-sum', null, prof.summary) : null,
        h('div.ores-dcard-icons', null,
          ...preview.map((o) => {
            const u = iconCache.get(o.id);
            return u ? h('img', { src: u, alt: o.name, title: o.name, width: 22, height: 22, loading: 'lazy' }) : null;
          }),
          h('span.ores-dcard-go', null, 'Розріз виміру →')));
      });

      mount(mainHost,
        h('div.ores-head', null,
          h('h1', null, 'Атлас руд і вимірів ATM11'),
          h('p.muted', null, 'Оберіть вимір, щоб відкрити вертикальний геологічний розріз у стилі Terraria зі сканером глибини Y та порівнянням 2–3 руд, або клікніть будь-яку руду в списку зліва.'),
          h('div.ores-stats', null,
            h('span.ores-stat', null, h('b', null, String(ores.length)), ' активних руд'),
            h('span.ores-stat', null, h('b', null, String(meta.active_blocks || 0)), ' блоків'),
            h('span.ores-stat', null, h('b', null, String(dimEntries.length)), ' вимірів'),
            h('span.ores-stat', null, h('b', null, String(specials.length)), ' особливих джерел'),
            h('span.ores-stat', null, h('b', null, String(disabled.length)), ' вимкнено в ATM11')),
          meta.overworld_clones_note ? h('p.small.muted', { style: { margin: '6px 0 0' } }, `ℹ ${meta.overworld_clones_note}`) : null),
        yVal != null ? h('div.ores-y-banner', null, 'Пошук за висотою ', h('strong', null, `Y = ${yVal}`), `: знайдено ${oreWord(filtered.length)} у списку зліва.`) : null,
        h('div.ores-dim-grid', null, dimCards));

      requestAnimationFrame(() => { mainHost.scrollTop = state.overviewScroll || 0; });
    };

    const drawAllPanels = (rebuildList = true) => {
      const keepListScroll = listHost.scrollTop || state.allListScroll || 0;
      persistState();
      fillFilterDropdowns(kindDd, modDd, '');
      const filtered = getFilteredAll();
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
  // ВКЛАДКИ «ОСОБЛИВІ ДЖЕРЕЛА» ТА «ВИМКНЕНО В ATM11»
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
    closeActiveDropdown();
    cleanupDimListeners?.();
    cleanupDimListeners = null;
    drawDimBar();
    if (state.tab === 'special') renderSpecialTab();
    else if (state.tab === 'disabled') renderDisabledTab();
    else if (state.dim) renderDimensionMode(state.dim);
    else renderAllDimsMode();
  };

  drawAll();
}
