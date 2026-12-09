// @ts-check
// components/ore-chart.js — інтерактивні графіки висот руд і розрізу вимірів (K43).
// Використовується у двох місцях сайту:
//   1) у чаті #/assistant (і з живого моста :8812 через m.oreCharts, і в автономному RAG із docs/data/ores.json);
//   2) на сторінках модів #/mod/<id> у блоці «⛏️ Руди й висоти генерації».

import { h, mount } from '../core/dom.js';
import { buildStrataVisuals, buildTexturedMiniStrata, registerStrataMeta } from './ore-strata.js';

export { registerStrataMeta };

const SVG_NS = 'http://www.w3.org/2000/svg';
const CURVE_SAMPLES = 72;

/** Стан відкритих акордеонів за id повідомлення / блока, щоб перемальовування потоку не згортали графік. */
const openState = new Map();

/** Створює SVG-елемент із атрибутами. @param {string} tag @param {Record<string, any>} [attrs] @param {...any} children */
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

function chartIcon() {
  return svgEl('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' },
    svgEl('path', { d: 'M3 20h18' }),
    svgEl('path', { d: 'M5 17l4.5-6.5 4 3.5L19 6' }),
    svgEl('circle', { cx: '19', cy: '6', r: '1.5', fill: 'currentColor' }));
}

function chevronIcon() {
  return svgEl('svg', { viewBox: '0 0 24 24', 'aria-hidden': 'true' },
    svgEl('polyline', { points: '6 9 12 15 18 9' }));
}

/** @param {OreSpawn} sp */
function spawnWeight(sp) {
  const size = Math.max(1, Number(sp.size) || 6);
  let freq = 1;
  if (typeof sp.count === 'number' && sp.count > 0) freq = sp.count;
  else if (typeof sp.count === 'string') {
    const m = /^(\d+)\s*[–-]\s*(\d+)$/.exec(sp.count.trim());
    freq = m ? (Number(m[1]) + Number(m[2])) / 2 : (Number(sp.count) || 1);
  } else if (typeof sp.rarity === 'number' && sp.rarity > 0) freq = 1 / sp.rarity;
  const airK = sp.discard_air && sp.discard_air > 0 ? Math.max(0.45, 1 - Number(sp.discard_air) * 0.4) : 1;
  return Math.max(0.25, size * freq * airK);
}

/** @param {OreSpawn} sp @param {number} y */
function rawPdfAt(sp, y) {
  const a = sp.y_min;
  const b = sp.y_max;
  if (a == null || b == null || y < a || y > b) return 0;
  const span = b - a;
  if (span <= 0) return y === a ? 1 : 0;
  const dist = sp.dist || 'uniform';
  if (dist === 'constant' || dist === 'uniform') return 1;
  if (dist === 'biased_to_bottom' || dist === 'very_biased_to_bottom') {
    const v = Math.max(0.04, Math.log((span + 1) / (y - a + 1)) / (Math.log(span + 1) || 1));
    return dist === 'very_biased_to_bottom' ? Math.pow(v, 1.5) : v;
  }
  if (dist === 'trapezoid') {
    let p1;
    let p2;
    if (Array.isArray(sp.y_peak) && sp.y_peak.length >= 2) {
      p1 = Math.max(a, Math.min(b, Number(sp.y_peak[0])));
      p2 = Math.max(p1, Math.min(b, Number(sp.y_peak[1])));
    } else if (typeof sp.y_peak === 'number' && Number.isFinite(sp.y_peak)) {
      p1 = Math.max(a, Math.min(b, sp.y_peak));
      p2 = p1;
    } else {
      p1 = (a + b) / 2;
      p2 = p1;
    }
    if (y >= p1 && y <= p2) return 1;
    if (y < p1) return p1 - a > 0 ? Math.max(0.04, (y - a) / (p1 - a)) : 1;
    return b - p2 > 0 ? Math.max(0.04, (b - y) / (b - p2)) : 1;
  }
  return 1;
}

/** Обчислює сумарну криву щільності спавну (0..100).
 * @param {OreSpawn[]} spawns @param {number} dimYMin @param {number} dimYMax @param {number|null} [surfaceY] */
export function computeDensityCurve(spawns, dimYMin, dimYMax, surfaceY = null) {
  const ranged = (spawns || []).filter((s) => s.y_min != null && s.y_max != null);
  const surf = (spawns || []).filter((s) => s.y_min == null && (s.dist === 'surface' || s.dist === 'ocean_floor'));
  if (!ranged.length) {
    return { points: [], oreMin: surfaceY, oreMax: surfaceY, peakY: surfaceY, bestMin: surfaceY, bestMax: surfaceY, surfaceOnly: surf.length > 0, surfaceKind: surf[0]?.dist || null };
  }
  const oreMin = Math.max(dimYMin, Math.min(...ranged.map((s) => /** @type {number} */ (s.y_min))));
  const oreMax = Math.min(dimYMax, Math.max(...ranged.map((s) => /** @type {number} */ (s.y_max))));
  const prepared = ranged.map((sp) => {
    const a = Math.max(dimYMin, /** @type {number} */ (sp.y_min));
    const b = Math.min(dimYMax, /** @type {number} */ (sp.y_max));
    const stepInt = Math.max(1, Math.floor((b - a) / 64));
    let area = 0;
    for (let y = a; y <= b; y += stepInt) area += rawPdfAt(sp, y) * stepInt;
    return { sp, scale: spawnWeight(sp) / (area || 1) };
  });
  const keyYs = new Set([oreMin, oreMax]);
  const step = Math.max(1, Math.round(Math.max(1, oreMax - oreMin) / CURVE_SAMPLES));
  for (let y = oreMin; y <= oreMax; y += step) keyYs.add(y);
  for (const sp of ranged) {
    const a = Math.max(dimYMin, /** @type {number} */ (sp.y_min));
    const b = Math.min(dimYMax, /** @type {number} */ (sp.y_max));
    keyYs.add(a); keyYs.add(b);
    if (a > dimYMin) keyYs.add(a - 1);
    if (b < dimYMax) keyYs.add(b + 1);
    if (Array.isArray(sp.y_peak)) {
      for (const py of sp.y_peak) keyYs.add(Math.max(dimYMin, Math.min(dimYMax, Number(py))));
    } else if (typeof sp.y_peak === 'number') {
      keyYs.add(Math.max(dimYMin, Math.min(dimYMax, sp.y_peak)));
    }
  }
  const sortedYs = [...keyYs].filter((y) => y >= dimYMin && y <= dimYMax).sort((a, b) => a - b);
  let maxVal = 0;
  const rawPts = sortedYs.map((y) => {
    let sum = 0;
    for (const { sp, scale } of prepared) {
      const v = rawPdfAt(sp, y);
      if (v > 0) sum += v * scale;
    }
    if (sum > maxVal) maxVal = sum;
    return { y, raw: sum };
  });
  let peakY = oreMin;
  let peakVal = -1;
  const points = rawPts.map(({ y, raw }) => {
    const v = maxVal > 0 ? Math.round((raw / maxVal) * 100) : 0;
    if (raw > peakVal) { peakVal = raw; peakY = y; }
    return { y, v };
  });
  const highYs = points.filter((p) => p.v >= 70).map((p) => p.y);
  return {
    points,
    oreMin,
    oreMax,
    peakY,
    bestMin: highYs.length ? Math.min(...highYs) : peakY,
    bestMax: highYs.length ? Math.max(...highYs) : peakY,
    surfaceOnly: false,
    surfaceKind: surf[0]?.dist || null,
  };
}

/** @param {string} dimId @param {any} dimMeta */
function normalizeProfile(dimId, dimMeta) {
  const info = dimMeta || {};
  const p = info.profile || {};
  const yMin = Number.isFinite(p.y_min) ? p.y_min : (Number.isFinite(info.y_min) ? info.y_min : -64);
  const yMax = Number.isFinite(p.y_max) ? p.y_max : (Number.isFinite(info.y_max) ? info.y_max : 319);
  return {
    kind: p.kind || 'open',
    kindUk: p.kind_uk || 'вимір',
    yMin,
    yMax,
    hasCeiling: Boolean(p.has_ceiling),
    seaLevel: p.sea_level ?? null,
    fluid: p.fluid || null,
    surfaceY: p.surface_y ?? null,
    summary: p.summary || `${info.name || dimId} · Y ${yMin}..${yMax}`,
    note: p.note || null,
    strata: Array.isArray(p.strata) && p.strata.length
      ? p.strata.map((/** @type {any} */ s) => ({ yMin: s.y_min, yMax: s.y_max, role: s.role || 'stone', label: s.label || '', block: s.block || '' }))
      : [{ yMin, yMax, role: 'stone', label: info.name || dimId, block: '' }],
    landmarks: Array.isArray(p.landmarks)
      ? p.landmarks.map((/** @type {any} */ l) => ({ y: l.y, label: l.label || '', kind: l.kind || 'transition' }))
      : [],
  };
}

/** @param {OreSpawn[]} spawns @param {Record<string, string>} specialLabels */
function collectBadges(spawns, specialLabels = {}) {
  /** @type {string[]} */
  const out = [];
  const seen = new Set();
  const push = (/** @type {string} */ t) => { const s = String(t || '').trim(); if (s && !seen.has(s)) { seen.add(s); out.push(s); } };
  let maxD = 0; let minD = 1; let hasD = false;
  for (const sp of spawns || []) {
    if (typeof sp.discard_air === 'number' && sp.discard_air > 0) {
      hasD = true;
      if (sp.discard_air > maxD) maxD = sp.discard_air;
      if (sp.discard_air < minD) minD = sp.discard_air;
    }
    if (sp.biomes && typeof sp.biomes === 'object' && sp.biomes.label) push(`біоми: ${sp.biomes.label}`);
    for (const k of sp.special || []) push(specialLabels[k] || k);
    for (const n of sp.notes || []) push(n);
  }
  if (hasD) {
    if (minD >= 0.99) push('не на повітрі (100% відсів у печерах)');
    else if (maxD >= 0.99) push('частина жил не виходить у повітря (відсів у печерах)');
    else push(`відсів на повітрі ${Math.round(maxD * 100)}%`);
  }
  return out.slice(0, 6);
}

/** Перетворює сирі спавни одного виміру в структуровану «пам'ятку шахтаря + міні-табличку жил» (K44 Варіант 1).
 * Універсальна функція — нуль хардкоду під конкретні руди.
 * @param {OreSpawn[]} spawns @param {Record<string, string>} [specialLabels] @param {any} [curve] */
