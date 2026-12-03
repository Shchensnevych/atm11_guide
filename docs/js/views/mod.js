// @ts-check
// Сторінка мода: опис, класи, етапи, синергії, залежності, глави квестів і віхи карти, де він згадується.
import { h, mount } from '../core/dom.js';
import { modBadges, stageBadge } from '../components/badge.js';
import { modLogo, modLinks } from '../components/modcard.js';
import { spoiler } from '../components/spoiler.js';
import { featRow } from '../components/feat.js';
import { itemList } from '../components/items.js';
import { hiddenWhy } from '../core/fmt.js';
import { loadKeys, syncBridgeOptions, getActiveBridgeBase, analyze } from '../core/keys-model.js';
import { modKeysBlock } from '../components/keys-list.js';
import { getModBackTarget } from '../core/view-state.js';
import { buildOreChartCard, buildDimensionChartCard, oreChartAccordion, renderSpawnSummaryBlock } from '../components/ore-chart.js';
import { itemIconUrl } from '../core/store.js';

/** @param {HTMLElement} el @param {string[]} p @param {Store} s */
export function render(el, [id], s) {
  el.classList.add('narrow');
  const m = s.modById.get(id);
  if (!m) { mount(el, h('div.empty', null, `Мод «${id}» не знайдено. `, h('a', { href: '#/mods' }, 'До довідника'))); return; }
  const back = getModBackTarget();
  const chapters = s.chapters.chapters.filter((c) => c.mods?.includes(id) || c.file === m.chapter);
  const nodes = s.roadmap.nodes.filter((n) => n.mods?.includes(id));
  const deps = (m.deps || []).filter((d) => s.modById.has(d));
  const users = s.dependents.get(id) || [];
  const addons = s.mods.filter((x) => x.parent === id).map((x) => x.id);
  const parent = m.parent ? s.modById.get(m.parent) : null;
  const lore = (s.lore || []).filter((l) => l.mod === id);
  const modOres = (s.oresData?.ores || []).filter((o) => o.mod === id);
  const modOreSpecial = (s.oresData?.special_sources || []).filter((o) => o.mod === id);
  const modOreDisabled = (s.oresData?.disabled || []).filter((o) => o.mod === id);
  const miningLayers = id === 'allthemodium' ? (s.oresData?.meta?.mining_layers || []) : [];
  const hasOreSection = modOres.length > 0 || modOreSpecial.length > 0 || modOreDisabled.length > 0 || miningLayers.length > 0;
  const c = m.counts || {};
  const keysBox = h('div');                                  // блок «Клавіші» — ліниво з data/keys.json (+ власний options.txt)
  const drawModKeys = () => {
    loadKeys().then((kd) => {
      if (keysBox.isConnected) mount(keysBox, modKeysBlock(s, kd, id, analyze(kd.keys, new Set(['game', 'held', 'vehicle', 'gui', 'debug']))));
    }).catch(() => {});
  };
  drawModKeys();
  const bridgeBase = getActiveBridgeBase();
  if (bridgeBase) {
    fetch(`${bridgeBase}/api/state`).then((r) => (r.ok ? r.json() : null)).then((d) => {
      if (d?.keyBinds && syncBridgeOptions(d.keyBinds, d.keyStats?.sig)) drawModKeys();
    }).catch(() => {});
  }
  mount(el,
    h('div', { style: { marginBottom: '12px' } },
      h('a.btn.small', { href: back.href, style: { display: 'inline-flex', alignItems: 'center', gap: '6px', textDecoration: 'none' } }, back.label)),
    h('div', { style: { display: 'flex', gap: '18px', alignItems: 'center', marginBottom: '16px' } },
      modLogo(s, m, true),
      h('div', null, h('h1', null, m.name), modBadges(s, m),
        parent ? h('div.mod-parent', null, '↳ доповнення до ', h('a', { href: `#/mod/${parent.id}` }, parent.name)) : null,
        m.features?.length ? h('div', { style: { marginTop: '8px' } }, featRow(m.features, (m.dims || []).map((d) => d.name), true)) : null,
        m.auto ? h('div.small.muted', { style: { marginTop: '6px' } }, 'Опис ще не написано — клас визначено автоматично.') : null)),
    m.uk ? h('p', { style: { fontSize: '1.05rem' } }, m.uk) : null,
    m.verify ? h('p.draft', null, '⚑ Чернетка: частину фактів не вдалося підтвердити даними збірки (jar, конфіги, квести).') : null,
    m.icons?.length ? itemList(s, m.icons) : null,
    m.what?.length ? h('ul', null, m.what.map((w) => h('li', null, w))) : null,
    m.dims?.length ? h('div.section', null, h('h2', null, 'Виміри'), h('ul', null, m.dims.map((d) => h('li', null, d.name, ' ', h('code.small.muted', null, d.id))))) : null,
    m.stage?.length ? h('div.badges', null, h('span.small.muted', null, 'Етапи: '), m.stage.map((x) => stageBadge(s, x))) : null,
    m.book ? h('p.small', { style: { marginTop: '10px' } }, h('span.muted', null, '📖 Книга в грі: '), m.book) : null,
    (() => { const bs = s.branches.filter((b) => (b.mods || []).includes(id)); return bs.length ? h('p.small', null, h('span.muted', null, '🌿 Гілка: '), bs.map((b, i) => [i ? ' · ' : '', h('a', { href: `#/branch/${b.id}` }, b.title)])) : null; })(),
    // власні синергії + зворотні (synergy_in — синергії інших модів з цим, build_data; один механізм — один запис, G6b)
    (m.synergy?.length || m.synergy_in?.length) ? h('div.section', null, h('h2', null, 'Синергії'),
      h('ul.list-clean', null, [...(m.synergy || []), ...(m.synergy_in || []).map((x) => ({ ...x, back: true }))].map((x) => h('li', null, h('a', { href: `#/mod/${x.mod}` }, s.modById.get(x.mod)?.name || x.mod), ' — ', x.why,
        x.back ? h('span.small.muted', { title: 'Запис з опису іншого мода' }, ' (з опису ', s.modById.get(x.mod)?.name || x.mod, ')') : null,
        x.src ? h('div.small.muted', null, 'Джерело: ', x.src) : null,
        x.ingame ? h('div.small', { style: { color: 'var(--warn)' } }, '⚑ Перевірити в грі: ', x.ingame) : null)))) : null,
    m.tips?.length ? h('div.section', null, h('h2', null, 'Поради'), h('ul', null, m.tips.map((t) => h('li', null, t)))) : null,
    lore.length ? h('div.section', null, h('h2', null, '📜 Лор і бестіарій світу'),
      lore.map((l) => h('div.card', { style: { marginBottom: '12px' } },
        lore.length > 1 ? h('h3', { style: { marginBottom: '6px' } }, l.title) : null,
        h('p', { style: { margin: '0 0 8px' } }, l.summary),
        l.canon?.length ? h('ul', { style: { margin: '0 0 8px' } }, l.canon.map((p) => h('li', null, p))) : null,
        l.theories?.length ? h('div.small.muted', { style: { marginTop: '6px' } }, h('strong', null, 'Теорії спільноти: '), l.theories.join(' ')) : null,
        l.atm11 ? h('div.small.muted', { style: { marginTop: '6px' } }, h('strong', null, 'У збірці ATM11: '), l.atm11) : null))) : null,
    hasOreSection ? renderModOres(s, id, modOres, modOreSpecial, modOreDisabled, miningLayers) : null,
    m.spoiler ? spoiler(h('p', null, m.spoiler)) : null,
    keysBox,
    addons.length ? h('div.section', null, h('h2', null, 'Доповнення'), modLinks(s, addons)) : null,
    nodes.length ? h('div.section', null, h('h2', null, 'На дорожній карті'),
      h('div.badges', null, nodes.map((n) => h('a.badge', { href: `#/roadmap?node=${n.id}`, style: { '--c': s.classById.get(n.lane)?.color } }, n.title)),
        h('a.badge', { href: `#/roadmap?mod=${id}`, style: { '--c': 'var(--accent)' } }, '✦ підсвітити всі віхи мода'))) : null,
    chapters.length ? h('div.section', null, h('h2', null, 'Глави квестів'),
      h('div.badges', null, chapters.filter((ch) => !ch.hidden).map((ch) => h('a.badge', { href: `#/chapter/${ch.file}`, style: { '--c': 'var(--accent)' } }, ch.title))),
      chapters.some((ch) => ch.hidden) ? h('div.badges', null, h('span.small.muted', null, 'Приховані в грі: '),
        chapters.filter((ch) => ch.hidden).map((ch) => h('a.badge.ghost', { href: `#/chapter/${ch.file}`, title: hiddenWhy(ch) }, ch.title))) : null) : null,
    h('div.section', null, h('h2', null, 'Технічне'),
      h('dl.kv', null,
        dt('ID', h('code', null, m.id)), dt('Версія', m.version || '—'), dt('Автори', m.authors || '—'),
        dt('Опис автора', m.desc_en || '—'),
        dt('Вміст', `предметів ${c.item || 0}, блоків ${c.block || 0}, істот ${c.entity || 0}, ефектів ${c.effect || 0}, зачарувань ${c.enchantment || 0}, біомів ${c.biome || 0}`),
        dt('Переклад (ключів у паку)', String(m.uk_keys || 0)),
        m.books?.length ? dt('Книги Patchouli', m.books.join(', ')) : null,
        dt('Файл', h('code', null, m.jar)),
        m.url ? dt('Сторінка', h('a', { href: m.url, target: '_blank', rel: 'noopener' }, m.url)) : null)),
    deps.length ? h('div.section', null, h('h3', null, 'Потребує'), modLinks(s, deps)) : null,
    users.length ? h('div.section', null, h('h3', null, 'Використовується модами'), modLinks(s, users)) : null);
}

