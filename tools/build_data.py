# Зводить raw/ + content/ → docs/data/*.json і перевіряє посилання. Запуск з atm11_guide: python3 -I tools/build_data.py [--check]
# Вихід: mods.json (усі моди: авто + ручне), enchantments.json (K19, build_enchantments.py), item_groups.json (K20, build_item_groups.py), search.json (build_search.py, G7), keys.json (build_keys.py), guide.json + notes/ + qicons.json (build_chapters.py), classes.json, stages.json, roadmap.json, branches.json, facts.json, meta.json; звіт — raw/build_report.txt
import os, sys, glob, re, datetime, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import RAW, CONTENT, DOCS, DATA, UA, jload, jsave, ore_icon_ids, strata_block_ids
refs_of_ = lambda x: [x['ref']] if isinstance(x.get('ref'), str) else list(x.get('ref') or [])
import build_keys, build_chapters, build_names, build_search, build_enchantments, build_item_groups, hashlib
from human_src import Humanizer

PERF = re.compile(r'sodium|ferrite|modernfix|immediatelyfast|fastsuite|fastfurnace|fastbench|spark|imfast|flickerfix|maxhealthfix|attributefix|netherportalfix|crash|bcc|clumps|getittogether', re.I)
LIB = re.compile(r'\b(lib|library|api|core|codelib|framework|config)\b|lib$|^lib|corelib|configlib', re.I)

def auto_class(m):
    """Чернетка для модів без ручного опису (позначається auto: true). Ручне в content/mods/*.json завжди перемагає."""
    c = m.get('counts', {}); n = c.get('item', 0) + c.get('block', 0)
    blob = f"{m['id']} {m.get('name', '')} {m.get('desc_en', '')}"
    if m.get('kind') == 'library-jar': return ['library'], 'library'
    if PERF.search(m['id']) or PERF.search(m.get('name', '')): return ['perf'], 'perf'
    if n <= 2 and LIB.search(blob): return ['library'], 'library'
    if n <= 2: return ['qol'], 'qol'
    return [], 'content'

FEAT_IDS = ('dimension', 'boss', 'dungeon', 'biome', 'ores', 'mobs')

def auto_features(m):
    """Піктограми можливостей з raw (extract_mods → world). Ручне content.features повністю замінює автоматичне."""
    w = m.get('world') or {}; f = []
    if w.get('dims'): f.append('dimension')
    if w.get('bosses'): f.append('boss')
    if w.get('structures', 0) >= 1: f.append('dungeon')
    if w.get('biomes', 0) >= 2: f.append('biome')
    if w.get('ores', 0) >= 1: f.append('ores')
    if w.get('eggs', 0) >= 2: f.append('mobs')                     # лише яйця виклику (кількість entity у lang дає хибні: снаряди, машини)
    return f

def uk_dim_names():
    """Українські назви вимірів з нашого перекладу (ua_work/review/effective.tsv: key, ns, src, en, uk)."""
    p = os.path.join(UA, 'review', 'effective.tsv'); out = {}
    if os.path.exists(p):
        for line in open(p, encoding='utf-8'):
            if 'dimension' in line.split('\t', 1)[0]:
                c = line.rstrip('\n').split('\t')
                if len(c) >= 5: out[c[0]] = c[4]
    return out

def icon_ids(*objs):
    """Усі ID предметів із полів icons / icon / done_by.items (як у tools/extract_icons.py)."""
    out = set()
    def walk(o):
        if isinstance(o, dict):
            for k, v in o.items():
                if k in ('icons', 'icon') and isinstance(v, (list, str)):
                    out.update(x for x in ([v] if isinstance(v, str) else v) if isinstance(x, str) and re.match(r'^[a-z0-9_.-]+:[a-z0-9_/.-]+$', x))
                elif k == 'done_by' and isinstance(v, dict):
                    out.update(x for x in (v.get('items') or []) if isinstance(x, str) and re.match(r'^[a-z0-9_.-]+:[a-z0-9_/.-]+$', x))
                else: walk(v)
        elif isinstance(o, list):
            for v in o: walk(v)
    for o in objs: walk(o)
    return out