export function summarizeSpawns(spawns, specialLabels = {}, curve = null) {
  const list = Array.isArray(spawns) ? spawns : [];
  if (!list.length) return null;

  const normSize = (/** @type {any} */ v) => {
    if (typeof v === 'string' && v.trim()) return v.trim();
    if (typeof v === 'number' && v > 0) return String(v);
    return '';
  };
  const normFreq = (/** @type {OreSpawn} */ sp) => {
    if (typeof sp.count === 'string' && sp.count.trim()) return `${sp.count.trim()}/чанк`;
    if (typeof sp.count === 'number' && sp.count > 0) return `${sp.count}/чанк`;
    if (typeof sp.rarity === 'number' && sp.rarity > 0) return `1 на ${sp.rarity} чанків`;
    return '';
  };
  const normBiome = (/** @type {any} */ b) => {
    if (!b) return { text: '', restricted: false, full: '' };
    if (typeof b === 'object' && b.label) {
      const full = String(b.label).trim();
      const first = full.split(',')[0].trim();
      const cnt = Number(b.count) || 0;
      const short = full.length > 36 && cnt > 1
        ? `${first} (+${cnt - 1})`
        : (full.length > 42 ? `${full.slice(0, 40).replace(/[,\s]+$/, '')}…` : full);
      return { text: short, restricted: b.scope !== 'all', full };
    }
    const str = String(b).trim();
    const isAll = /усі біоми/i.test(str);
    return { text: isAll ? 'Усі біоми' : str, restricted: !isAll && Boolean(str), full: str };
  };
  const normDist = (/** @type {OreSpawn} */ sp) => {
    if (sp.y_min == null || sp.y_max == null) {
      if (sp.dist === 'ocean_floor') return { icon: '≈', label: 'дно водойм', kind: 'surface' };
      if (sp.dist === 'surface') return { icon: '▲', label: 'поверхня', kind: 'surface' };
      return { icon: '•', label: 'за умовою', kind: 'other' };
    }
    if (sp.dist === 'trapezoid') {
      const pk = Array.isArray(sp.y_peak) ? sp.y_peak.join('..') : (sp.y_peak != null ? String(sp.y_peak) : '');
      return { icon: '▲', label: pk ? `пік ${pk}` : 'піковий', kind: 'peak' };
    }
    if (sp.dist === 'biased_to_bottom' || sp.dist === 'very_biased_to_bottom') {
      return { icon: '▼', label: 'густіше внизу', kind: 'bottom' };
    }
    if (sp.dist === 'uniform') return { icon: '▬', label: 'рівномірно', kind: 'uniform' };
    if (sp.dist === 'constant') return { icon: '•', label: 'фіксовано', kind: 'other' };
    return { icon: '•', label: '—', kind: 'other' };
  };
  const normAir = (/** @type {any} */ v) => {
    if (typeof v !== 'number' || v <= 0) return { pct: 0, label: '✓ видно', tone: 'ok' };
    const pct = Math.round(v * 100);
    if (pct >= 99) return { pct: 100, label: '🚫 лише в породі', tone: 'buried' };
    return { pct, label: `${pct}% зникає`, tone: 'warn' };
  };

  /** @type {any[]} */
  const rawRows = [];
  const seenKey = new Set();
  for (const sp of list) {
    const yText = sp.y_min != null && sp.y_max != null
      ? `Y ${sp.y_min}..${sp.y_max}`
      : (sp.dist === 'ocean_floor' ? 'Дно водойм' : sp.dist === 'surface' ? 'Поверхня' : 'Особливий');
    const dist = normDist(sp);
    const size = normSize(sp.size);
    const freq = normFreq(sp);
    const air = normAir(sp.discard_air);
    const hosts = [...new Set((sp.hosts || []).map((x) => String(x).trim()).filter(Boolean))];
    const biome = normBiome(sp.biomes);
    const key = [yText, dist.label, size, freq, air.pct, hosts.join(','), biome.full].join('|');
    if (seenKey.has(key)) continue;
    seenKey.add(key);
    rawRows.push({
      yText,
      yMin: sp.y_min ?? null,
      yMax: sp.y_max ?? null,
      distIcon: dist.icon,
      distLabel: dist.label,
      distKind: dist.kind,
      size: size ? `до ${size}` : '',
      freq,
      airPct: air.pct,
      airLabel: air.label,
      airTone: air.tone,
      hosts,
      hostsText: hosts.join(', '),
      biomeText: biome.text,
      biomeFull: biome.full,
      biomeRestricted: biome.restricted,
    });
  }

  const hostSigs = new Set(rawRows.map((r) => r.hostsText).filter(Boolean));
  const commonHosts = hostSigs.size === 1 && rawRows.every((r) => r.hostsText) ? rawRows[0].hosts : [];
  const varyHosts = hostSigs.size > 1;

  const biomeSigs = new Set(rawRows.map((r) => r.biomeFull).filter(Boolean));
  const commonBiome = biomeSigs.size === 1 && rawRows.every((r) => r.biomeFull)
    ? { text: rawRows[0].biomeText, full: rawRows[0].biomeFull, restricted: rawRows[0].biomeRestricted }
    : null;
  const varyBiomes = biomeSigs.size > 1;

  const hasSize = rawRows.some((r) => Boolean(r.size));
  const hasFreq = rawRows.some((r) => Boolean(r.freq));
  const hasAir = rawRows.some((r) => r.airPct > 0);

  /** @type {Set<string>} */
  const specialSet = new Set();
  /** @type {string[]} */
  const specialTags = [];
  /** @type {string[]} */
  const notes = [];
  for (const sp of list) {
    for (const k of sp.special || []) {
      specialSet.add(k);
      const lbl = specialLabels[k] || k;
      if (lbl && !specialTags.includes(lbl)) specialTags.push(lbl);
    }
    for (const n of sp.notes || []) {
      const t = String(n || '').trim();
      if (t && !notes.includes(t)) notes.push(t);
    }
  }

  /** @type {string[]} */
  const tipParts = [];
  const ranged = list.filter((s) => s.y_min != null && s.y_max != null);
  const allUniform = ranged.length > 0 && ranged.every((s) => s.dist === 'uniform');
  if (curve && !curve.surfaceOnly) {
    if (allUniform && curve.oreMin != null && curve.oreMax != null) {
      tipParts.push(`Рівномірно на Y ${curve.oreMin}..${curve.oreMax}`);
    } else if (curve.bestMin != null && curve.bestMax != null && curve.bestMax - curve.bestMin >= 6) {
      tipParts.push(`Найгустіше на Y ${curve.bestMin}..${curve.bestMax}${curve.peakY != null ? ` (пік ${curve.peakY})` : ''}`);
    } else if (curve.peakY != null) {
      tipParts.push(`Найгустіше біля Y ${curve.peakY}`);
    }
  } else if (curve?.surfaceOnly) {
    tipParts.push(curve.surfaceKind === 'ocean_floor' ? 'Генерується на дні водойм під водою' : 'Генерується на поверхні');
  }

  const airPcts = rawRows.map((r) => r.airPct);
  const maxAir = Math.max(0, ...airPcts);
  const posAir = airPcts.filter((p) => p > 0);
  const minPosAir = posAir.length ? Math.min(...posAir) : 0;

  if (specialSet.has('cave_exposed_up') || specialSet.has('cave_exposed_down')) {
    tipParts.push('шукай у відкритих печерах — руда виходить на стіни й стелю');
  } else if (posAir.length === rawRows.length && minPosAir >= 99) {
    tipParts.push('у печерах не трапляється — копай суцільні тунелі в породі');
  } else if (maxAir >= 99) {
    tipParts.push(`частина жил схована в породі — копай тунелі (у печерах ${minPosAir < 99 ? `${minPosAir}–100%` : 'до 100%'} жил зникає)`);
  } else if (maxAir >= 50) {
    tipParts.push(`краще копати тунелі — у печерах зникає до ${maxAir}% жил`);
  } else if (maxAir > 0) {
    tipParts.push(`у печерах відсівається до ${maxAir}% жил`);
  }

  if (specialSet.has('under_lava')) tipParts.push('трапляється під лавою');
  if (specialSet.has('inside_soulstone')) tipParts.push('всередині кластерів Каменю душ');

  const cap = (/** @type {string} */ s) => (s ? s.charAt(0).toUpperCase() + s.slice(1) : '');
  const tip = tipParts.length
    ? `${cap(tipParts[0])}${tipParts.length > 1 ? `. ${tipParts.slice(1).map(cap).join('; ')}` : ''}.`
    : '';

  const tipTone = (maxAir >= 99 || specialSet.has('under_lava'))
    ? 'warn'
    : (specialSet.has('cave_exposed_up') || specialSet.has('cave_exposed_down'))
      ? 'info'
      : 'neutral';

  return {
    commonHosts,
    varyHosts,
    commonBiome,
    varyBiomes,
    hasSize,
    hasFreq,
    hasAir,
    tip,
    tipTone,
    specialTags,
    notes,
    rows: rawRows.slice(0, 10),
  };
}

/** Рендерить єдиний візуальний блок «Пам'ятка шахтаря + міні-табличка жил» (спільний для #/ores, #/mod, #/assistant).
 * @param {any} summary @param {{ compact?: boolean }} [opts] */