/** @param {string} k @param {any} v */
const dt = (k, v) => [h('dt', null, k), h('dd', null, v)];

/** Компактний блок «⛏️ Руди й висоти генерації» на сторінці мода (K43 / K44).
 * @param {Store} s @param {string} modId @param {OreEntry[]} ores @param {OreSpecialSource[]} specials @param {OreDisabled[]} disabled @param {{ block: string, name: string, y_min: number, y_max: number }[]} miningLayers */
function renderModOres(s, modId, ores, specials, disabled, miningLayers) {
  const oresMeta = s.oresData?.meta;
  const oreIcon = (/** @type {string[] | undefined} */ blocks) => {
    const list = blocks || [];
    const skip = ['deepslate', 'nether', 'end_', 'other_', 'undershale', 'dreadrock', 'blackstone', 'slate_', '_natural'];
    for (const b of list) {
      if (!skip.some((v) => (b.split(':')[1] || b).includes(v))) {
        const u = itemIconUrl(s, b);
        if (u) return u;
      }
    }
    for (const b of list) { const u = itemIconUrl(s, b); if (u) return u; }
    return null;
  };

  // Загальна карта висот усіх руд цього мода по його вимірах (коли руд ≥ 3)
  let overviewChart = null;
  if (ores.length >= 3 && oresMeta?.dims) {
    const dimIds = [...new Set(ores.flatMap((o) => o.dims || []))];
    const dimCards = dimIds
      .map((did) => buildDimensionChartCard(did, ores, oresMeta))
      .filter(Boolean);
    if (dimCards.length) {
      overviewChart = oreChartAccordion(dimCards, { label: 'Карта висот руд мода' });
    }
  }

  const oreCard = (/** @type {OreEntry} */ o) => {
    const cardData = buildOreChartCard(o, oresMeta);
    const dims = cardData?.dimensions || [];
    let activeDimIdx = 0;
    let opened = false;
    const dimsBar = h('div.mod-ore-dims');
    const summarySlot = h('div');
    const chartSlot = h('div', { style: { marginTop: '8px' } });

    const drawChart = () => {
      if (!opened || !cardData) { mount(chartSlot); return; }
      const c = buildOreChartCard(o, oresMeta, { preferredDim: dims[activeDimIdx]?.dimId || null });
      mount(chartSlot, c ? oreChartAccordion([c], { autoOpen: true, headless: true, hideSpawns: true, hideDimTabs: true, orientation: 'horizontal' }) : null);
    };

    const drawDimContent = () => {
      const dim = dims[activeDimIdx] || dims[0];
      if (dims.length > 1) {
        mount(dimsBar, dims.map((/** @type {any} */ d, /** @type {number} */ i) => h(`button.mod-ore-dim-pill${i === activeDimIdx ? '.is-active' : ''}`, {
          type: 'button',
          onclick: () => { activeDimIdx = i; drawDimContent(); if (opened) drawChart(); },
        }, d.name)));
      } else if (dim) {
        mount(dimsBar, h('span.mod-ore-dim-tag', null, dim.name));
      }
      mount(summarySlot, dim?.spawnSummary ? renderSpawnSummaryBlock(dim.spawnSummary, { compact: true }) : null);
    };
    drawDimContent();

    const btn = h('button.mod-ore-chart-btn', {
      type: 'button',
      onclick: () => {
        opened = !opened;
        btn.textContent = opened ? 'Сховати графік' : 'Графік Y';
        drawChart();
      },
    }, 'Графік Y');

    const ic = oreIcon(o.blocks);
    return h('div.card', { style: { marginBottom: '10px', padding: '11px 14px' } },
      h('div', { style: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' } },
        ic ? h('img', { src: ic, alt: '', width: 22, height: 22, loading: 'lazy', style: { imageRendering: 'pixelated' } }) : null,
        h('strong', null, o.name),
        o.en && o.en !== o.name ? h('span.small.muted', null, o.en) : null,
        h('span.mod-ore-actions', null,
          h('a.small', { href: `#/ores?ore=${encodeURIComponent(o.id)}` }, 'В Атласі →'),
          btn)),
      dimsBar,
      summarySlot,
      chartSlot);
  };

  const activeBlock = ores.length > 8
    ? [ores.slice(0, 6).map(oreCard),
      h('details', { style: { marginTop: '6px' } },
        h('summary', { className: 'small', style: { cursor: 'pointer', color: 'var(--accent)' } }, `Показати ще ${ores.length - 6} руд цього мода`),
        h('div', { style: { marginTop: '8px' } }, ores.slice(6).map(oreCard)))]
    : ores.map(oreCard);

  return h('div.section', null,
    h('div', { style: { display: 'flex', alignItems: 'baseline', justifyContent: 'space-between', gap: '10px', flexWrap: 'wrap' } },
      h('h2', null, '⛏️ Руди й висоти генерації'),
      ores.length ? h('a.small', { href: `#/ores?mod=${encodeURIComponent(modId)}` }, 'Відкрити в Атласі руд →') : null),
    miningLayers.length ? h('div.card', { style: { marginBottom: '10px', padding: '10px 14px' } },
      h('div', { style: { fontWeight: '600', marginBottom: '4px' } }, 'Шари Виміру видобутку (allthemodium:mining)'),
      h('div.small.muted', null, miningLayers.filter((l) => l.y_max > l.y_min).map((l) => `${l.name}: Y ${l.y_min}..${l.y_max}`).join(' · '))) : null,
    overviewChart,
    ores.length ? activeBlock : null,
    specials.length ? h('div.card', { style: { marginTop: '8px', padding: '10px 14px' } },
      h('div', { style: { fontWeight: '600', marginBottom: '4px' } }, 'Особливі джерела руд (поза підземними жилами)'),
      h('ul', { style: { margin: '4px 0 0', paddingLeft: '18px', fontSize: '0.9rem' } },
        specials.map((sp) => h('li', null, h('strong', null, sp.name), ' — ', sp.how)))) : null,
    disabled.length ? h('details', { style: { marginTop: '8px' } },
      h('summary', { className: 'small muted', style: { cursor: 'pointer' } }, `Вимкнено у збірці ATM11 (${disabled.length})`),
      h('ul', { className: 'small muted', style: { margin: '6px 0 0', paddingLeft: '18px' } },
        disabled.map((d) => h('li', null, h('strong', null, d.name), ' — ', d.reason)))) : null);
}