def load_curated():
    cur = {}
    for f in sorted(glob.glob(os.path.join(CONTENT, 'mods', '*.json'))):
        d = jload(f, {})
        for k, v in d.items():
            if k.startswith('_'): continue
            if k in cur: print('!! мод описано двічі:', k, os.path.basename(f))
            cur[k] = dict(v, _file=os.path.basename(f))
    return cur

def fingerprint():
    """Відбиток версії бази (C2): sha256 усіх файлів docs/data, крім meta.json і прогресу сейву. Міст віддає відбиток бази, яку прочитав, у /state; сайт порівнює зі своїм meta.json."""
    h = hashlib.sha256()
    for root, dirs, files in os.walk(DATA):
        dirs[:] = sorted(d for d in dirs if d != 'progress'); rel = os.path.relpath(root, DATA).replace(os.sep, '/')
        for fn in sorted(files):
            if not fn.endswith('.json') or (rel == '.' and (fn == 'meta.json' or fn.startswith('progress'))): continue
            h.update(f'{rel}/{fn}'.encode()); h.update(open(os.path.join(root, fn), 'rb').read())
    return h.hexdigest()[:12]

def main():
    rep = []; warn = lambda s: (rep.append('!! ' + s))
    auto = jload(os.path.join(RAW, 'mods_auto.json'), [])
    classes = jload(os.path.join(CONTENT, 'classes.json'))
    cls_ids = {c['id'] for c in classes['classes']}; role_ids = {r['id'] for r in classes['roles']}
    cur = load_curated(); ids = {m['id'] for m in auto}
    stages = jload(os.path.join(CONTENT, 'stages.json'), {'stages': []})
    st_ids = {s['id'] for s in stages['stages']}
    mods = []; ukd = uk_dim_names()
    for m in auto:
        c = cur.get(m['id'], {})
        ac, ar = auto_class(m)
        out = {k: v for k, v in m.items() if k not in ('primary', 'world')}
        w = m.get('world') or {}
        out['features'] = c.get('features', auto_features(m))
        dims = c.get('dims', [{'id': d['id'], 'name': ukd.get(d.get('key') or '', d['name'])} for d in w.get('dims', [])])
        if dims: out['dims'] = dims
        if w.get('bosses'): out['bosses'] = w['bosses']
        for f in out['features']:
            if f not in FEAT_IDS: warn(f"{m['id']}: невідома можливість {f}")
        out['cls'] = c.get('cls') or ac
        out['role'] = c.get('role') or ar
        out['auto'] = not bool(c)
        for k in ('uk', 'what', 'synergy', 'tips', 'spoiler', 'stage', 'parent', 'chapter', 'book', 'branch', 'links', 'aka', 'icons', 'verify', 'ref', 'ingame', 'abs_ok'):
            if k in c: out[k] = c[k]
        for f in ('what', 'tips'):                                       # G6b: пункт — рядок або {"t": текст, "ref": …} → сайт отримує рядки, ref пунктів — item_ref {поле: {індекс: ref}}
            if not isinstance(out.get(f), list): continue
            xs = []
            for i, x in enumerate(out[f]):
                if isinstance(x, dict):
                    if not isinstance(x.get('t'), str): warn(f"{m['id']}: {f}[{i}] — об'єкт без рядка t")
                    if x.get('ref'): out.setdefault('item_ref', {}).setdefault(f, {})[str(i)] = x['ref']
                    x = x.get('t', '')
                xs.append(x)
            out[f] = xs
        if c and out['role'] in ('content', 'addon') and 'features' not in c: warn(f"{m['id']}: features не задано явно (автовизначення неточне — див. GUIDE_HANDOFF §3)")
        for x in out['cls']:
            if x not in cls_ids: warn(f"{m['id']}: невідомий клас {x}")
        if out['role'] not in role_ids: warn(f"{m['id']}: невідома роль {out['role']}")
        for s in (out.get('stage') or []):
            if s not in st_ids: warn(f"{m['id']}: невідомий етап {s}")
        for sy in out.get('synergy', []):
            if sy.get('mod') not in ids: warn(f"{m['id']}: синергія з невідомим модом {sy.get('mod')}")
        if out.get('parent') and out['parent'] not in ids: warn(f"{m['id']}: невідомий батьківський мод {out['parent']}")
        mods.append(out)
    byid = {m['id']: m for m in mods}                                       # G6b: зворотні синергії — партнер бачить запис мода-власника (один механізм — один запис)
    for m in mods:
        for sy in m.get('synergy', []):
            t = byid.get(sy.get('mod'))
            if not t: continue
            if any(x.get('mod') == m['id'] and set(refs_of_(x)) & set(refs_of_(sy)) for x in t.get('synergy', [])): warn(f"{m['id']} ⇄ {t['id']}: синергія описана з обох боків зі спільним ref — залиште один запис (партнер бачить synergy_in)")
            t.setdefault('synergy_in', []).append({'mod': m['id'], **{k: sy[k] for k in ('why', 'src', 'ref', 'ingame') if k in sy}})
    for k in cur:
        if k not in ids: warn(f'content: мода {k} немає в збірці ({cur[k]["_file"]})')
    # дорожня карта: вузли посилаються на моди, етапи й умови виконання (done_by)
    road = jload(os.path.join(CONTENT, 'roadmap.json'), {'lanes': [], 'nodes': [], 'edges': []})
    nid = {n['id'] for n in road.get('nodes', [])}
    idb = jload(os.path.join(RAW, 'icons_auto.json'), {}) or {}; items = {}
    qmap = {}; qinfo = {}
    for qf in sorted(glob.glob(os.path.join(DATA, 'quests', '*.json'))):
        fn = os.path.splitext(os.path.basename(qf))[0]
        if fn == 'index': continue
        for q in jload(qf, {}).get('quests', []): qmap[q['id']] = (fn, q.get('title', q['id']))
    for n in road.get('nodes', []):
        if n.get('stage') not in st_ids: warn(f"roadmap {n['id']}: невідомий етап {n.get('stage')}")
        for mm in n.get('mods', []):
            if mm not in ids: warn(f"roadmap {n['id']}: невідомий мод {mm}")
        db = n.get('done_by')
        if n.get('na') and not db: continue                    # «у цій версії недоступно» — умов виконання немає
        if not isinstance(db, dict) or not any(db.get(k) for k in ('quests', 'advancements', 'items')):
            warn(f"roadmap {n['id']}: немає умов виконання done_by (quests / advancements / items)")
        else:
            for k in db:
                if k not in ('quests', 'advancements', 'items'): warn(f"roadmap {n['id']}: невідомий ключ done_by.{k}")
            for qid in (db.get('quests') or []):
                if qid not in qmap: warn(f"roadmap {n['id']}: невідомий квест done_by {qid}")
                else: qinfo[qid] = {'title': qmap[qid][1], 'chapter': qmap[qid][0]}
            for aid in (db.get('advancements') or []):
                ns = aid.split(':', 1)[0] if ':' in aid else ''
                if not ns or (ns != 'minecraft' and ns not in ids) or ':recipes/' in aid:
                    warn(f"roadmap {n['id']}: підозріле досягнення done_by {aid}")
            for iid in (db.get('items') or []):
                if iid not in idb: warn(f"roadmap {n['id']}: невідомий предмет done_by {iid}")
    if qinfo: road['quest_info'] = qinfo
    from adv_names import adv_names                                    # українські назви досягнень done_by (з jar + effective.tsv)
    advs = sorted({x for n in road.get('nodes', []) for x in (n.get('done_by') or {}).get('advancements', [])})
    ainfo = adv_names(advs)
    for x in advs:
        if x not in ainfo: warn(f'roadmap: досягнення done_by {x} без назви — немає в jar? (перевірити ID)')
    if ainfo: road['adv_info'] = ainfo
    gids = {g['id'] for g in road.get('groups', [])}
    sord = {x['id']: i for i, x in enumerate(stages['stages'])}; nst = {n['id']: n.get('stage') for n in road.get('nodes', [])}
    for n in road.get('nodes', []):
        if n.get('group') and n['group'] not in gids: warn(f"roadmap {n['id']}: невідоме сузір'я {n['group']}")
        if n.get('lane') not in cls_ids: warn(f"roadmap {n['id']}: невідомий клас {n.get('lane')}")
    for g in road.get('groups', []):
        for mm in g.get('mods', []):
            if mm not in ids: warn(f"roadmap група {g['id']}: невідомий мод {mm}")
    for e in road.get('edges', []):
        for x in (e.get('from'), e.get('to')):
            if x not in nid: warn(f'roadmap: ребро на невідомий вузол {x}')
        if e.get('kind') in ('req', 'syn') and not e.get('src'): warn(f"roadmap: ребро {e.get('from')}→{e.get('to')} ({e.get('kind')}) без джерела src (квест / рецепт / KubeJS / конфіг)")
        if e.get('kind') not in ('req', 'syn', 'opt'): warn(f"roadmap: ребро {e.get('from')}→{e.get('to')}: невідомий тип {e.get('kind')}")
        if e.get('from') in nst and e.get('to') in nst and sord.get(nst[e['from']], 0) > sord.get(nst[e['to']], 0):
            warn(f"roadmap: ребро {e['from']}→{e['to']} іде вгору (з пізнішого етапу в ранній)")
    branches = []
    for f in sorted(glob.glob(os.path.join(CONTENT, 'branches', '*.json'))):
        b = jload(f); b.setdefault('id', os.path.splitext(os.path.basename(f))[0]); branches.append(b)
        for mm in b.get('mods', []):
            if mm not in ids: warn(f"branch {b['id']}: невідомий мод {mm}")
        sids = {st.get('id') for st in b.get('steps', [])}
        for st in b.get('steps', []):
            w = f"branch {b['id']}/{st.get('id')}"
            if not st.get('src'): warn(f"{w}: крок без джерела src (квест / книга / рецепт / KubeJS / конфіг)")
            qs = []
            for qid in st.get('quests', []):
                if qid not in qmap: warn(f"{w}: невідомий квест {qid}")
                else: qs.append({'id': qid, 'chapter': qmap[qid][0], 'title': qmap[qid][1]})
            if qs: st['q'] = qs
        for a, c in b.get('links', []):
            if a not in sids or c not in sids: warn(f"branch {b['id']}: зв'язок на невідомий крок {a}→{c}")
        if b.get('chapter') and b['chapter'] not in {v[0] for v in qmap.values()}: warn(f"branch {b['id']}: невідома глава {b['chapter']}")
    # сюжетний лор і бестіарій (content/lore.json) → docs/data/lore.json
    lore = jload(os.path.join(CONTENT, 'lore.json'), {'entries': []})
    ch_files = {v[0] for v in qmap.values()}
    for l in lore.get('entries', []):
        for k in ('id', 'title', 'kind', 'mod', 'summary', 'canon', 'href'):
            if not l.get(k): warn(f"лор {l.get('id')}: немає поля {k}")
        if l.get('kind') not in ('world', 'boss', 'creature'): warn(f"лор {l.get('id')}: невідомий kind {l.get('kind')}")
        if l.get('mod') != 'minecraft' and l.get('mod') not in ids: warn(f"лор {l.get('id')}: невідомий мод {l.get('mod')}")
        for mm in (l.get('mods') or []):
            if mm not in ids: warn(f"лор {l.get('id')}: невідомий мод у mods[] {mm}")
        hl = l.get('href', '')
        if hl.startswith('#/mod/') and hl[6:] not in ids: warn(f"лор {l.get('id')}: невідомий мод у href {hl}")
        if hl.startswith('#/chapter/') and hl.split('/')[2] not in ch_files: warn(f"лор {l.get('id')}: невідома глава у href {hl}")
    # іконки предметів (tools/extract_icons.py → raw/icons_auto.json) → docs/data/items.json: content/ + представницькі блоки руд (K44)
    ores_raw = jload(os.path.join(RAW, 'ores_auto.json'), None)       # K43: генерація руд і висоти Y (tools/extract_ores.py) → docs/data/ores.json
    for i in sorted(icon_ids(road, branches, cur, lore) | ore_icon_ids(ores_raw)):
        if i in idb: items[i] = idb[i]
        else: warn(f'іконки {i} немає — запустіть tools/extract_icons.py')
    for sb in sorted(strata_block_ids(ores_raw)):
        ns, _, p = sb.partition(':')
        if not os.path.isfile(os.path.join(DOCS, 'img', 'strata', ns, p + '.png')):
            warn(f'текстури породи {sb} немає (docs/img/strata/{ns}/{p}.png) — запустіть tools/extract_icons.py --strata')
    # факти збірки (content/facts.json) — єдине джерело для #/assistant і ШІ-компаньйона
    facts = jload(os.path.join(CONTENT, 'facts.json'), {'facts': []})
    for f in facts['facts']:
        for k in ('id', 'title', 'text', 'href'):
            if not f.get(k): warn(f"факт {f.get('id')}: немає поля {k}")
        h = f.get('href', '')
        if h.startswith('#/roadmap?node=') and h.split('=', 1)[1] not in nid: warn(f"факт {f['id']}: невідома віха {h}")
        if h.startswith('#/mod/') and h[6:] not in ids: warn(f"факт {f['id']}: невідомий мод {h}")
        if f.get('stage') and f['stage'] not in st_ids: warn(f"факт {f['id']}: невідомий етап {f['stage']}")
    # машинні посилання ref (сито, сесія S): формат <схема>:<значення>; розв'язує їх за індексами tools/audit_fidelity.py (refcheck.py)
    from refcheck import SCHEMES, refs_of
    recs = [(f"мод {m['id']} → {sy.get('mod')}", sy) for m in mods for sy in m.get('synergy', [])] + [(f"мод {m['id']} (текст)", m) for m in mods if 'ref' in m] + [(f"мод {m['id']} {f}[{i}]", {'ref': r}) for m in mods for f, d in (m.get('item_ref') or {}).items() for i, r in d.items()] + [(f"віха {n['id']}", n) for n in road.get('nodes', [])] + \
           [(f"ребро {e.get('from')}→{e.get('to')}", e) for e in road.get('edges', [])] + [(f"гілка {b['id']}/{st.get('id')}", st) for b in branches for st in b.get('steps', [])] + \
           [(f"факт {f.get('id')}", f) for f in facts['facts']] + [(f"лор {l.get('id')}", l) for l in lore.get('entries', [])]
    for w, x in recs:
        if 'ref' in x and not isinstance(x['ref'], (str, list)): warn(f'{w}: ref — рядок або список рядків')
        for r in refs_of(x):
            if not isinstance(r, str) or r.lstrip('!').split(':', 1)[0] not in SCHEMES or ':' not in r: warn(f'{w}: ref «{r}» — невідомий формат (схеми: {", ".join(SCHEMES)})')
    ks = build_keys.build(warn, '--check' not in sys.argv, ids)       # вкладка «Клавіші» → docs/data/keys.json
    cs = build_chapters.build(warn, '--check' not in sys.argv)       # вкладка «Квести»: огляди глав, дописи, іконки → guide.json, notes/, qicons.json
    nm = build_names.build(warn, '--check' not in sys.argv)          # назви з перекладу для моста компаньйона → names.json (C2)
    en = build_enchantments.build(warn, '--check' not in sys.argv)   # K19: зачарування зі знімка гри → enchantments.json
    ig = build_item_groups.build(warn, '--check' not in sys.argv)   # K20: групи предметів з ознак гри → item_groups.json
    nm_items = (jload(os.path.join(DATA, 'names.json'), {}) or {}).get('items') or {}
    for iid, rec in items.items():
        nv = nm_items.get(iid)
        if isinstance(nv, list) and nv and (not rec.get('uk') or rec.get('uk') == '%s'):
            rec['uk'] = nv[0]
            if len(nv) > 1 and nv[1] and (not rec.get('en') or rec.get('en') == '%s'):
                rec['en'] = nv[1]
    # K21 (§4 Б12): «Джерело» (src) — людською мовою для сайту й моста: id → назви з гри, шляхи → «налаштування / скрипт /
    # дані / код мода <Мод>» (tools/human_src.py); content/ і ref (для сита) не змінюються
    hs = Humanizer(jload(os.path.join(DATA, 'names.json'), {}) or {}, mods, os.path.join(RAW, 'recipes.db'))
    srcs = [x for m in mods for k in ('synergy', 'synergy_in') for x in m.get(k, []) if isinstance(x, dict)] \
        + list(road.get('edges', [])) + [st for b in branches for st in b.get('steps', [])]
    hs_changed = 0
    for x in srcs:
        if isinstance(x.get('src'), str) and x['src']:
            h = hs.text(x['src'])
            if h != x['src']: x['src'] = h; hs_changed += 1
    rep.append(f'джерело (src) людською мовою: змінено {hs_changed} з {sum(1 for x in srcs if x.get("src"))}; лишилось id / шляхів {len(hs.residual)}'
               + (f' ({", ".join(sorted(set(hs.residual))[:8])}…)' if hs.residual else ''))
    wg = jload(os.path.join(RAW, 'worldgen_blocks_auto.json'), None)   # C6b: блоки генерації світу (tools/extract_worldgen.py) → для «моє» в компаньйоні
    if wg and not wg.get('vanilla'): warn('worldgen_blocks_auto.json без ванільних структур — не беру (extract_worldgen.py з клієнтським jar)'); wg = None
    if not ores_raw or not ores_raw.get('ores'):
        warn('ores_auto.json немає або порожній — запустіть tools/extract_ores.py')
        ores_raw = None
    else:
        for o in ores_raw['ores']:
            if not o.get('id') or not o.get('name') or not o.get('spawns'):
                warn(f"руда {o.get('id')}: неповний запис у ores_auto.json")
    stat = collections.Counter('curated' if not m['auto'] else ('auto:' + m['role']) for m in mods)
    meta = {'built': datetime.datetime.now().strftime('%Y-%m-%d %H:%M'), 'mods': len(mods), 'curated': stat['curated'],
            'content_mods': sum(1 for m in mods if m['role'] in ('content', 'addon')), 'lore': len(lore.get('entries', [])),
            'ores': len(ores_raw['ores']) if ores_raw else 0}
    sr = {'rows': 0}
    if '--check' not in sys.argv:
        jsave(os.path.join(DATA, 'mods.json'), mods, compact=True)
        jsave(os.path.join(DATA, 'classes.json'), classes)
        jsave(os.path.join(DATA, 'stages.json'), stages)
        jsave(os.path.join(DATA, 'roadmap.json'), road)
        jsave(os.path.join(DATA, 'branches.json'), branches)
        jsave(os.path.join(DATA, 'items.json'), items)
        jsave(os.path.join(DATA, 'facts.json'), facts)
        jsave(os.path.join(DATA, 'lore.json'), lore)
        if ores_raw: jsave(os.path.join(DATA, 'ores.json'), ores_raw, compact=True)
        sr = build_search.build(warn, True, mods, road, branches, items, stages.get('stages', []), classes.get('classes', []), lore.get('entries', []), ores_raw)   # G7: глобальний пошук сайту → search.json
        if wg: jsave(os.path.join(DATA, 'worldgen_blocks.json'), {'generated': wg.get('generated'), 'count': len(wg.get('blocks', [])), 'blocks': wg.get('blocks', [])}, compact=True)
        meta['fingerprint'] = fingerprint()
        jsave(os.path.join(DATA, 'meta.json'), meta)
    open(os.path.join(RAW, 'build_report.txt'), 'w', encoding='utf-8').write('\n'.join(rep) + '\n')
    print('модів', len(mods), dict(stat), '| етапів', len(st_ids), '| вузлів карти', len(nid), '| гілок', len(branches), '| лору', len(lore.get('entries', [])), '| руд', len(ores_raw['ores']) if ores_raw else 0, '| іконок', len(items), '| з можливостями', sum(1 for m in mods if m['features']),
          f"| клавіш {ks['keys']} (конфліктів {ks['conflicts']}, можливих {ks['maybe']}, важливих непризначених {ks['imp_unbound']})",
          f"| назв {nm['items']} / істот {nm['entities']}", f"| зачарувань {en['enchantments']} (код: {en['code']})", f"| груп предметів {len(ig['groups'])} ({ig['items']} предм.)", f"| пошук {sr['rows'] if '--check' not in sys.argv else '-'}", f"| блоків генерації світу {len(wg['blocks']) if wg else 0}",
          f"| глав з оглядом {cs['guides']} (прихованих {cs['hidden']}), дописів {cs['notes']} (⚑ {cs['verify']}), німих {cs['silent']}, іконок квестів {cs['qicons']}", '| попереджень', len(rep))
    for r in rep[:15]: print('  ', r)
if __name__ == '__main__': main()