export function renderSpawnSummaryBlock(summary, opts = {}) {
  if (!summary || !Array.isArray(summary.rows) || !summary.rows.length) return null;
  const compact = Boolean(opts.compact);

  // 1) Спільні умови без повторів (породи, біоми, особливості)
  const chips = [];
  if (summary.commonHosts?.length) {
    chips.push(h('span.soc-sp-chip', { title: `Породи-носії: ${summary.commonHosts.join(', ')}` },
      h('span.soc-sp-chip-k', null, 'Породи:'),
      h('span.soc-sp-chip-v', null, summary.commonHosts.join(', '))));
  }
  if (summary.commonBiome?.text) {
    const isRest = Boolean(summary.commonBiome.restricted);
    chips.push(h(`span.soc-sp-chip${isRest ? '.is-warn' : ''}`, { title: summary.commonBiome.full || summary.commonBiome.text },
      h('span.soc-sp-chip-k', null, 'Біоми:'),
      h('span.soc-sp-chip-v', null, summary.commonBiome.text)));
  }
  for (const tag of summary.specialTags || []) {
    chips.push(h('span.soc-sp-chip.is-accent', null, tag));
  }
  for (const note of summary.notes || []) {
    chips.push(h('span.soc-sp-chip.is-info', null, note));
  }

  // 2) Коротка людська порада з копання
  const tipEl = summary.tip
    ? h(`div.soc-sp-tip.is-${summary.tipTone || 'neutral'}`, null,
      h('span.soc-sp-tip-ico', { 'aria-hidden': 'true' }, summary.tipTone === 'warn' ? '⛏' : summary.tipTone === 'info' ? '✦' : 'ℹ'),
      h('span', null, summary.tip))
    : null;

  // 3) Чиста міні-табличка жил (лише колонки з реальними даними)
  const showTable = summary.rows.length > 1 || summary.hasSize || summary.hasFreq || summary.hasAir || summary.rows[0]?.yMin != null;
  let tableEl = null;
  if (showTable) {
    const cols = [
      h('th', null, 'Висота'),
      h('th', null, 'Розподіл'),
      summary.hasSize ? h('th.is-num', null, 'Жила') : null,
      summary.hasFreq ? h('th.is-num', null, 'Частота') : null,
      summary.hasAir ? h('th.is-air', null, 'Печери') : null,
    ].filter(Boolean);

    const bodyRows = summary.rows.map((/** @type {any} */ r) => {
      const subBits = [];
      if (summary.varyHosts && r.hostsText) {
        subBits.push(h('span.soc-sp-sub-host', null, r.hostsText));
      }
      if (summary.varyBiomes && r.biomeRestricted && r.biomeText) {
        subBits.push(h('span.soc-sp-sub-biome', { title: r.biomeFull || r.biomeText }, r.biomeText));
      }
      return h('tr', null,
        h('td.is-y', null,
          h('div.soc-sp-y', null, r.yText),
          subBits.length ? h('div.soc-sp-sub', null, subBits) : null),
        h('td.is-dist', null,
          h(`span.soc-sp-dist.is-${r.distKind || 'other'}`, null,
            h('span.soc-sp-dist-ic', { 'aria-hidden': 'true' }, r.distIcon || '•'),
            ' ',
            r.distLabel || '—')),
        summary.hasSize ? h('td.is-num', null, r.size || '—') : null,
        summary.hasFreq ? h('td.is-num', null, r.freq || '—') : null,
        summary.hasAir ? h('td.is-air', null,
          h(`span.soc-sp-air.is-${r.airTone || 'ok'}`, null, r.airLabel || '—')) : null);
    });

    tableEl = h('div.soc-sp-table-wrap', null,
      h('table.soc-sp-table', null,
        h('thead', null, h('tr', null, cols)),
        h('tbody', null, bodyRows)));
  }

  return h(`div.soc-sp-block${compact ? '.is-compact' : ''}`, null,
    chips.length ? h('div.soc-sp-chips', null, chips) : null,
    tipEl,
    tableEl);
}

/** Будує картку однієї руди з `docs/data/ores.json` (той самий формат, що й міст).
 * @param {OreEntry} ore @param {OresData['meta']} oresMeta @param {{ preferredDim?: string | null }} [opts] */
export function buildOreChartCard(ore, oresMeta, opts = {}) {
  if (!ore || !Array.isArray(ore.spawns) || !ore.spawns.length) return null;
  registerStrataMeta(oresMeta);
  const dimsMeta = oresMeta?.dims || {};
  const spLabels = oresMeta?.special_labels || {};
  /** @type {Map<string, OreSpawn[]>} */
  const byDim = new Map();
  for (const sp of ore.spawns) {
    if (!sp.dim) continue;
    if (!byDim.has(sp.dim)) byDim.set(sp.dim, []);
    byDim.get(sp.dim)?.push(sp);
  }
  const dimensions = [];
  for (const [dimId, list] of byDim.entries()) {
    const dMeta = dimsMeta[dimId] || { name: list[0]?.dim_uk || dimId, y_min: -64, y_max: 319 };
    const profile = normalizeProfile(dimId, dMeta);
    const curve = computeDensityCurve(list, profile.yMin, profile.yMax, profile.surfaceY ?? profile.seaLevel ?? null);
    const spawnSummary = summarizeSpawns(list, spLabels, curve);
    /** @type {string[]} */
    const veins = [];
    const seenV = new Set();
    for (const sp of list) {
      const yStr = sp.y_min != null && sp.y_max != null
        ? `Y ${sp.y_min}..${sp.y_max}${sp.dist === 'trapezoid' && sp.y_peak != null ? ` (пік ${Array.isArray(sp.y_peak) ? sp.y_peak.join('..') : sp.y_peak})` : sp.dist === 'biased_to_bottom' || sp.dist === 'very_biased_to_bottom' ? ' (частіше внизу)' : sp.dist === 'uniform' ? ' (рівн.)' : ''}`
        : (sp.dist === 'ocean_floor' ? 'дно водойм' : 'поверхня');
      const bits = [yStr];
      if (sp.size != null && (typeof sp.size === 'string' ? sp.size.trim() : Number(sp.size) > 0)) bits.push(`жила ${sp.size}`);
      if (sp.count != null && (typeof sp.count === 'string' ? sp.count.trim() : Number(sp.count) > 0)) bits.push(`${sp.count}/чанк`);
      else if (sp.rarity != null && Number(sp.rarity) > 0) bits.push(`1 з ${sp.rarity} чанків`);
      if (sp.hosts?.length) bits.push(sp.hosts.slice(0, 2).join(', '));
      const line = bits.join(' · ');
      if (!seenV.has(line)) { seenV.add(line); veins.push(line); }
    }
    dimensions.push({ dimId, name: dMeta.name || list[0]?.dim_uk || dimId, yMin: profile.yMin, yMax: profile.yMax, profile, curve, spawnSummary, veins: veins.slice(0, 6), badges: collectBadges(list, spLabels) });
  }
  let defaultDimIdx = 0;
  if (opts.preferredDim) {
    const idx = dimensions.findIndex((d) => d.dimId === opts.preferredDim);
    if (idx >= 0) defaultDimIdx = idx;
  }
  return { kind: 'ore', id: ore.id, name: ore.name, en: ore.en || '', mod: ore.mod_name || ore.mod || '', defaultDimIdx, dimensions };
}

/** Будує горизонтальну картку всіх руд (або руд одного мода) в межах виміру.
 * @param {string} dimId @param {OreEntry[]} oresList @param {OresData['meta']} oresMeta @param {{ title?: string }} [opts] */
export function buildDimensionChartCard(dimId, oresList, oresMeta, opts = {}) {
  registerStrataMeta(oresMeta);
  const dimsMeta = oresMeta?.dims || {};
  const spLabels = oresMeta?.special_labels || {};
  const dMeta = dimsMeta[dimId];
  if (!dMeta) return null;
  const profile = normalizeProfile(dimId, dMeta);
  const inDim = (oresList || []).filter((o) => (o.dims || []).includes(dimId));
  if (!inDim.length) return null;
  const rows = inDim.map((o) => {
    const list = (o.spawns || []).filter((s) => s.dim === dimId);
    const ranged = list.filter((s) => s.y_min != null && s.y_max != null);
    const spans = ranged.map((s) => ({ yMin: Math.max(profile.yMin, /** @type {number} */ (s.y_min)), yMax: Math.min(profile.yMax, /** @type {number} */ (s.y_max)), dist: s.dist || 'uniform', yPeak: s.y_peak }));
    const yMin = spans.length ? Math.min(...spans.map((s) => s.yMin)) : (profile.surfaceY ?? profile.yMin);
    const yMax = spans.length ? Math.max(...spans.map((s) => s.yMax)) : (profile.surfaceY ?? profile.yMax);
    const curve = computeDensityCurve(list, profile.yMin, profile.yMax, profile.surfaceY ?? profile.seaLevel ?? null);
    return {
      id: o.id,
      name: o.name,
      mod: o.mod_name || o.mod || '',
      oreKind: o.kind || 'ore',
      yMin,
      yMax,
      peakY: curve.peakY,
      surfaceOnly: Boolean(curve.surfaceOnly),
      spans: spans.slice(0, 6),
      hosts: [...new Set(list.flatMap((s) => s.hosts || []))].slice(0, 3),
      badges: collectBadges(list, spLabels).slice(0, 4),
    };
  }).sort((a, b) => ((a.oreKind === 'ore' ? 0 : 1) - (b.oreKind === 'ore' ? 0 : 1))
    || ((a.peakY ?? a.yMin) - (b.peakY ?? b.yMin))
    || a.name.localeCompare(b.name, 'uk'));
  return { kind: 'dimension', dimId, name: opts.title || dMeta.name || dimId, yMin: profile.yMin, yMax: profile.yMax, profile, totalOres: rows.length, ores: rows };
}

/** Для автономного RAG у #/assistant: перетворює знайдені руди з hits у картки графіків.
 * @param {any[]} hits @param {OresData | undefined} oresData */
export function buildLocalOreChartsFromHits(hits, oresData) {
  if (!oresData?.ores?.length || !Array.isArray(hits)) return [];
  const byId = new Map(oresData.ores.map((o) => [o.id, o]));
  const cards = [];
  const seen = new Set();
  for (const hit of hits) {
    const id = String(hit?.doc?.id || '');
    if (!id.startsWith('ore:')) continue;
    const oid = id.slice(4);
    if (seen.has(oid) || !byId.has(oid)) continue;
    const card = buildOreChartCard(/** @type {OreEntry} */ (byId.get(oid)), oresData.meta);
    if (card) { seen.add(oid); cards.push(card); }
    if (cards.length >= 4) break;
  }
  return cards;
}

/** @param {string} kind */
function kindCls(kind) {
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

/** @param {any[]} pts @param {number} y */
export function densityAt(pts, y) {
  if (!Array.isArray(pts) || !pts.length || y < pts[0].y || y > pts[pts.length - 1].y) return 0;
  for (let i = 0; i < pts.length; i++) {
    if (pts[i].y === y) return pts[i].v;
    if (pts[i].y > y && i > 0) {
      const p0 = pts[i - 1]; const p1 = pts[i];
      return Math.round(p0.v + (p1.v - p0.v) * ((y - p0.y) / Math.max(1, p1.y - p0.y)));
    }
  }
  return 0;
}

/** @param {any} dim */
export function canZoom(dim) {
  const c = dim?.curve;
  if (!c || c.surfaceOnly || c.oreMin == null || c.oreMax == null) return false;
  return (Math.max(1, c.oreMax - c.oreMin) / Math.max(1, dim.yMax - dim.yMin)) < 0.52;
}

/** Оцінка ширини тексту в SVG-пікселях (консервативна для кирилиці, із запасом +12%). @param {string} text @param {number} [fontPx] */
function estTextPx(text, fontPx = 9.5) {
  let units = 0;
  for (const ch of String(text || '')) {
    if ('шщжюфмШЩЖЮФМ↔'.includes(ch)) units += 1.24;
    else if ('іїl.,!|/:() '.includes(ch)) units += 0.56;
    else if ((ch >= 'А' && ch <= 'Я') || (ch >= 'A' && ch <= 'Z')) units += 1.08;
    else units += 0.96;
  }
  return units * fontPx * 0.65;
}

/** Розбиває підпис орієнтира на 1–2 рядки по межах слів без обрізання «…». @param {string} label @param {number} yVal @param {number} maxPx @param {number} [fontPx] */
function wrapSvgLabel(label, yVal, maxPx, fontPx = 9.5) {
  const full = `${label} (${yVal})`;
  if (estTextPx(full, fontPx) <= maxPx) return [full];
  for (const sep of [' ↔ ', ' / ']) {
    const idx = label.indexOf(sep);
    if (idx > 0) {
      const l1 = `${label.slice(0, idx)} ${sep.trim()}`;
      const l2 = `${label.slice(idx + sep.length)} (${yVal})`;
      if (estTextPx(l1, fontPx) <= maxPx && estTextPx(l2, fontPx) <= maxPx) return [l1, l2];
    }
  }
  const words = String(label || '').trim().split(/\s+/).filter(Boolean);
  if (words.length >= 2) {
    /** @type {{ lines: string[], score: number } | null} */
    let best = null;
    for (let k = 1; k < words.length; k++) {
      const l1 = words.slice(0, k).join(' ');
      const l2 = `${words.slice(k).join(' ')} (${yVal})`;
      const w1 = estTextPx(l1, fontPx);
      const w2 = estTextPx(l2, fontPx);
      const score = Math.max(w1, w2) + Math.abs(w1 - w2) * 0.25;
      if (!best || score < best.score) best = { lines: [l1, l2], score };
    }
    if (best) return best.lines;
  }
  return [label, `(${yVal})`];
}

/** Будує вертикальне інтерактивне полотно для однієї руди в одному вимірі з реальними текстурами порід (G10).
 * @param {any} dim @param {boolean} zoom @param {{ markY?: number | null }} [opts] */
export function buildVerticalStage(dim, zoom, opts = {}) {
  const W = 492;
  const H = 276;
  const PAD_T = 15;
  const PAD_B = 17;
  const AXIS_X = 35;
  const COL_X = 39;
  const COL_W = 22;
  const PLOT_L = 65;
  const PLOT_R = 308;
  const LBL_X = 315;
  const LBL_MAX_W = W - LBL_X - 4;
  const PLOT_W = PLOT_R - PLOT_L;
  const PLOT_H = H - PAD_T - PAD_B;
  const c = dim.curve || { points: [] };
  let vMin = dim.yMin;
  let vMax = dim.yMax;
  if (zoom && canZoom(dim)) {
    const pad = Math.max(18, Math.round((c.oreMax - c.oreMin) * 0.25));
    vMin = Math.max(dim.yMin, c.oreMin - pad);
    vMax = Math.min(dim.yMax, c.oreMax + pad);
    if (vMax - vMin < 40) {
      const mid = Math.round((vMin + vMax) / 2);
      vMin = Math.max(dim.yMin, mid - 24);
      vMax = Math.min(dim.yMax, mid + 24);
    }
  }
  const spanY = Math.max(1, vMax - vMin);
  const yToPx = (/** @type {number} */ y) => PAD_T + ((vMax - y) / spanY) * PLOT_H;

  const strataVis = buildStrataVisuals({
    dimId: dim.dimId || '',
    strata: dim.profile?.strata || [],
    dimYMin: dim.yMin,
    vMin,
    vMax,
    yToPx,
    padT: PAD_T,
    plotH: PLOT_H,
    coreX: COL_X,
    coreW: COL_W,
    plotL: PLOT_L,
    plotW: PLOT_W,
    tileSize: 24,
    showTags: true,
    minTagH: 30,
  });

  const kids = [strataVis.defs, strataVis.bgCore, strataVis.bgPlot];
  kids.push(svgEl('rect', { class: 'soc-frame', x: COL_X, y: PAD_T, width: COL_W, height: PLOT_H, rx: 2.5 }));
  kids.push(svgEl('rect', { class: 'soc-frame', x: PLOT_L, y: PAD_T, width: PLOT_W, height: PLOT_H, rx: 3.5 }));

  // Опорні позначки осі Y зліва: межі vMax і vMin завжди мають пріоритет
  const step = spanY > 300 ? 64 : spanY > 160 ? 32 : spanY > 70 ? 16 : 8;
  const pyTop = yToPx(vMax);
  const pyBot = yToPx(vMin);
  /** @type {number[]} */
  const chosenTicks = [vMax, vMin];
  const hasClearance = (/** @type {number} */ py, /** @type {number} */ gap) => chosenTicks.every((ey) => Math.abs(yToPx(ey) - py) >= gap);
  for (let y = Math.ceil(vMin / step) * step; y <= vMax; y += step) {
    const py = yToPx(y);
    if (py - pyTop >= 15 && pyBot - py >= 15 && hasClearance(py, 15)) chosenTicks.push(y);
  }
  if (c.peakY != null && c.peakY > vMin && c.peakY < vMax && hasClearance(yToPx(c.peakY), 15)) {
    chosenTicks.push(c.peakY);
  }
  for (const ty of chosenTicks.sort((a, b) => b - a)) {
    const py = yToPx(ty);
    kids.push(svgEl('line', { class: 'soc-grid', x1: PLOT_L, y1: py.toFixed(1), x2: PLOT_R, y2: py.toFixed(1) }));
    kids.push(svgEl('text', { class: 'soc-tick', x: AXIS_X - 3, y: (py + 3).toFixed(1), 'text-anchor': 'end' }, String(ty)));
  }

  // Орієнтири виміру: 1–2 рядки без обрізань + двопрохідне розведення по вертикалі
  const rawLms = (dim.profile?.landmarks || [])
    .filter((/** @type {any} */ l) => l.y >= vMin && l.y <= vMax)
    .sort((/** @type {any} */ a, /** @type {any} */ b) => b.y - a.y);
  const LINE_H = 11;
  const lmBlocks = rawLms.map((/** @type {any} */ lm) => {
    const py = yToPx(lm.y);
    const lines = wrapSvgLabel(lm.label, lm.y, LBL_MAX_W, 9.5);
    const blockH = lines.length === 1 ? 12 : 23;
    const top = Math.max(PAD_T - 2, py - (lines.length === 1 ? 6 : 10.5));
    return { lm, py, cls: lmCls(lm, dim.profile), lines, blockH, top };
  });
  for (let i = 1; i < lmBlocks.length; i++) {
    const prev = lmBlocks[i - 1];
    const cur = lmBlocks[i];
    if (cur.top < prev.top + prev.blockH + 2) cur.top = prev.top + prev.blockH + 2;
  }
  const maxBottom = H - 3;
  if (lmBlocks.length) {
    const last = lmBlocks[lmBlocks.length - 1];
    if (last.top + last.blockH > maxBottom) {
      last.top = Math.max(PAD_T - 2, maxBottom - last.blockH);
      for (let i = lmBlocks.length - 2; i >= 0; i--) {
        const cur = lmBlocks[i];
        const nxt = lmBlocks[i + 1];
        if (cur.top + cur.blockH + 2 > nxt.top) cur.top = Math.max(PAD_T - 2, nxt.top - cur.blockH - 2);
      }
    }
  }
  for (const blk of lmBlocks) {
    kids.push(svgEl('line', { class: `soc-lm-line${blk.cls}`, x1: COL_X, y1: blk.py.toFixed(1), x2: PLOT_R, y2: blk.py.toFixed(1) }));
    const centerY = blk.top + blk.blockH / 2;
    if (Math.abs(centerY - blk.py) > 5) {
      kids.push(svgEl('path', { class: 'soc-lm-leader', d: `M ${PLOT_R} ${blk.py.toFixed(1)} L ${(LBL_X - 2).toFixed(1)} ${centerY.toFixed(1)}` }));
    }
    const firstBase = blk.top + 9;
    kids.push(svgEl('text', { class: `soc-lm-lbl${blk.cls}`, x: LBL_X, y: firstBase.toFixed(1) },
      ...blk.lines.map((/** @type {string} */ ln, /** @type {number} */ idx) => svgEl('tspan', { x: LBL_X, dy: idx === 0 ? '0' : String(LINE_H) }, ln))));
  }

  const pts = (c.points || []).filter((/** @type {any} */ p) => p.y >= vMin && p.y <= vMax);
  const maxX = PLOT_W - 14;
  const toX = (/** @type {number} */ v) => PLOT_L + 2 + (Math.max(0, Math.min(100, v)) / 100) * maxX;
  if (pts.length >= 2) {
    const poly = [`M ${PLOT_L + 1} ${yToPx(pts[0].y).toFixed(1)}`];
    const line = [];
    for (const p of pts) {
      const px = toX(p.v).toFixed(1); const py = yToPx(p.y).toFixed(1);
      poly.push(`L ${px} ${py}`);
      line.push(`${line.length ? 'L' : 'M'} ${px} ${py}`);
    }
    poly.push(`L ${PLOT_L + 1} ${yToPx(pts[pts.length - 1].y).toFixed(1)} Z`);
    kids.push(svgEl('path', { class: 'soc-curve-fill', d: poly.join(' ') }));
    kids.push(svgEl('path', { class: 'soc-curve-stroke', d: line.join(' ') }));
    if (c.peakY != null && c.peakY >= vMin && c.peakY <= vMax) {
      const pkX = toX(densityAt(pts, c.peakY));
      const pkY = yToPx(c.peakY);
      const tagTxt = `★ Y ${c.peakY}`;
      const tagW = Math.max(50, tagTxt.length * 6.5 + 12);
      const tagH = 15.5;
      const probeDelta = Math.max(4, Math.round(spanY * 0.08));
      const dAbove = densityAt(pts, Math.min(vMax, c.peakY + probeDelta));
      const dBelow = densityAt(pts, Math.max(vMin, c.peakY - probeDelta));
      const roomAbove = pkY - PAD_T;
      const roomBelow = (H - PAD_B) - pkY;
      let preferBelow;
      if (roomBelow < tagH + 8) preferBelow = false;
      else if (roomAbove < tagH + 8) preferBelow = true;
      else preferBelow = dBelow < dAbove;
      const rawTagY = preferBelow ? (pkY + 6) : (pkY - tagH - 6);
      const tagY = Math.max(PAD_T + 3, Math.min(H - PAD_B - tagH - 3, rawTagY));
      const tagX = Math.max(PLOT_L + 4, Math.min(PLOT_R - tagW - 4, pkX - tagW * 0.78));
      kids.push(svgEl('line', { class: 'soc-peak-line', x1: PLOT_L, y1: pkY.toFixed(1), x2: pkX.toFixed(1), y2: pkY.toFixed(1) }));
      kids.push(svgEl('circle', { class: 'soc-peak-dot', cx: pkX.toFixed(1), cy: pkY.toFixed(1), r: 3.7 }));
      kids.push(svgEl('rect', { class: 'soc-pill-mask', x: tagX.toFixed(1), y: tagY.toFixed(1), width: tagW.toFixed(1), height: tagH, rx: 3.5 }));
      kids.push(svgEl('rect', { class: 'soc-peak-bg', x: tagX.toFixed(1), y: tagY.toFixed(1), width: tagW.toFixed(1), height: tagH, rx: 3.5 }));
      kids.push(svgEl('text', { class: 'soc-peak-txt', x: (tagX + tagW / 2).toFixed(1), y: (tagY + 11).toFixed(1), 'text-anchor': 'middle' }, tagTxt));
    }
  } else if (c.surfaceOnly) {
    const sy = c.peakY ?? dim.profile?.surfaceY ?? dim.profile?.seaLevel ?? Math.round((vMin + vMax) / 2);
    const py = yToPx(Math.max(vMin, Math.min(vMax, sy)));
    const lbl = c.surfaceKind === 'ocean_floor' ? 'Дно водойм' : 'На поверхні';
    const tagW = 90;
    const tagH = 15.5;
    const cx = PLOT_L + PLOT_W * 0.5;
    const tagY = Math.max(PAD_T + 3, Math.min(H - PAD_B - tagH - 3, py - tagH - 6));
    kids.push(svgEl('line', { class: 'soc-peak-line', x1: PLOT_L, y1: py.toFixed(1), x2: PLOT_R, y2: py.toFixed(1) }));
    kids.push(svgEl('circle', { class: 'soc-peak-dot', cx: cx.toFixed(1), cy: py.toFixed(1), r: 4 }));
    kids.push(svgEl('rect', { class: 'soc-pill-mask', x: (cx - tagW / 2).toFixed(1), y: tagY.toFixed(1), width: tagW, height: tagH, rx: 3.5 }));
    kids.push(svgEl('rect', { class: 'soc-peak-bg', x: (cx - tagW / 2).toFixed(1), y: tagY.toFixed(1), width: tagW, height: tagH, rx: 3.5 }));
    kids.push(svgEl('text', { class: 'soc-peak-txt', x: cx.toFixed(1), y: (tagY + 11).toFixed(1), 'text-anchor': 'middle' }, lbl));
  }

  const guideY = Number.isFinite(dim.playerY) && dim.playerY >= vMin && dim.playerY <= vMax
    ? { y: dim.playerY, txt: `Ти Y ${dim.playerY}` }
    : (Number.isFinite(opts.markY) && /** @type {number} */ (opts.markY) >= vMin && /** @type {number} */ (opts.markY) <= vMax
      ? { y: /** @type {number} */ (opts.markY), txt: `Фільтр Y ${opts.markY}` }
      : null);
  if (guideY) {
    const py = yToPx(guideY.y);
    const txt = guideY.txt;
    const pW = Math.max(48, txt.length * 6.2 + 12);
    const pH = 15;
    const pY = Math.max(PAD_T + 3, Math.min(H - PAD_B - pH - 3, py - pH / 2));
    kids.push(svgEl('line', { class: 'soc-player-line', x1: COL_X, y1: py.toFixed(1), x2: PLOT_R, y2: py.toFixed(1) }));
    kids.push(svgEl('rect', { class: 'soc-pill-mask', x: PLOT_L + 4, y: pY.toFixed(1), width: pW.toFixed(1), height: pH, rx: 3.5 }));
    kids.push(svgEl('rect', { class: 'soc-player-bg', x: PLOT_L + 4, y: pY.toFixed(1), width: pW.toFixed(1), height: pH, rx: 3.5 }));
    kids.push(svgEl('text', { class: 'soc-player-txt', x: (PLOT_L + 4 + pW / 2).toFixed(1), y: (pY + 10.6).toFixed(1), 'text-anchor': 'middle' }, txt));
  }

  const hline = svgEl('line', { class: 'soc-hover-line', x1: COL_X, y1: PAD_T, x2: PLOT_R, y2: PAD_T, visibility: 'hidden' });
  const hdot = svgEl('circle', { class: 'soc-hover-dot', cx: PLOT_L, cy: PAD_T, r: 3.2, visibility: 'hidden' });
  const hit = svgEl('rect', { class: 'soc-hit', x: COL_X, y: PAD_T, width: PLOT_R - COL_X, height: PLOT_H });
  const svg = svgEl('svg', { class: 'soc-svg', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Графік висот: ${dim.name}` }, ...kids, hline, hdot, hit);

  const defY = c.peakY != null ? `Пік Y ${c.peakY}` : `Y ${dim.yMin}..${dim.yMax}`;
  const defMid = c.surfaceOnly ? (c.surfaceKind === 'ocean_floor' ? 'Генерується на дні водойм' : 'Генерується на поверхні') : `Діапазон Y ${c.oreMin}..${c.oreMax} · наведи на графік`;
  const defPct = c.bestMin != null && c.bestMax != null && c.bestMax > c.bestMin ? `краще ${c.bestMin}..${c.bestMax}` : '';
  const roY = h('span.soc-ro-y', null, defY);
  const roMid = h('span.soc-ro-mid', null, defMid);
  const roPct = h('span.soc-ro-pct', null, defPct);

  const onMove = (/** @type {PointerEvent} */ e) => {
    const r = svg.getBoundingClientRect();
    if (!r.height) return;
    const svgY = ((e.clientY - r.top) / r.height) * H;
    const py = Math.max(PAD_T, Math.min(H - PAD_B, svgY));
    const yVal = Math.round(vMin + ((H - PAD_B - py) / PLOT_H) * spanY);
    hline.setAttribute('y1', py.toFixed(1));
    hline.setAttribute('y2', py.toFixed(1));
    hline.setAttribute('visibility', 'visible');
    const pct = densityAt(pts, yVal);
    if (pts.length >= 2 && pct > 0) {
      hdot.setAttribute('cx', toX(pct).toFixed(1));
      hdot.setAttribute('cy', py.toFixed(1));
      hdot.setAttribute('visibility', 'visible');
    } else {
      hdot.setAttribute('visibility', 'hidden');
    }
    const st = (dim.profile?.strata || []).find((/** @type {any} */ s) => yVal >= s.yMin && yVal <= s.yMax);
    roY.textContent = `Y ${yVal}`;
    roMid.textContent = st ? st.label : dim.name;
    roPct.textContent = pts.length >= 2 ? (pct > 0 ? `густина ${pct}%` : 'немає спавну') : '';
  };
  const onLeave = () => {
    hline.setAttribute('visibility', 'hidden');
    hdot.setAttribute('visibility', 'hidden');
    roY.textContent = defY;
    roMid.textContent = defMid;
    roPct.textContent = defPct;
  };
  hit.addEventListener('pointermove', onMove);
  hit.addEventListener('pointerleave', onLeave);

  return h('div.soc-stage', null, svg, h('div.soc-readout', null, roY, roMid, roPct));
}

/** Будує горизонтальне інтерактивне полотно для однієї руди (вісь X = висота Y зліва направо, вгору = густина спавну, знизу = шари порід).
 * @param {any} dim @param {boolean} zoom @param {{ markY?: number | null }} [opts] */
export function buildHorizontalStage(dim, zoom, opts = {}) {
  const W = 640;
  const H = 192;
  const PLOT_L = 18;
  const PLOT_R = 622;
  const PLOT_T = 30;
  const PLOT_B = 144;
  const STRATA_Y = 149;
  const STRATA_H = 13;
  const TICK_Y = 176;
  const PLOT_W = PLOT_R - PLOT_L;
  const PLOT_H = PLOT_B - PLOT_T;
  const c = dim.curve || { points: [] };

  let vMin = dim.yMin;
  let vMax = dim.yMax;
  if (zoom && canZoom(dim)) {
    const pad = Math.max(18, Math.round((c.oreMax - c.oreMin) * 0.25));
    vMin = Math.max(dim.yMin, c.oreMin - pad);
    vMax = Math.min(dim.yMax, c.oreMax + pad);
    if (vMax - vMin < 40) {
      const mid = Math.round((vMin + vMax) / 2);
      vMin = Math.max(dim.yMin, mid - 24);
      vMax = Math.min(dim.yMax, mid + 24);
    }
  }
  const spanY = Math.max(1, vMax - vMin);
  const yToX = (/** @type {number} */ y) => PLOT_L + ((Math.max(vMin, Math.min(vMax, y)) - vMin) / spanY) * PLOT_W;
  const vToPy = (/** @type {number} */ v) => PLOT_B - (Math.max(0, Math.min(100, v)) / 100) * (PLOT_H - 18);

  const kids = [];

  // Шари порід: м'які фонові зони у полі графіка + яскрава геологічна смуга під віссю
  for (const st of dim.profile?.strata || []) {
    const lo = Math.max(vMin, st.yMin);
    const hi = Math.min(vMax, st.yMax);
    if (lo > hi) continue;
    const x1 = yToX(lo);
    const wPx = Math.max(1.5, yToX(hi) - x1);
    const role = st.role || 'stone';
    kids.push(svgEl('rect', { class: `soc-band-${role}`, x: x1.toFixed(1), y: PLOT_T, width: wPx.toFixed(1), height: PLOT_H }));
    kids.push(svgEl('rect', { class: `soc-st-${role}`, x: x1.toFixed(1), y: STRATA_Y, width: wPx.toFixed(1), height: STRATA_H },
      svgEl('title', {}, `${st.label} (Y ${st.yMin}..${st.yMax})`)));
  }

  // Горизонтальні лінії сітки густини (25 / 50 / 75 %)
  for (const pct of [25, 50, 75]) {
    const py = vToPy(pct);
    kids.push(svgEl('line', { class: 'soc-grid', x1: PLOT_L, y1: py.toFixed(1), x2: PLOT_R, y2: py.toFixed(1) }));
  }

  kids.push(svgEl('rect', { class: 'soc-frame', x: PLOT_L, y: PLOT_T, width: PLOT_W, height: PLOT_H, rx: 3 }));
  kids.push(svgEl('rect', { class: 'soc-frame', x: PLOT_L, y: STRATA_Y, width: PLOT_W, height: STRATA_H, rx: 2 }));

  // Позначки висоти Y знизу (межі vMin та vMax завжди в пріоритеті)
  const step = spanY > 320 ? 64 : spanY > 160 ? 32 : spanY > 70 ? 16 : 8;
  /** @type {number[]} */
  const chosenTicks = [vMin, vMax];
  const xMinPx = yToX(vMin);
  const xMaxPx = yToX(vMax);
  const hasXClear = (/** @type {number} */ px, /** @type {number} */ gap) => chosenTicks.every((ey) => Math.abs(yToX(ey) - px) >= gap);
  for (const lm of dim.profile?.landmarks || []) {
    if (lm.y > vMin && lm.y < vMax) {
      const lx = yToX(lm.y);
      if (lx - xMinPx >= 34 && xMaxPx - lx >= 34 && hasXClear(lx, 34)) chosenTicks.push(lm.y);
    }
  }
  for (let y = Math.ceil(vMin / step) * step; y <= vMax; y += step) {
    const px = yToX(y);
    if (px - xMinPx >= 34 && xMaxPx - px >= 34 && hasXClear(px, 38)) chosenTicks.push(y);
  }
  if (c.peakY != null && c.peakY > vMin && c.peakY < vMax && hasXClear(yToX(c.peakY), 32)) {
    chosenTicks.push(c.peakY);
  }
  for (const ty of chosenTicks.sort((a, b) => a - b)) {
    const px = yToX(ty);
    if (ty !== vMin && ty !== vMax) {
      kids.push(svgEl('line', { class: 'soc-grid', x1: px.toFixed(1), y1: PLOT_T, x2: px.toFixed(1), y2: PLOT_B }));
    }
    const anchor = px < PLOT_L + 16 ? 'start' : px > PLOT_R - 16 ? 'end' : 'middle';
    kids.push(svgEl('text', { class: 'soc-tick', x: px.toFixed(1), y: TICK_Y, 'text-anchor': anchor }, String(ty)));
  }

  // Орієнтири виміру (море лави, океан, бедрок, стеля): вертикальні лінії + підписи зверху у 2 ряди без накладань
  const rawLms = (dim.profile?.landmarks || [])
    .filter((/** @type {any} */ l) => l.y >= vMin && l.y <= vMax)
    .sort((/** @type {any} */ a, /** @type {any} */ b) => a.y - b.y);
  const rowEnds = [-Infinity, -Infinity];
  for (const lm of rawLms) {
    const lx = yToX(lm.y);
    const cls = lmCls(lm, dim.profile);
    kids.push(svgEl('line', { class: `soc-lm-line${cls}`, x1: lx.toFixed(1), y1: PLOT_T - 2, x2: lx.toFixed(1), y2: STRATA_Y + STRATA_H }));
    const txt = `${lm.label} (${lm.y})`;
    const wEst = estTextPx(txt, 9.2);
    let tx = lx;
    let anchor = 'middle';
    let left = lx - wEst / 2;
    let right = lx + wEst / 2;
    if (left < PLOT_L) { tx = PLOT_L; anchor = 'start'; left = PLOT_L; right = PLOT_L + wEst; }
    else if (right > PLOT_R) { tx = PLOT_R; anchor = 'end'; right = PLOT_R; left = PLOT_R - wEst; }
    let row = 0;
    if (left < rowEnds[0] + 8) row = 1;
    if (row === 1 && left < rowEnds[1] + 8) {
      row = rowEnds[0] <= rowEnds[1] ? 0 : 1;
      if (left < rowEnds[row] + 6) continue;
    }
    rowEnds[row] = right;
    const ly = row === 0 ? 11 : 23;
    kids.push(svgEl('text', { class: `soc-lm-lbl${cls}`, x: tx.toFixed(1), y: ly, 'text-anchor': anchor }, txt));
  }

  // Крива густини (гора / трапеція вгору)
  const pts = (c.points || []).filter((/** @type {any} */ p) => p.y >= vMin && p.y <= vMax);
  if (pts.length >= 2) {
    const poly = [`M ${yToX(pts[0].y).toFixed(1)} ${PLOT_B}`];
    const line = [];
    for (const p of pts) {
      const px = yToX(p.y).toFixed(1);
      const py = vToPy(p.v).toFixed(1);
      poly.push(`L ${px} ${py}`);
      line.push(`${line.length ? 'L' : 'M'} ${px} ${py}`);
    }
    poly.push(`L ${yToX(pts[pts.length - 1].y).toFixed(1)} ${PLOT_B} Z`);
    kids.push(svgEl('path', { class: 'soc-curve-fill', d: poly.join(' ') }));
    kids.push(svgEl('path', { class: 'soc-curve-stroke', d: line.join(' ') }));
    if (c.peakY != null && c.peakY >= vMin && c.peakY <= vMax) {
      const pkX = yToX(c.peakY);
      const pkY = vToPy(densityAt(pts, c.peakY));
      const tagTxt = `★ Пік Y ${c.peakY}`;
      const tagW = Math.max(66, tagTxt.length * 6.2 + 12);
      const tagH = 16;
      const tagX = Math.max(PLOT_L + 4, Math.min(PLOT_R - tagW - 4, pkX - tagW / 2));
      const tagY = Math.max(PLOT_T + 3, pkY - tagH - 7);
      kids.push(svgEl('line', { class: 'soc-peak-line', x1: pkX.toFixed(1), y1: pkY.toFixed(1), x2: pkX.toFixed(1), y2: PLOT_B }));
      kids.push(svgEl('circle', { class: 'soc-peak-dot', cx: pkX.toFixed(1), cy: pkY.toFixed(1), r: 4 }));
      kids.push(svgEl('rect', { class: 'soc-pill-mask', x: tagX.toFixed(1), y: tagY.toFixed(1), width: tagW.toFixed(1), height: tagH, rx: 3.5 }));
      kids.push(svgEl('rect', { class: 'soc-peak-bg', x: tagX.toFixed(1), y: tagY.toFixed(1), width: tagW.toFixed(1), height: tagH, rx: 3.5 }));
      kids.push(svgEl('text', { class: 'soc-peak-txt', x: (tagX + tagW / 2).toFixed(1), y: (tagY + 11.4).toFixed(1), 'text-anchor': 'middle' }, tagTxt));
    }
  } else if (c.surfaceOnly) {
    const sy = c.peakY ?? dim.profile?.surfaceY ?? dim.profile?.seaLevel ?? Math.round((vMin + vMax) / 2);
    const sx = yToX(Math.max(vMin, Math.min(vMax, sy)));
    const lbl = c.surfaceKind === 'ocean_floor' ? `Дно водойм (~Y ${sy})` : `На поверхні (~Y ${sy})`;
    const tagW = Math.max(106, lbl.length * 6 + 14);
    const tagH = 17;
    const tagX = Math.max(PLOT_L + 4, Math.min(PLOT_R - tagW - 4, sx - tagW / 2));
    const cy = PLOT_T + PLOT_H * 0.5;
    kids.push(svgEl('line', { class: 'soc-peak-line', x1: sx.toFixed(1), y1: PLOT_T + 4, x2: sx.toFixed(1), y2: PLOT_B }));
    kids.push(svgEl('circle', { class: 'soc-peak-dot', cx: sx.toFixed(1), cy: cy.toFixed(1), r: 4.5 }));
    kids.push(svgEl('rect', { class: 'soc-pill-mask', x: tagX.toFixed(1), y: (cy - tagH - 7).toFixed(1), width: tagW.toFixed(1), height: tagH, rx: 3.5 }));
    kids.push(svgEl('rect', { class: 'soc-peak-bg', x: tagX.toFixed(1), y: (cy - tagH - 7).toFixed(1), width: tagW.toFixed(1), height: tagH, rx: 3.5 }));
    kids.push(svgEl('text', { class: 'soc-peak-txt', x: (tagX + tagW / 2).toFixed(1), y: (cy - 12.2).toFixed(1), 'text-anchor': 'middle' }, lbl));
  }

  // Лінія гравця або фільтра Y
  const guideY = Number.isFinite(dim.playerY) && dim.playerY >= vMin && dim.playerY <= vMax
    ? { y: dim.playerY, lbl: `Ти Y ${dim.playerY}` }
    : (Number.isFinite(opts.markY) && /** @type {number} */ (opts.markY) >= vMin && /** @type {number} */ (opts.markY) <= vMax
      ? { y: /** @type {number} */ (opts.markY), lbl: `Фільтр Y ${opts.markY}` }
      : null);
  if (guideY) {
    const gx = yToX(guideY.y);
    const pW = Math.max(54, guideY.lbl.length * 6 + 12);
    const pH = 15;
    const pX = Math.max(PLOT_L + 4, Math.min(PLOT_R - pW - 4, gx - pW / 2));
    const pY = PLOT_B - pH - 4;
    kids.push(svgEl('line', { class: 'soc-player-line', x1: gx.toFixed(1), y1: PLOT_T, x2: gx.toFixed(1), y2: STRATA_Y + STRATA_H }));
    kids.push(svgEl('rect', { class: 'soc-pill-mask', x: pX.toFixed(1), y: pY.toFixed(1), width: pW.toFixed(1), height: pH, rx: 3.5 }));
    kids.push(svgEl('rect', { class: 'soc-player-bg', x: pX.toFixed(1), y: pY.toFixed(1), width: pW.toFixed(1), height: pH, rx: 3.5 }));
    kids.push(svgEl('text', { class: 'soc-player-txt', x: (pX + pW / 2).toFixed(1), y: (pY + 10.6).toFixed(1), 'text-anchor': 'middle' }, guideY.lbl));
  }

  const hline = svgEl('line', { class: 'soc-hover-line', x1: PLOT_L, y1: PLOT_T, x2: PLOT_L, y2: STRATA_Y + STRATA_H, visibility: 'hidden' });
  const hdot = svgEl('circle', { class: 'soc-hover-dot', cx: PLOT_L, cy: PLOT_B, r: 3.6, visibility: 'hidden' });
  const hit = svgEl('rect', { class: 'soc-hit', x: PLOT_L, y: PLOT_T, width: PLOT_W, height: (STRATA_Y + STRATA_H) - PLOT_T });
  const svg = svgEl('svg', { class: 'soc-svg soc-svg-horiz', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Горизонтальний графік висот: ${dim.name}` }, ...kids, hline, hdot, hit);

  const defY = c.peakY != null ? `Пік Y ${c.peakY}` : `Y ${dim.yMin}..${dim.yMax}`;
  const defMid = c.surfaceOnly ? (c.surfaceKind === 'ocean_floor' ? 'Генерується на дні водойм' : 'Генерується на поверхні') : `Діапазон Y ${c.oreMin}..${c.oreMax} · наведи по осі Y`;
  const defPct = c.bestMin != null && c.bestMax != null && c.bestMax > c.bestMin ? `краще ${c.bestMin}..${c.bestMax}` : '';
  const roY = h('span.soc-ro-y', null, defY);
  const roMid = h('span.soc-ro-mid', null, defMid);
  const roPct = h('span.soc-ro-pct', null, defPct);

  const onMove = (/** @type {PointerEvent} */ e) => {
    const r = svg.getBoundingClientRect();
    if (!r.width) return;
    const svgX = ((e.clientX - r.left) / r.width) * W;
    const px = Math.max(PLOT_L, Math.min(PLOT_R, svgX));
    const yVal = Math.round(vMin + ((px - PLOT_L) / PLOT_W) * spanY);
    hline.setAttribute('x1', px.toFixed(1));
    hline.setAttribute('x2', px.toFixed(1));
    hline.setAttribute('visibility', 'visible');
    const pct = densityAt(pts, yVal);
    if (pts.length >= 2 && pct > 0) {
      hdot.setAttribute('cx', px.toFixed(1));
      hdot.setAttribute('cy', vToPy(pct).toFixed(1));
      hdot.setAttribute('visibility', 'visible');
    } else {
      hdot.setAttribute('visibility', 'hidden');
    }
    const st = (dim.profile?.strata || []).find((/** @type {any} */ s) => yVal >= s.yMin && yVal <= s.yMax);
    roY.textContent = `Y ${yVal}`;
    roMid.textContent = st ? st.label : dim.name;
    roPct.textContent = pts.length >= 2 ? (pct > 0 ? `густина ${pct}%` : 'немає спавну') : '';
  };
  const onLeave = () => {
    hline.setAttribute('visibility', 'hidden');
    hdot.setAttribute('visibility', 'hidden');
    roY.textContent = defY;
    roMid.textContent = defMid;
    roPct.textContent = defPct;
  };
  hit.addEventListener('pointermove', onMove);
  hit.addEventListener('pointerleave', onLeave);

  return h('div.soc-stage', null, svg, h('div.soc-readout', null, roY, roMid, roPct));
}

/** Міні-смуга шарів порід виміру з реальними піксельними текстурами (для карток огляду вимірів в Атласі руд, G10).
 * @param {OreDimProfile | undefined} rawProfile @param {number} yMin @param {number} yMax @param {string} [dimId] */
export function buildMiniStrataSvg(rawProfile, yMin, yMax, dimId = '') {
  const prof = normalizeProfile(dimId, { y_min: yMin, y_max: yMax, profile: rawProfile });
  const { defs, barG, W, H, xOf } = buildTexturedMiniStrata(prof, dimId);
  const kids = [defs, barG, svgEl('rect', { class: 'soc-frame', x: 0, y: 2, width: W, height: 12, rx: 2.5 })];
  for (const l of prof.landmarks || []) {
    const cls = lmCls(l, prof);
    if (cls) {
      const lx = xOf(l.y);
      kids.push(svgEl('line', { class: `soc-lm-line${cls}`, x1: lx.toFixed(1), y1: 0, x2: lx.toFixed(1), y2: H }));
    }
  }
  return svgEl('svg', { class: 'soc-mini-strata', viewBox: `0 0 ${W} ${H}`, 'aria-hidden': 'true' }, ...kids);
}

/** Інтерактивний акордеон графіків висот (1..N карток руд або огляду виміру).
 * @param {any[]} cards
 * @param {{ stateKey?: string, autoOpen?: boolean, label?: string, headless?: boolean, hideSpawns?: boolean, hideDimTabs?: boolean, orientation?: 'vertical' | 'horizontal', defaultShowAll?: boolean, hideFilter?: boolean, hideBanner?: boolean, dimBarWidth?: number, markY?: number | null, onOpenOre?: (oreId: string) => void, iconOf?: (oreId: string) => string | null }} [opts] */
export function oreChartAccordion(cards, opts = {}) {
  const list = Array.isArray(cards) ? cards.filter(Boolean) : [];
  if (!list.length) return null;
  const headless = Boolean(opts.headless);
  const key = opts.stateKey || '';
  const st = (key && openState.get(key)) || {
    open: headless || Boolean(opts.autoOpen),
    cardIdx: 0,
    dimIdx: list[0]?.kind === 'ore' ? (list[0].defaultDimIdx || 0) : 0,
    zoom: false,
    selOreId: '',
    filter: '',
    showAll: Boolean(opts.defaultShowAll),
  };
  if (headless) st.open = true;
  if (opts.defaultShowAll) st.showAll = true;
  if (key) openState.set(key, st);

  const wrap = h(`div.soc-wrap${st.open ? '.is-open' : ''}${headless ? '.is-headless' : ''}`);
  const body = h('div.soc-body');

  const draw = () => {
    const cIdx = Math.max(0, Math.min(st.cardIdx, list.length - 1));
    const card = list[cIdx];
    const isDim = card.kind === 'dimension';
    const titleLabel = opts.label || (isDim ? 'Карта руд' : 'Графік висот');
    const countTxt = isDim
      ? `${card.totalOres || card.ores?.length || 0} руд`
      : (card.dimensions?.length > 1 ? `${card.dimensions.length} вим.` : `Y ${card.dimensions?.[0]?.yMin ?? ''}..${card.dimensions?.[0]?.yMax ?? ''}`);

    const toggleBtn = headless ? null : h('button.soc-toggle', {
      type: 'button',
      'aria-expanded': st.open ? 'true' : 'false',
      onclick: () => {
        st.open = !st.open;
        wrap.classList.toggle('is-open', st.open);
        toggleBtn?.setAttribute('aria-expanded', st.open ? 'true' : 'false');
        if (st.open && !body.childNodes.length) drawBody();
      },
    },
    h('span.soc-ico', null, chartIcon()),
    h('span.soc-label', null, titleLabel),
    h('span.soc-sep', null, '·'),
    h('span.soc-target', null, card.name),
    h('span.soc-count', null, countTxt),
    h('span.soc-chev', null, chevronIcon()));

    const drawBody = () => {
      const nodes = [];
      if (list.length > 1) {
        nodes.push(h('div.soc-tabs', null, list.map((c, i) => h(`button.soc-tab${i === cIdx ? '.is-active' : ''}`, {
          type: 'button',
          title: c.name,
          onclick: () => {
            st.cardIdx = i;
            st.dimIdx = c.kind === 'ore' ? (c.defaultDimIdx || 0) : 0;
            st.zoom = false;
            st.selOreId = '';
            draw();
          },
        }, h('span.soc-tab-txt', null, c.name)))));
      }
      if (!isDim) {
        const dims = card.dimensions || [];
        const dIdx = Math.max(0, Math.min(st.dimIdx, dims.length - 1));
        const dim = dims[dIdx];
        if (dim) {
          const zoomable = canZoom(dim);
          const showTabs = !opts.hideDimTabs && dims.length > 1;
          if (showTabs || zoomable) {
            nodes.push(h('div.soc-tabs-row', null,
              showTabs
                ? h('div.soc-tabs', null, dims.map((/** @type {any} */ d, /** @type {number} */ i) => h(`button.soc-tab${i === dIdx ? '.is-active' : ''}`, {
                  type: 'button',
                  title: d.name,
                  onclick: () => { st.dimIdx = i; st.zoom = false; drawBody(); },
                }, h('span.soc-tab-txt', null, d.name))))
                : h('div.soc-tabs', null, h('span.soc-tab.is-active', null, h('span.soc-tab-txt', null, dim.name))),
              zoomable ? h(`button.soc-zoom${st.zoom ? '.is-active' : ''}`, {
                type: 'button',
                onclick: () => { st.zoom = !st.zoom; drawBody(); },
              }, st.zoom ? 'Весь вимір' : '🔍 Зум') : null));
          }
          nodes.push(h('div.soc-banner', null,
            h(`span.soc-kind${kindCls(dim.profile?.kind)}`, null, dim.profile?.kindUk || 'вимір'),
            h('span.soc-summary', null, dim.profile?.summary || '')));
          nodes.push(opts.orientation === 'horizontal'
            ? buildHorizontalStage(dim, zoomable && st.zoom, { markY: opts.markY })
            : buildVerticalStage(dim, zoomable && st.zoom, { markY: opts.markY }));
          if (!opts.hideSpawns) {
            if (dim.spawnSummary) {
              const spBlock = renderSpawnSummaryBlock(dim.spawnSummary, { compact: true });
              if (spBlock) nodes.push(spBlock);
            } else {
              if (dim.veins?.length) {
                nodes.push(h('ul.soc-veins', null, dim.veins.map((/** @type {string} */ v) => h('li', null, `• ${v}`))));
              }
              if (dim.badges?.length) {
                nodes.push(h('div.soc-badges', null, dim.badges.map((/** @type {string} */ b) => h('span.soc-badge', null, b))));
              }
            }
          }
          if (dim.profile?.note) {
            nodes.push(h('div.soc-note', null, `ℹ ${dim.profile.note}`));
          }
        }
      } else {
        const prof = card.profile || {};
        const yMin = card.yMin;
        const yMax = card.yMax;
        const span = Math.max(1, yMax - yMin);
        const W = Number.isFinite(opts.dimBarWidth) && Number(opts.dimBarWidth) >= 240 ? Number(opts.dimBarWidth) : 320;
        const xOf = (/** @type {number} */ y) => ((Math.max(yMin, Math.min(yMax, y)) - yMin) / span) * W;
        const markY = Number.isFinite(opts.markY) && /** @type {number} */ (opts.markY) >= yMin && /** @type {number} */ (opts.markY) <= yMax ? /** @type {number} */ (opts.markY) : null;

        if (!opts.hideBanner) {
          nodes.push(h('div.soc-banner', null,
            h(`span.soc-kind${kindCls(prof.kind)}`, null, prof.kindUk || 'вимір'),
            h('span.soc-summary', null, prof.summary || '')));
        }

        const allOres = card.ores || [];
        const rowsHost = h('div.soc-dim-rows');
        const moreHost = h('div', { style: { display: 'flex', justifyContent: 'center' } });

        // Смужка шарів виміру (липка шапка всередині rowsHost — ідеальне піксельне вирівнювання)
        const lms = prof.landmarks || [];
        const axKids = [];
        for (const s of prof.strata || []) {
          const x1 = xOf(s.yMin);
          axKids.push(svgEl('rect', { class: `soc-st-${s.role || 'stone'}`, x: x1.toFixed(1), y: 14, width: Math.max(1.5, xOf(s.yMax) - x1).toFixed(1), height: 9 },
            svgEl('title', {}, `${s.label} (Y ${s.yMin}..${s.yMax})`)));
        }
        axKids.push(svgEl('rect', { class: 'soc-frame', x: 0, y: 14, width: W, height: 9, rx: 2 }));
        for (const l of lms) {
          const cls = lmCls(l, prof);
          if (cls) {
            const lx = xOf(l.y);
            axKids.push(svgEl('line', { class: `soc-lm-line${cls}`, x1: lx.toFixed(1), y1: 12, x2: lx.toFixed(1), y2: 25 }));
          }
        }
        /** @type {number[]} */
        const chosenAx = [yMin, yMax];
        const minGap = W >= 500 ? 34 : 26;
        for (const l of lms) {
          const x = xOf(l.y);
          if (chosenAx.every((ey) => Math.abs(xOf(ey) - x) >= minGap)) chosenAx.push(l.y);
        }
        if (W >= 500) {
          const stepAx = span > 300 ? 64 : span > 160 ? 32 : 16;
          for (let y = Math.ceil(yMin / stepAx) * stepAx; y < yMax; y += stepAx) {
            const x = xOf(y);
            if (chosenAx.every((ey) => Math.abs(xOf(ey) - x) >= minGap)) chosenAx.push(y);
          }
        }
        for (const ty of chosenAx.sort((a, b) => a - b)) {
          const x = xOf(ty);
          axKids.push(svgEl('text', { class: 'soc-tick', x: x.toFixed(1), y: 10, 'text-anchor': x < 14 ? 'start' : x > W - 14 ? 'end' : 'middle' }, String(ty)));
        }
        if (Number.isFinite(card.playerY) && card.playerY >= yMin && card.playerY <= yMax) {
          const px = xOf(card.playerY);
          axKids.push(svgEl('line', { class: 'soc-player-line', x1: px.toFixed(1), y1: 11, x2: px.toFixed(1), y2: 29 }));
        }
        if (markY != null) {
          const mx = xOf(markY);
          axKids.push(svgEl('line', { class: 'soc-player-line', x1: mx.toFixed(1), y1: 11, x2: mx.toFixed(1), y2: 29 }));
        }
        const stickyHead = h('div.soc-dim-row.is-head', null,
          h('span.soc-dim-name.is-head', null, 'Руда / шари'),
          h('span.soc-dim-bar', null, svgEl('svg', { viewBox: `0 0 ${W} 30`, 'aria-hidden': 'true' }, ...axKids)),
          h('span.soc-dim-y.is-head', null, 'Y'));

        const legendItems = lms
          .map((/** @type {any} */ l) => ({ lm: l, cls: lmCls(l, prof) }))
          .filter((/** @type {any} */ x) => x.cls);
        const legendEl = legendItems.length || markY != null
          ? h('div.soc-dim-legend', null,
            ...legendItems.map((/** @type {any} */ { lm, cls }) => h(`span.soc-dim-leg-item${cls.trim() ? `.${cls.trim()}` : ''}`, null,
              h(`span.soc-dim-leg-dot${cls.trim() ? `.${cls.trim()}` : ''}`),
              `${lm.label} (${lm.y})`)),
            Number.isFinite(card.playerY) && card.playerY >= yMin && card.playerY <= yMax
              ? h('span.soc-dim-leg-item.is-player', null, h('span.soc-dim-leg-dot.is-player'), `Ти Y ${card.playerY}`)
              : null,
            markY != null
              ? h('span.soc-dim-leg-item.is-player', null, h('span.soc-dim-leg-dot.is-player'), `Фільтр Y ${markY}`)
              : null)
          : null;

        const drawDimRows = () => {
          const q = String(st.filter || '').trim().toLowerCase();
          const filtered = q ? allOres.filter((/** @type {any} */ o) => `${o.name} ${o.mod} ${(o.hosts || []).join(' ')}`.toLowerCase().includes(q)) : allOres;
          const lim = st.showAll || q ? filtered.length : 14;
          const shown = filtered.slice(0, lim);
          mount(rowsHost, stickyHead, ...(shown.length ? shown.map((/** @type {any} */ o) => {
            const sel = st.selOreId === o.id;
            const bKids = [];
            for (const lm of lms) {
              const lx = xOf(lm.y);
              bKids.push(svgEl('line', { class: `soc-lm-line${lmCls(lm, prof)}`, x1: lx.toFixed(1), y1: 1, x2: lx.toFixed(1), y2: 18 }));
            }
            if (Number.isFinite(card.playerY) && card.playerY >= yMin && card.playerY <= yMax) {
              const px = xOf(card.playerY);
              bKids.push(svgEl('line', { class: 'soc-player-line', x1: px.toFixed(1), y1: 0, x2: px.toFixed(1), y2: 19 }));
            }
            if (markY != null) {
              const mx = xOf(markY);
              bKids.push(svgEl('line', { class: 'soc-player-line', x1: mx.toFixed(1), y1: 0, x2: mx.toFixed(1), y2: 19 }));
            }
            for (const sp of o.spans || []) {
              const x1 = xOf(sp.yMin);
              const bw = Math.max(3.5, xOf(sp.yMax) - x1);
              bKids.push(svgEl('rect', { class: 'soc-bar-span', x: x1.toFixed(1), y: 5.5, width: bw.toFixed(1), height: 8, rx: 2 }));
            }
            if (o.peakY != null) {
              const px = xOf(o.peakY);
              bKids.push(svgEl('polygon', { class: 'soc-bar-peak', points: `${px.toFixed(1)},2.5 ${(px + 3.5).toFixed(1)},9.5 ${px.toFixed(1)},16.5 ${(px - 3.5).toFixed(1)},9.5` }));
            }
            const yRangeTxt = o.surfaceOnly ? 'поверхня' : `${o.yMin}..${o.yMax}`;
            const icUrl = typeof opts.iconOf === 'function' ? opts.iconOf(o.id) : null;
            return h('div', null,
              h(`button.soc-dim-row${sel ? '.is-selected' : ''}`, {
                type: 'button',
                title: `${o.name}: ${o.surfaceOnly ? 'на поверхні' : `Y ${o.yMin}..${o.yMax}`}`,
                onclick: () => { st.selOreId = sel ? '' : o.id; drawDimRows(); },
                ondblclick: opts.onOpenOre ? () => { opts.onOpenOre?.(o.id); } : undefined,
              },
              h('span.soc-dim-name', null,
                icUrl ? h('img.soc-dim-ic', { src: icUrl, alt: '', width: 16, height: 16, loading: 'lazy' }) : null,
                h('span.soc-dim-name-txt', null, o.name)),
              h('span.soc-dim-bar', null, svgEl('svg', { viewBox: `0 0 ${W} 19`, 'aria-hidden': 'true' }, ...bKids)),
              h('span.soc-dim-y', null, yRangeTxt)),
              sel ? h('div.soc-row-detail', null,
                h('div.soc-row-detail-top', null,
                  h('div', null, h('strong', null, o.name), ` · ${o.mod || ''} · `, o.surfaceOnly ? 'на поверхні' : `Y ${o.yMin}..${o.yMax}${o.peakY != null ? ` (пік Y ${o.peakY})` : ''}`),
                  opts.onOpenOre ? h('button.soc-open-btn', { type: 'button', onclick: () => opts.onOpenOre?.(o.id) }, 'Графік висот →') : null),
                o.hosts?.length ? h('div.muted', null, `Носії: ${o.hosts.join(', ')}`) : null,
                o.badges?.length ? h('div.soc-badges', null, o.badges.map((/** @type {string} */ b) => h('span.soc-badge', null, b))) : null) : null);
          }) : [h('div.soc-note', null, 'За фільтром нічого не знайдено.')]));
          mount(moreHost, !st.showAll && !q && filtered.length > lim
            ? h('button.soc-more', { type: 'button', onclick: () => { st.showAll = true; drawDimRows(); } }, `Показати ще ${filtered.length - lim} руд`)
            : null);
        };

        if (!opts.hideFilter && allOres.length > 10) {
          nodes.push(h('input.soc-filter', {
            type: 'text',
            value: st.filter || '',
            placeholder: `Фільтр руд у вимірі (${allOres.length})…`,
            oninput: (/** @type {Event} */ e) => { st.filter = /** @type {HTMLInputElement} */ (e.target).value; drawDimRows(); },
          }));
        }

        drawDimRows();
        nodes.push(h('div.soc-dim-box', null, legendEl, rowsHost, moreHost));
        if (prof.note) nodes.push(h('div.soc-note', null, `ℹ ${prof.note}`));
      }
      mount(body, ...nodes);
    };

    mount(wrap, toggleBtn, body);
    if (st.open) drawBody();
  };

  draw();
  return wrap;
}
