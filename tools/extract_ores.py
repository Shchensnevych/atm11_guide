# Генерація руд, геод і мінеральних ресурсів ATM11 (K43): одна база для сайту й ATM11-Companion.
# Джерела — 100 % реальні файли збірки (без хардкоду під окремі руди):
#   1) клієнтський jar Minecraft (common.CLIENT_JARS), jar NeoForge з mmc-pack.json, усі mod jars (+ jarjar);
#   2) kubejs/data + kubejs/dynamic_data (за index.json, лише встановлені моди) + ServerEvents.generateData з raw/kubejs_index.json
#      (mining_dim.js, disable_biome_modifier.js тощо);
#   3) конфіги модів, на які посилаються кастомні biome_modifier (geore-common.toml, mysticalagriculture-common.toml,
#      mysticalagradditions-common.toml, ae2-common.toml).
# Результат: raw/ores_auto.json + звіт raw/ores_report.md → tools/build_data.py → docs/data/ores.json.
# Запуск з atm11_guide: py -X utf8 -I tools/extract_ores.py
import os, sys, glob, json, zipfile, io, re, datetime, collections
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import MC, MODS, RAW, DATA, CLIENT_JARS, jload, jsave, json5, tomli

# Породи й заповнювачі, які самі трапляються на кроці underground_ores, але не є рудами/мінералами для видобутку
NON_ORE_BLOCKS = {
    'minecraft:dirt', 'minecraft:gravel', 'minecraft:sand', 'minecraft:red_sand', 'minecraft:clay',
    'minecraft:granite', 'minecraft:diorite', 'minecraft:andesite', 'minecraft:tuff', 'minecraft:calcite',
    'minecraft:smooth_basalt', 'minecraft:basalt', 'minecraft:blackstone', 'minecraft:magma_block',
    'minecraft:soul_sand', 'minecraft:soul_soil', 'minecraft:netherrack', 'minecraft:deepslate',
    'minecraft:stone', 'minecraft:cobblestone', 'minecraft:end_stone', 'minecraft:obsidian',
    'minecraft:ice', 'minecraft:packed_ice', 'minecraft:blue_ice', 'minecraft:snow_block',
    'minecraft:mud', 'minecraft:packed_mud', 'minecraft:dripstone_block', 'minecraft:moss_block',
    'minecraft:sculk', 'minecraft:air', 'minecraft:cave_air', 'minecraft:void_air',
    'minecraft:water', 'minecraft:lava', 'minecraft:bedrock', 'minecraft:terracotta',
    'minecraft:sandstone', 'minecraft:red_sandstone', 'minecraft:prismarine', 'minecraft:sponge',
    'minecraft:infested_stone', 'minecraft:infested_deepslate', 'minecraft:infested_cobblestone',
    'minecraft:suspicious_sand', 'minecraft:suspicious_gravel', 'minecraft:rooted_dirt',
    'minecraft:coarse_dirt', 'minecraft:podzol', 'minecraft:mycelium', 'minecraft:grass_block',
    'minecraft:raw_iron_block', 'minecraft:raw_copper_block', 'minecraft:raw_gold_block',
}
NON_ORE_PATH_RX = re.compile(
    r'(^|_)(dirt|gravel|sand|clay|mud|soil|silt|turf|loam|peat|granite|diorite|andesite|tuff|limestone|'
    r'marble|slate|shale|basalt|gabbro|rhyolite|jasper|scoria|pumice|chalk|travertine|terracotta|'
    r'stone|cobblestone|moss|sculk|infested|silverfish|ice_patch|snow|water|lava|oil|fuel|ash|'
    r'sandstone|netherrack|deepslate|end_stone|depthrock|shiverstone|holystone|aether_dirt|aether_grass|'
    r'undershale|agiosite|crudstone|icestone|ferrosite|moon_stone|moon_sand|mars_stone|venus_stone|'
    r'sediment|tremblecrust|dreadrock|quarried_stone|abyssal_stone|darkstone|otherstone|soulstone|'
    r'chiseled|bricks|polished|slab|stairs|wall|planks|log|wood|leaves|sapling|flower|grass|fern|'
    r'vine|mushroom|fungus|bush|crop|berry|lily|kelp|seagrass|coral|nest|hive)$'
)
# Позитивні ознаки рудного/мінерального блока поза c:ores (для геод, ресурсних вузлів, кристалів, особливих руд)
MINERAL_BLOCK_RX = re.compile(
    r'(^|_)(ores?|debris|budding_[a-z0-9_]+|resource_node|stella_arcanum|asterite_debris|'
    r'runic_stone|runic_deepslate|dry_ice|soulium_ore|iesnium_ore_natural|crystal_[a-z0-9_]+)$'
)

# Породи-носії (tag / block → коротка людська назва українською)
HOST_LABELS = {
    '#minecraft:stone_ore_replaceables': 'камінь',
    '#minecraft:deepslate_ore_replaceables': 'глибинсланець',
    '#minecraft:base_stone_overworld': 'камінь / глибинсланець',
    '#minecraft:base_stone_nether': 'незерак / породи Незеру',
    '#minecraft:nether_carver_replaceables': 'породи Незеру',
    '#minecraft:overworld_carver_replaceables': 'породи Верхнього світу',
    'minecraft:stone': 'камінь',
    'minecraft:deepslate': 'глибинсланець',
    'minecraft:netherrack': 'незерак',
    'minecraft:blackstone': 'чорнокамінь',
    'minecraft:basalt': 'базальт',
    'minecraft:end_stone': 'ендерняк',
    'minecraft:dirt': 'земля',
    'minecraft:grass_block': 'блок трави',
    'minecraft:sand': 'пісок',
    'minecraft:gravel': 'гравій',
    'minecraft:tuff': 'туф',
    'minecraft:soul_sand': 'пісок душ',
    'minecraft:soul_soil': 'ґрунт душ',
    'minecraft:bedrock': 'корінна порода (бедрок)',
    'undergarden:depthrock': 'глибинний камінь (Depthrock)',
    'undergarden:shiverstone': 'мерзлокамінь (Shiverstone)',
    'undergarden:tremblecrust': 'тремтлива кора (Tremblecrust)',
    'undergarden:dreadrock': 'жахокамінь (Dreadrock)',
    'aether_ii:holystone': 'святокамінь (Holystone)',
    'aether_ii:undershale': 'підсланець (Undershale)',
    'aether_ii:agiosite': 'агіозит',
    'aether_ii:ferrosite': 'ферозит',
    'stellaris:moon_stone': 'місячний камінь',
    'stellaris:moon_deepslate': 'місячний глибинсланець',
    'allthemodium:ancient_stone': 'давній камінь Іншого світу',
    '#alltheores:ore_replaceables/other': 'породи Іншого світу',
    '#undergarden:base_stone_undergarden': 'породи Підземного саду',
    '#aether_ii:aether_island_blocks': 'породи Етеру II',
}

# Відомі виміри-клони, що наслідують пресет біомів Overworld (щоб не дублювати кожну руду Верхнього світу ×3)
OVERWORLD_PRESET_CLONES = {'witchery:dream_world', 'witchery:nightmare_world'}

DIM_FALLBACK_UK = {
    'minecraft:overworld': 'Верхній світ',
    'minecraft:the_nether': 'Незер',
    'minecraft:the_end': 'Енд',
    'allthemodium:mining': 'Вимір видобутку',
    'allthemodium:the_other': 'Інший світ (The Other)',
    'allthemodium:the_beyond': 'Замежжя (The Beyond)',
    'undergarden:undergarden': 'Підземний сад',
    'aether_ii:aether_holy_isles': 'Етер II (Святі острови)',
    'stellaris:moon': 'Місяць (Stellaris)',
    'stellaris:earth_orbit': 'Орбіта Землі',
    'neovitae:dungeon': 'Демонічне підземелля (Neo Vitae)',
    'thaumaturge:outer_lands': 'Зовнішні землі (Thaumaturge)',
    'mahoutsukai:reality_marble': 'Мармурова реальність',
}

SPECIAL_LABELS = {
    'cave_exposed_up': 'на стінах і стелях печер (відкрито в повітря)',
    'cave_exposed_down': 'на підлозі й уступах печер (відкрито в повітря)',
    'cave_exposed': 'у стінах печер (відкрито в повітря)',
    'under_lava': 'під лавою',
    'under_water': 'під водою (на дні водойм)',
    'surface': 'на поверхні',
    'geode': 'жеода (кристалічна порожнина)',
    'meteorite': 'метеорит / кратер',
    'resource_node': 'поверхневий ресурсний вузол Oritech (для бура Bedrock / Enderic)',
    'crystal_cluster': 'кристалічні скупчення на стінах печер',
    'inside_soulstone': 'всередині кластерів Каменю душ (Soulstone)',
    'structure': 'у структурі світу',
}

def load_json_bytes(b):
    try:
        return json.loads(b.decode('utf-8-sig'))
    except Exception:
        try:
            return json5.loads(b.decode('utf-8-sig'))
        except Exception:
            return None

def neoforge_jar():
    appdata = os.environ.get('APPDATA', '')
    mmc = jload(os.path.join(os.path.dirname(MC), 'mmc-pack.json'), {}) or {}
    ver = next((c.get('version') for c in mmc.get('components', []) if c.get('uid') == 'net.neoforged'), None)
    if not ver:
        return None
    cands = [
        os.environ.get('ATM11_NEOFORGE_JAR'),
        os.path.join(appdata, 'PrismLauncher', 'libraries', 'net', 'neoforged', 'neoforge', ver, f'neoforge-{ver}-universal.jar') if appdata else None,
        os.path.join(os.path.expanduser('~'), 'mnt', ver, f'neoforge-{ver}-universal.jar'),
    ]
    return next((p for p in cands if p and os.path.isfile(p)), None)

def norm_id(s, default_ns='minecraft'):
    s = str(s or '').strip()
    if not s: return ''
    if s.startswith('#'):
        inner = s[1:]
        return '#' + (inner if ':' in inner else f'{default_ns}:{inner}')
    return s if ':' in s else f'{default_ns}:{s}'

def eval_conditions(conds, installed_mods):
    """Оцінює масив neoforge:conditions. Повертає (ok: bool, reason: str)."""
    if not conds:
        return True, ''
    for c in conds:
        if not isinstance(c, dict):
            continue
        t = norm_id(c.get('type', ''))
        if t in ('neoforge:never', 'neoforge:false', 'forge:false'):
            return False, 'neoforge:never'
        if t in ('neoforge:true', 'forge:true'):
            continue
        if t in ('neoforge:mod_loaded', 'forge:mod_loaded'):
            mid = c.get('modid') or c.get('mod_id') or ''
            if mid and mid not in installed_mods:
                return False, f'мод {mid} не встановлено'
        elif t in ('neoforge:not', 'forge:not'):
            sub = c.get('value')
            ok, _ = eval_conditions([sub] if isinstance(sub, dict) else [], installed_mods)
            if ok:
                return False, f'умова not({sub})'
        elif t in ('neoforge:and', 'forge:and'):
            ok, why = eval_conditions(c.get('values') or [], installed_mods)
            if not ok:
                return False, why
        elif t in ('neoforge:or', 'forge:or'):
            vals = c.get('values') or []
            if vals and not any(eval_conditions([v], installed_mods)[0] for v in vals):
                return False, 'жодна з умов or не виконалася'
    return True, ''

def load_mod_configs():
    """Читає TOML-конфіги модів, на які посилаються кастомні biome_modifier (geore, mysticalagriculture, mysticalagradditions, ae2)."""
    out = {}
    cfg_dir = os.path.join(MC, 'config')
    for fn in ('geore-common.toml', 'mysticalagriculture-common.toml', 'mysticalagradditions-common.toml', 'ae2-common.toml'):
        p = os.path.join(cfg_dir, fn)
        if os.path.isfile(p):
            try:
                out[fn] = tomli.loads(open(p, encoding='utf-8-sig', errors='replace').read())
            except Exception:
                pass
    return out

def geore_config_enabled(cfgs, key_name):
    """Універсальний пошук булевого прапорця GeOre у [General] і [ModdedGeneration] config/geore-common.toml."""
    g = cfgs.get('geore-common.toml') or {}
    norm = re.sub(r'[^a-z0-9]', '', str(key_name or '').lower())
    # special mapping inside GeOre: quartz_nether -> generateQuartzInNetherGeore, ancient_debris -> generateBuddingAncientDebris
    cands = {f'generate{norm}geore', f'generate{norm}', f'generatebudding{norm}'}
    if norm == 'quartznether':
        cands.add('generatequartzinnethergeore')
    for sec_name in ('General', 'ModdedGeneration'):
        sec = g.get(sec_name) or {}
        for k, v in sec.items():
            kl = re.sub(r'[^a-z0-9]', '', k.lower())
            if kl in cands:
                return bool(v), f'config/geore-common.toml#{sec_name}.{k}={str(v).lower()}'
    return True, 'config/geore-common.toml'

def geore_spawn_rate(cfgs, ore_key):
    g = cfgs.get('geore-common.toml') or {}
    rates = ((g.get('Balancing') or {}).get('GeOreSpawnRate')) or {}
    val = rates.get(ore_key)
    try:
        return float(val) if val is not None else 1.0
    except Exception:
        return 1.0

def ma_config_enabled(cfgs, bm_type):
    """Перевіряє [World] у mysticalagriculture-common.toml / mysticalagradditions-common.toml за назвою biome_modifier."""
    ns, name = (bm_type.split(':', 1) + [''])[:2]
    fn = f'{ns}-common.toml'
    d = (cfgs.get(fn) or {}).get('World') or {}
    norm = re.sub(r'[^a-z0-9]', '', name.lower())
    for k, v in d.items():
        kl = re.sub(r'[^a-z0-9]', '', k.lower())
        if kl == f'generate{norm}':
            return bool(v), f'config/{fn}#World.{k}={str(v).lower()}'
    return True, f'config/{fn}'

def block_uk_label(b, names_items):
    b = norm_id(b)
    if b in HOST_LABELS:
        return HOST_LABELS[b]
    nv = names_items.get(b)
    if isinstance(nv, list) and nv and nv[0]:
        return nv[0].lower()
    return b.split(':')[-1].replace('_', ' ')

def host_name_from_target(target, names_items, block_tags=None):
    """Повертає (host_key, host_label_uk) для target-предиката Minecraft worldgen."""
    if not isinstance(target, dict):
        return None, None
    pt = norm_id(target.get('predicate_type') or target.get('type') or '')
    if pt == 'minecraft:tag_match':
        tag = '#' + norm_id(target.get('tag', '')).lstrip('#')
        if tag in HOST_LABELS:
            return tag, HOST_LABELS[tag]
        # Універсально розгортаємо тег у реальні блоки через tags_index.json
        tblocks = [norm_id(x) for x in ((block_tags or {}).get(tag[1:]) or [])]
        if tblocks:
            labels = list(dict.fromkeys(block_uk_label(x, names_items) for x in tblocks[:4]))
            if len(tblocks) > 4:
                labels.append(f'тощо ({len(tblocks)})')
            return tag, ' / '.join(labels)
        # Fallback: якщо тег має форму ns:<rock>_ore_replaceables → шукаємо ns:<rock> у names.json
        ns, tpath = tag[1:].split(':', 1)
        m_rep = re.match(r'^(.+?)_ore_replaceables$', tpath)
        if m_rep:
            cand = f'{ns}:{m_rep.group(1)}'
            if cand in HOST_LABELS or cand in names_items:
                return tag, block_uk_label(cand, names_items)
        leaf = tpath.replace('_ore_replaceables', '').replace('_', ' ')
        return tag, leaf
    if pt in ('minecraft:block_match', 'minecraft:blockstate_match', 'minecraft:random_block_match'):
        b = target.get('block') or (target.get('block_state') or {}).get('Name') or ''
        b = norm_id(b)
        return b, block_uk_label(b, names_items)
    if pt == 'minecraft:matching_blocks':
        bl = target.get('blocks')
        bl = [bl] if isinstance(bl, str) else list(bl or [])
        labels = []
        keys = []
        for x in bl:
            nx = norm_id(x)
            if nx.endswith('_ore') or 'ore' in nx: continue
            keys.append(nx)
            labels.append(block_uk_label(nx, names_items))
        if labels:
            return ','.join(keys), ' / '.join(dict.fromkeys(labels))
    return None, None

def resolve_anchor(anc, dim_min, dim_top):
    if isinstance(anc, (int, float)):
        return int(anc)
    if not isinstance(anc, dict):
        return None
    if 'absolute' in anc:
        return int(anc['absolute'])
    if 'above_bottom' in anc:
        return dim_min + int(anc['above_bottom'])
    if 'below_top' in anc:
        return dim_top - int(anc['below_top'])
    return None

def parse_int_provider(val):
    """Розбирає IntProvider (число або uniform/weighted_list/clamped) у просте число або діапазон 'a–b'."""
    if isinstance(val, (int, float)):
        return int(val)
    if not isinstance(val, dict):
        return None
    t = norm_id(val.get('type', ''))
    if t == 'minecraft:constant':
        return val.get('value')
    if t in ('minecraft:uniform', 'minecraft:biased_to_bottom', 'minecraft:clamped_normal'):
        lo = val.get('min_inclusive')
        hi = val.get('max_inclusive')
        if lo is not None and hi is not None:
            return int(lo) if lo == hi else f'{int(lo)}–{int(hi)}'
    if t == 'minecraft:weighted_list':
        ds = [parse_int_provider(x.get('data')) for x in val.get('distribution') or [] if isinstance(x, dict)]
        nums = [x for x in ds if isinstance(x, int)]
        if nums:
            return nums[0] if min(nums) == max(nums) else f'{min(nums)}–{max(nums)}'
    if 'value' in val:
        return parse_int_provider(val['value'])
    return None

def parse_placement(placement_list, dim_bounds, cfgs):
    """Розбирає список placement-модифікаторів для заданого виміру (min_y, top_y, logical_max_y)."""
    dim_min, dim_top, dim_log_max = dim_bounds
    info = {
        'y_min': None, 'y_max': None, 'dist': None, 'y_peak': None,
        'count': None, 'rarity': None, 'special': [], 'notes': [],
    }
    for p in placement_list or []:
        if not isinstance(p, dict): continue
        pt = norm_id(p.get('type', ''))
        if pt == 'minecraft:count':
            info['count'] = parse_int_provider(p.get('count'))
        elif pt == 'minecraft:count_extra':
            c = p.get('count')
            info['count'] = c
        elif pt == 'minecraft:rarity_filter':
            ch = p.get('chance')
            if isinstance(ch, (int, float)) and ch > 0:
                info['rarity'] = int(ch)
        elif pt == 'geore:configurable_rarity_filter':
            base_ch = p.get('base_chance')
            ore_k = p.get('ore')
            rate = geore_spawn_rate(cfgs, ore_k)
            if isinstance(base_ch, (int, float)) and base_ch > 0 and rate > 0:
                eff = max(1, round(base_ch / rate))
                info['rarity'] = eff
        elif pt == 'minecraft:height_range':
            h = p.get('height') or {}
            if isinstance(h, dict) and ('absolute' in h or 'above_bottom' in h or 'below_top' in h):
                v = resolve_anchor(h, dim_min, dim_top)
                info['y_min'] = info['y_max'] = v
                info['dist'] = 'constant'
                continue
            ht = norm_id(h.get('type', ''))
            if ht == 'minecraft:constant':
                v = resolve_anchor(h.get('value'), dim_min, dim_top)
                info['y_min'] = info['y_max'] = v
                info['dist'] = 'constant'
            elif ht in ('minecraft:uniform', 'minecraft:trapezoid', 'minecraft:biased_to_bottom', 'minecraft:very_biased_to_bottom'):
                lo = resolve_anchor(h.get('min_inclusive'), dim_min, dim_top)
                hi = resolve_anchor(h.get('max_inclusive'), dim_min, dim_top)
                if lo is not None and hi is not None:
                    if lo > hi: lo, hi = hi, lo
                    c_lo = max(lo, dim_min)
                    c_hi = min(hi, dim_log_max)
                    info['y_min'], info['y_max'] = c_lo, c_hi
                    info['dist'] = ht.split(':', 1)[1]
                    if ht == 'minecraft:trapezoid':
                        plateau = int(h.get('plateau') or 0)
                        mid = (lo + hi) / 2.0
                        if plateau > 0:
                            p1 = max(c_lo, min(c_hi, round(mid - plateau / 2.0)))
                            p2 = max(c_lo, min(c_hi, round(mid + plateau / 2.0)))
                            info['y_peak'] = p1 if p1 == p2 else [p1, p2]
                        else:
                            info['y_peak'] = max(c_lo, min(c_hi, round(mid)))
                    elif ht in ('minecraft:biased_to_bottom', 'minecraft:very_biased_to_bottom'):
                        info['y_peak'] = c_lo
            elif ht == 'minecraft:weighted_list':
                los, his = [], []
                for e in h.get('distribution') or []:
                    d = e.get('data') if isinstance(e, dict) else None
                    if isinstance(d, dict):
                        sub = parse_placement([{'type': 'minecraft:height_range', 'height': d}], dim_bounds, cfgs)
                        if sub['y_min'] is not None: los.append(sub['y_min'])
                        if sub['y_max'] is not None: his.append(sub['y_max'])
                if los and his:
                    info['y_min'], info['y_max'] = min(los), max(his)
                    info['dist'] = 'weighted'
        elif pt == 'minecraft:heightmap':
            hm = str(p.get('heightmap') or '')
            if info['dist'] is None:
                if 'OCEAN_FLOOR' in hm:
                    info['dist'] = 'ocean_floor'
                else:
                    info['dist'] = 'surface'
                    if 'surface' not in info['special']:
                        info['special'].append('surface')
        elif pt == 'minecraft:environment_scan':
            d_dir = str(p.get('direction_of_search') or '').lower()
            allowed = p.get('allowed_search_condition') or {}
            blks = str(allowed.get('blocks') or '')
            if 'air' in blks:
                tag = 'cave_exposed_up' if d_dir == 'up' else ('cave_exposed_down' if d_dir == 'down' else 'cave_exposed')
                if tag not in info['special']:
                    info['special'].append(tag)
        elif pt == 'minecraft:block_predicate_filter':
            pred = p.get('predicate') or {}
            if norm_id(pred.get('type', '')) == 'minecraft:matching_fluids':
                fl = str(pred.get('fluids') or '')
                if 'lava' in fl and 'under_lava' not in info['special']:
                    info['special'].append('under_lava')
                elif 'water' in fl and 'under_water' not in info['special']:
                    info['special'].append('under_water')
        elif pt == 'minecraft:surface_relative_threshold_filter':
            mx = p.get('max_inclusive')
            if isinstance(mx, int) and mx < 0:
                info['notes'].append(f'глибше ніж {abs(mx)} бл. під поверхнею')
    return info

def is_ore_block(bid, ore_tag_blocks, ftype, role=''):
    """Універсальний фільтр: чи є блок рудою / мінералом для бази руд (без породи-сміття)."""
    if not bid or ':' not in bid: return False
    if bid in NON_ORE_BLOCKS: return False
    if bid in ore_tag_blocks: return True
    path = bid.split(':', 1)[1]
    if ftype == 'minecraft:geode':
        # для геод беремо лише квітучий / внутрішній мінерал (не кальцит/базальт/повітря)
        if role in ('alternate_inner_layer_provider', 'inner_layer_provider') and not NON_ORE_PATH_RX.search(path):
            return True
        return False
    if ftype in ('oritech:resource_node', 'thaumaturge:crystal_cluster', 'arsmagicalegacy:meteorite', 'forbidden_arcanus:meteorite'):
        if not NON_ORE_PATH_RX.search(path):
            return True
        return False
    if MINERAL_BLOCK_RX.search(path) and not NON_ORE_PATH_RX.search(path):
        return True
    return False

def extract_cf_targets(cf_id, cf_store, pf_store, ore_tag_blocks, names_items, block_tags=None, seen=None):
    """Повертає список записів {block, host_key, host_uk, size, discard_air, kind, special[]} із configured_feature."""
    if seen is None: seen = set()
    if cf_id in seen or cf_id not in cf_store: return []
    seen.add(cf_id)
    src, obj = cf_store[cf_id]
    ftype = norm_id(obj.get('type', ''))
    cfg = obj.get('config') or {}
    out = []

    if ftype in ('minecraft:ore', 'minecraft:scattered_ore', 'aether_ii:corrobonite_ore', 'arsmagicalegacy:sunstone_ore', 'mysticalagriculture:soulstone'):
        size = cfg.get('size')
        disc = float(cfg.get('discard_chance_on_air_exposure') or 0)
        for t in cfg.get('targets') or []:
            b = norm_id((t.get('state') or {}).get('Name', ''))
            if not b: continue
            hk, hu = host_name_from_target(t.get('target'), names_items, block_tags)
            if is_ore_block(b, ore_tag_blocks, ftype):
                out.append({'block': b, 'host_key': hk, 'host_uk': hu, 'size': size, 'discard_air': disc, 'kind': 'ore', 'special': [], 'cf_src': src})
    elif ftype == 'minecraft:replace_single_block':
        for t in cfg.get('targets') or []:
            b = norm_id((t.get('state') or {}).get('Name', ''))
            if not b or not is_ore_block(b, ore_tag_blocks, ftype): continue
            hk, hu = host_name_from_target(t.get('target'), names_items, block_tags)
            out.append({'block': b, 'host_key': hk, 'host_uk': hu, 'size': 1, 'discard_air': 0.0, 'kind': 'ore', 'special': [], 'cf_src': src})
    elif ftype == 'minecraft:geode':
        blocks = cfg.get('blocks') or {}
        # Пріоритет: alternate_inner_layer_provider (квітучий блок, напр. budding_diamond / budding_amethyst)
        cand = []
        for role in ('alternate_inner_layer_provider', 'inner_layer_provider'):
            val = blocks.get(role)
            if isinstance(val, dict):
                st = norm_id((val.get('state') or {}).get('Name', ''))
                if st and is_ore_block(st, ore_tag_blocks, ftype, role):
                    cand.append((st, role))
        # Якщо є budding_*, беремо його як головний блок геоди (інакше inner_layer)
        bud = [x for x in cand if 'budding' in x[0]]
        chosen = bud if bud else cand[:1]
        for b, _ in chosen:
            # Якщо геода ставить звичайний рудний блок з #c:ores (без budding_, напр. смарагдова геода Terralith),
            # приєднуємо її до рудної групи (kind='ore') із позначкою special=['geode']!
            k_eff = 'ore' if ('budding' not in b and b in ore_tag_blocks) else 'geode'
            out.append({'block': b, 'host_key': None, 'host_uk': 'порожнина жеоди', 'size': None, 'discard_air': 0.0, 'kind': k_eff, 'special': ['geode'], 'cf_src': src})
    elif ftype == 'minecraft:disk':
        sp = cfg.get('state_provider') or {}
        b = norm_id((sp.get('state') or (sp.get('fallback') or {}).get('state') or {}).get('Name', ''))
        if b and is_ore_block(b, ore_tag_blocks, ftype):
            hk, hu = host_name_from_target(cfg.get('target'), names_items, block_tags)
            rad = parse_int_provider(cfg.get('radius'))
            out.append({'block': b, 'host_key': hk, 'host_uk': hu, 'size': rad, 'discard_air': 0.0, 'kind': 'ore', 'special': [], 'cf_src': src})
    elif ftype == 'oritech:resource_node':
        nsz = cfg.get('nodeSize')
        for item in cfg.get('nodeOres') or []:
            if not isinstance(item, dict): continue
            b = norm_id(item.get('block', ''))
            if b and is_ore_block(b, ore_tag_blocks, ftype):
                out.append({'block': b, 'host_key': None, 'host_uk': 'поверхня + підземний вузол (глибинсланець)', 'size': nsz, 'discard_air': 0.0, 'kind': 'node', 'special': ['resource_node'], 'cf_src': src})
    elif ftype == 'oritech:uranium_patch':
        b = norm_id(cfg.get('blockId', ''))
        if b and is_ore_block(b, ore_tag_blocks, ftype):
            out.append({'block': b, 'host_key': 'minecraft:deepslate', 'host_uk': 'глибинсланець (печери)', 'size': cfg.get('number'), 'discard_air': 0.0, 'kind': 'ore', 'special': [], 'cf_src': src})
    elif ftype == 'thaumaturge:crystal_cluster':
        for c in cfg.get('crystals') or []:
            if not isinstance(c, dict): continue
            b = norm_id(c.get('block', ''))
            if b and is_ore_block(b, ore_tag_blocks, ftype):
                out.append({'block': b, 'host_key': None, 'host_uk': 'стіни печер', 'size': cfg.get('attempts'), 'discard_air': 0.0, 'kind': 'crystal', 'special': ['crystal_cluster'], 'cf_src': src})
    elif ftype == 'arsmagicalegacy:meteorite':
        b = norm_id((cfg.get('rare_state') or {}).get('Name', ''))
        if b and is_ore_block(b, ore_tag_blocks, ftype):
            out.append({'block': b, 'host_key': None, 'host_uk': 'метеоритний кратер', 'size': cfg.get('width'), 'discard_air': 0.0, 'kind': 'ore', 'special': ['meteorite'], 'cf_src': src})
    elif ftype == 'forbidden_arcanus:meteorite':
        sp = cfg.get('block_state_provider') or {}
        for e in sp.get('entries') or []:
            b = norm_id(((e.get('data') or {}) if isinstance(e, dict) else {}).get('Name', ''))
            if b and is_ore_block(b, ore_tag_blocks, ftype):
                out.append({'block': b, 'host_key': None, 'host_uk': 'метеорит (темнокамінь)', 'size': cfg.get('radius'), 'discard_air': 0.0, 'kind': 'ore', 'special': ['meteorite'], 'cf_src': src})
    elif ftype in ('minecraft:simple_random_selector', 'minecraft:random_selector', 'minecraft:random_boolean_selector', 'lithostitched:weighted_selector', 'lithostitched:placed'):
        sub_pfs = []
        if 'feature' in cfg: sub_pfs.append(cfg['feature'])
        if 'default' in cfg: sub_pfs.append(cfg['default'])
        if 'feature_true' in cfg: sub_pfs.append(cfg['feature_true'])
        if 'feature_false' in cfg: sub_pfs.append(cfg['feature_false'])
        for arr_k in ('features',):
            for x in cfg.get(arr_k) or []:
                sub_pfs.append(x.get('feature') if isinstance(x, dict) and 'feature' in x else x)
        for spf in sub_pfs:
            if isinstance(spf, str):
                rid = norm_id(spf)
                if rid in pf_store:
                    fref = pf_store[rid][1].get('feature')
                    if isinstance(fref, str):
                        out.extend(extract_cf_targets(norm_id(fref), cf_store, pf_store, ore_tag_blocks, names_items, block_tags, seen))
                elif rid in cf_store:
                    out.extend(extract_cf_targets(rid, cf_store, pf_store, ore_tag_blocks, names_items, block_tags, seen))
            elif isinstance(spf, dict):
                # inline placed_feature or configured_feature
                inner = spf.get('feature') if 'placement' in spf else spf
                if isinstance(inner, dict) and 'type' in inner:
                    tmp_id = f'_inline:{cf_id}:{len(seen)}'
                    cf_store[tmp_id] = (src, inner)
                    out.extend(extract_cf_targets(tmp_id, cf_store, pf_store, ore_tag_blocks, names_items, block_tags, seen))
                    del cf_store[tmp_id]
                elif isinstance(inner, str):
                    out.extend(extract_cf_targets(norm_id(inner), cf_store, pf_store, ore_tag_blocks, names_items, block_tags, seen))
    elif ftype == 'minecraft:block_pile':
        sp = cfg.get('state_provider') or {}
        b = norm_id((sp.get('state') or {}).get('Name', ''))
        if b and is_ore_block(b, ore_tag_blocks, ftype):
            out.append({'block': b, 'host_key': None, 'host_uk': 'поверхнева купа', 'size': None, 'discard_air': 0.0, 'kind': 'ore', 'special': ['surface'], 'cf_src': src})
    return out

def flat_layer_bounds(dim_obj, dim_min):
    """Повертає {block_id: (y_min, y_max)} для плоского виміру (minecraft:flat, напр. allthemodium:mining)."""
    gen = dim_obj.get('generator') or {}
    if norm_id(gen.get('type', '')) != 'minecraft:flat':
        return None
    layers = (gen.get('settings') or {}).get('layers') or []
    y = dim_min
    out = {}
    ordered = []
    for lay in layers:
        b = norm_id(lay.get('block', ''))
        h = int(lay.get('height') or 0)
        if h <= 0: continue
        lo, hi = y, y + h - 1
        ordered.append({'block': b, 'y_min': lo, 'y_max': hi})
        if b in out:
            out[b] = (min(out[b][0], lo), max(out[b][1], hi))
        else:
            out[b] = (lo, hi)
        y += h
    return out, ordered

def intersect_flat_layer(y_min, y_max, host_key, layer_map, block_tags):
    """Перетинає [y_min, y_max] з реальною висотою шару блока-носія у плоскому вимірі."""
    if not layer_map or y_min is None or y_max is None or not host_key:
        return y_min, y_max, False
    # які блоки входять у host_key
    blocks = set()
    for part in str(host_key).split(','):
        part = part.strip()
        if part.startswith('#'):
            blocks |= set(block_tags.get(part[1:], []))
        else:
            blocks.add(part)
    hits = [layer_map[b] for b in blocks if b in layer_map]
    if not hits:
        return None, None, True   # носія взагалі немає в цьому плоскому вимірі!
    l_min = min(a for a, _ in hits)
    l_max = max(b for _, b in hits)
    lo = max(y_min, l_min)
    hi = min(y_max, l_max)
    if lo > hi:
        return None, None, True
    return lo, hi, (lo != y_min or hi != y_max)

def material_key(bid, block_to_ore_tag, kind):
    """Універсальний ключ групування для руд одного мода й матеріалу (камінь + глибинсланець + незерак + ендерняк разом)."""
    ns, p = bid.split(':', 1)
    if kind == 'geode':
        base = re.sub(r'^(budding_|small_|medium_|large_)', '', p)
        base = re.sub(r'_(cluster|bud|block)$', '', base)
        return f'{ns}:geode_{base}', base
    if kind == 'node':
        base = re.sub(r'^(resource_node_)|(_resource_node)$', '', p)
        return f'{ns}:node_{base}', base
    if kind == 'crystal':
        return f'{ns}:{p}', p
    # Якщо блок має тег c:ores/<mat>
    ot = block_to_ore_tag.get(bid)
    if ot and ot.startswith('c:ores/'):
        mat = re.sub(r'_(regular|poor|dense|natural)$', '', ot.split('/', 1)[1])
        return f'{ns}:{mat}', mat
    # Інакше чистимо стандартні префікси порід-носіїв (включно з _natural перед _ore)
    base = re.sub(r'^(deepslate_|nether_|end_|other_|moon_|moon_stone_|depthrock_|shiverstone_|holystone_|undershale_|overworld_|raw_)', '', p)
    base = re.sub(r'_(natural|poor|dense|regular)$', '', base)
    base = re.sub(r'(_deepslate|_nether|_end|_overworld|_ore|_stone_ore|_ore_stone|_ore_deepslate)$', '', base)
    base = re.sub(r'^ore_', '', base)
    return f'{ns}:{base or p}', (base or p)

def clean_ore_title(blocks, names_items, mat, kind):
    """Обирає найкращу українську назву для групи руд із names.json (без префікса «Глибосланцева» і не маскований *_natural)."""
    def rank_block(b):
        p = b.split(':', 1)[1]
        if kind == 'geode' and 'budding' in p: return (0, len(p), b)
        if p.endswith('_natural'): return (4, len(p), b)
        if not re.search(r'(deepslate|nether|end_|other_|poor|dense)', p): return (1, len(p), b)
        if 'deepslate' in p: return (2, len(p), b)
        return (3, len(p), b)
    ordered = sorted(blocks, key=rank_block)
    for b in ordered:
        nv = names_items.get(b)
        if isinstance(nv, list) and nv and nv[0]:
            uk = nv[0]
            en = nv[1] if len(nv) > 1 and nv[1] != 'b' else ''
            return uk, en or mat.replace('_', ' ').title()
    return mat.replace('_', ' ').title(), mat.replace('_', ' ').title()

def pretty_source(src_str, mods_name, jar_to_mod=None):
    """Людський підпис джерела для поля src (без сирих шляхів jar)."""
    if not src_str: return ''
    if src_str.startswith('kubejs/dynamic_data/'):
        return 'налаштування збірки ATM11 (KubeJS dynamic_data)'
    if 'mining_dim.js' in src_str:
        return 'скрипт Виміру видобутку ATM11 (KubeJS mining_dim)'
    if 'disable_biome_modifier' in src_str:
        return 'вимикач генерації ATM11 (KubeJS)'
    if src_str.startswith('config/'):
        fn = src_str.split('#', 1)[0].split('/', 1)[1]
        return f'конфіг {fn}'
    if 'minecraft-' in src_str and 'client.jar' in src_str:
        return 'дані генерації Minecraft'
    jar_base = src_str.split('!', 1)[0]
    if jar_to_mod and jar_base in jar_to_mod:
        return f'дані генерації мода {jar_to_mod[jar_base]}'
    # fallback за назвою jar
    m = re.match(r'^([A-Za-z0-9_.-]+?)[-_]\d', jar_base)
    if m:
        k = m.group(1).lower().replace('-', '_')
        for mid, mn in mods_name.items():
            if mid == k or mid.replace('_', '') == k.replace('_', ''):
                return f'дані генерації мода {mn}'
    return f'дані генерації ({jar_base.replace(".jar", "")})'

def main():
    t0 = datetime.datetime.now()
    vanilla = next((p for p in CLIENT_JARS() if os.path.isfile(p)), None)
    nf_jar = neoforge_jar()
    mod_jars = sorted(glob.glob(os.path.join(MODS, '*.jar')))
    if not vanilla:
        print('!! Клієнтський jar Minecraft не знайдено (common.CLIENT_JARS) — без ванільних руд база неповна, файл не записано.')
        return

    tags_idx = jload(os.path.join(RAW, 'tags_index.json'), {}) or {}
    game_items = jload(os.path.join(RAW, 'game_item_names.json'), {}) or {}
    reg_items = set((game_items.get('names') or {}).keys()) | set(game_items.get('no_name') or [])
    names_data = jload(os.path.join(DATA, 'names.json'), {}) or {}
    names_items = names_data.get('items') or {}
    names_dims = names_data.get('dims') or {}
    names_biomes = names_data.get('biomes') or {}
    mods_auto = jload(os.path.join(RAW, 'mods_auto.json'), []) or []
    mods_name = {m['id']: m.get('name', m['id']) for m in mods_auto}
    mods_name['minecraft'] = 'Minecraft'
    jar_to_mod = {os.path.basename(m['jar']): m.get('name', m['id']) for m in mods_auto if m.get('jar')}
    cfgs = load_mod_configs()

    # Збираємо всі теги руд (block + item) і мапу block → c:ores/<mat>
    ore_tag_blocks = set()
    block_to_ore_tag = {}
    for sec in ('block', 'item'):
        for t, vs in (tags_idx.get(sec) or {}).items():
            if t == 'c:ores' or t.startswith('c:ores/') or t.startswith('c:ores_in_ground/') or t.endswith('_ores'):
                ore_tag_blocks.update(vs)
                if t.startswith('c:ores/') and '/' not in t[7:]:
                    for b in vs:
                        block_to_ore_tag.setdefault(b, t)
    block_tags = tags_idx.get('block') or {}
    storage_blocks = set(block_tags.get('c:storage_blocks') or []) | set((tags_idx.get('item') or {}).get('c:storage_blocks') or [])

    installed_mods = {'minecraft', 'neoforge', 'c', 'forge', 'atm', 'kubejs'}
    stores = {k: {} for k in ('bm', 'cf', 'pf', 'biome', 'dim', 'dimtype', 'noise', 'litho', 'struct')}
    prev_bm = {}  # останній не-never biome_modifier перед перезаписом (щоб знати реальні руди для disabled[])
    btags = collections.defaultdict(list)
    override_log = []

    def put(cat, rid, src, obj):
        if rid in stores[cat]:
            override_log.append((cat, rid, stores[cat][rid][0], src))
            if cat == 'bm':
                old_obj = stores[cat][rid][1]
                if old_obj.get('features') or old_obj.get('feature'):
                    prev_bm[rid] = (stores[cat][rid][0], old_obj)
        stores[cat][rid] = (src, obj)

    def scan_zip(z, label, depth=0):
        names = z.namelist()
        if 'META-INF/neoforge.mods.toml' in names:
            try:
                t = tomli.loads(z.read('META-INF/neoforge.mods.toml').decode('utf-8', 'replace'))
                for m in t.get('mods', []):
                    if m.get('modId'): installed_mods.add(m['modId'])
            except Exception:
                pass
        for n in names:
            if depth == 0 and n.startswith('META-INF/jarjar/') and n.endswith('.jar'):
                try:
                    with zipfile.ZipFile(io.BytesIO(z.read(n))) as nz:
                        scan_zip(nz, f'{label}!{os.path.basename(n)}', 1)
                except Exception:
                    pass
                continue
            if not n.endswith('.json') or not n.startswith('data/'): continue
            parts = n.split('/')
            if len(parts) < 4: continue
            ns, rest = parts[1], '/'.join(parts[2:])
            cat = sub = None
            if rest.startswith(('neoforge/biome_modifier/', 'forge/biome_modifier/')):
                cat, sub = 'bm', rest.split('biome_modifier/', 1)[1][:-5]
            elif rest.startswith('lithostitched/worldgen_modifier/'):
                cat, sub = 'litho', rest.split('worldgen_modifier/', 1)[1][:-5]
            elif rest.startswith('worldgen/configured_feature/'):
                cat, sub = 'cf', rest[len('worldgen/configured_feature/'):-5]
            elif rest.startswith('worldgen/placed_feature/'):
                cat, sub = 'pf', rest[len('worldgen/placed_feature/'):-5]
            elif rest.startswith('worldgen/biome/'):
                cat, sub = 'biome', rest[len('worldgen/biome/'):-5]
            elif rest.startswith('tags/worldgen/biome/'):
                obj = load_json_bytes(z.read(n))
                if obj is not None: btags[f'{ns}:{rest[len("tags/worldgen/biome/"): -5]}'].append((label, obj))
                continue
            elif rest.startswith('dimension/'):
                cat, sub = 'dim', rest[len('dimension/'):-5]
            elif rest.startswith('dimension_type/'):
                cat, sub = 'dimtype', rest[len('dimension_type/'):-5]
            elif rest.startswith('worldgen/noise_settings/'):
                cat, sub = 'noise', rest[len('worldgen/noise_settings/'):-5]
            elif rest.startswith('worldgen/structure/'):
                cat, sub = 'struct', rest[len('worldgen/structure/'):-5]
            if cat:
                obj = load_json_bytes(z.read(n))
                if obj is not None: put(cat, f'{ns}:{sub}', label, obj)

    # 1. Vanilla → NeoForge → mod jars
    for p in [vanilla] + ([nf_jar] if nf_jar else []) + mod_jars:
        try:
            with zipfile.ZipFile(p) as z:
                scan_zip(z, os.path.basename(p))
        except Exception:
            pass

    # 2. kubejs/data (якщо є)
    kjs_data = os.path.join(MC, 'kubejs', 'data')
    if os.path.isdir(kjs_data):
        for dp, _, fs in os.walk(kjs_data):
            for f in sorted(fs):
                if not f.endswith('.json'): continue
                fp = os.path.join(dp, f)
                rel = os.path.relpath(fp, kjs_data).replace('\\', '/')
                parts = rel.split('/')
                if len(parts) < 3: continue
                ns, rest = parts[0], '/'.join(parts[1:])
                obj = load_json_bytes(open(fp, 'rb').read())
                if obj is None: continue
                src = f'kubejs/data/{rel}'
                if rest.startswith(('neoforge/biome_modifier/', 'forge/biome_modifier/')):
                    put('bm', f'{ns}:{rest.split("biome_modifier/", 1)[1][:-5]}', src, obj)
                elif rest.startswith('worldgen/configured_feature/'):
                    put('cf', f'{ns}:{rest[len("worldgen/configured_feature/"): -5]}', src, obj)
                elif rest.startswith('worldgen/placed_feature/'):
                    put('pf', f'{ns}:{rest[len("worldgen/placed_feature/"): -5]}', src, obj)
                elif rest.startswith('tags/worldgen/biome/'):
                    btags[f'{ns}:{rest[len("tags/worldgen/biome/"): -5]}'].append((src, obj))

    # 3. kubejs/dynamic_data (за index.json — як read_dynamic_data.js у грі)
    dd_dir = os.path.join(MC, 'kubejs', 'dynamic_data')
    dd_idx_p = os.path.join(dd_dir, 'index.json')
    if os.path.isfile(dd_idx_p):
        dd_entries = json5.loads(open(dd_idx_p, encoding='utf-8-sig').read()).get('index', [])
        for entry in dd_entries:
            ns = entry.split('/')[0]
            if ns != 'atm' and ns not in installed_mods: continue
            fp = os.path.join(dd_dir, entry)
            if not os.path.isfile(fp): continue
            obj = load_json_bytes(open(fp, 'rb').read())
            if obj is None: continue
            rest = entry[len(ns) + 1:]
            src = f'kubejs/dynamic_data/{entry}'
            if rest.startswith(('neoforge/biome_modifier/', 'forge/biome_modifier/')):
                put('bm', f'{ns}:{rest.split("biome_modifier/", 1)[1][:-5]}', src, obj)
            elif rest.startswith('worldgen/configured_feature/'):
                put('cf', f'{ns}:{rest[len("worldgen/configured_feature/"): -5]}', src, obj)
            elif rest.startswith('worldgen/placed_feature/'):
                put('pf', f'{ns}:{rest[len("worldgen/placed_feature/"): -5]}', src, obj)
            elif rest.startswith('tags/worldgen/biome/'):
                btags[f'{ns}:{rest[len("tags/worldgen/biome/"): -5]}'].append((src, obj))

    # 4. ServerEvents.generateData з raw/kubejs_index.json (mining_dim.js, disable_biome_modifier.js тощо)
    kjs_idx = jload(os.path.join(RAW, 'kubejs_index.json'), {}) or {}
    kjs_wg_applied = 0
    for rec in kjs_idx.get('data') or []:
        rid_full = str(rec.get('id') or '')
        obj = rec.get('json')
        if not rid_full or not isinstance(obj, dict) or ':' not in rid_full: continue
        ns, rest = rid_full.split(':', 1)
        if rest.endswith('.json'): rest = rest[:-5]
        src = f'kubejs/{rec.get("at") or "server_scripts"}'
        if rest.startswith(('neoforge/biome_modifier/', 'forge/biome_modifier/')):
            put('bm', f'{ns}:{rest.split("biome_modifier/", 1)[1]}', src, obj)
            kjs_wg_applied += 1
        elif rest.startswith('worldgen/configured_feature/'):
            put('cf', f'{ns}:{rest[len("worldgen/configured_feature/"):]}', src, obj)
            kjs_wg_applied += 1
        elif rest.startswith('worldgen/placed_feature/'):
            put('pf', f'{ns}:{rest[len("worldgen/placed_feature/"):]}', src, obj)
            kjs_wg_applied += 1
        elif rest.startswith('tags/worldgen/biome/'):
            btags[f'{ns}:{rest[len("tags/worldgen/biome/"):]}'].append((src, obj))
            kjs_wg_applied += 1

    # Fallback: disable_biome_modifier_ids.json, якщо kubejs_index.json відсутній
    dis_p = os.path.join(MC, 'kubejs', 'server_scripts', 'tweaks', 'disable_biome_modifier_ids.json')
    if not kjs_wg_applied and os.path.isfile(dis_p):
        for did in (jload(dis_p, {}) or {}).get('ids', []):
            m = re.match(r'^([^:]+):(?:neoforge|forge)/biome_modifier/(.+)$', did)
            if m:
                put('bm', f'{m.group(1)}:{m.group(2)}', 'kubejs/server_scripts/tweaks/disable_biome_modifier.js', {'neoforge:conditions': [{'type': 'neoforge:never'}]})

    # Розв'язання тегів біомів
    btag_cache = {}
    def resolve_btag(tid, seen=None):
        tid = norm_id(tid).lstrip('#')
        if tid in btag_cache: return btag_cache[tid]
        if seen is None: seen = set()
        if tid in seen: return set()
        seen.add(tid)
        res = set()
        for _, obj in btags.get(tid, []):
            if obj.get('replace'): res.clear()
            for v in obj.get('values') or []:
                s = v if isinstance(v, str) else (v.get('id') if isinstance(v, dict) else '')
                if not s: continue
                if s.startswith('#'):
                    res |= resolve_btag(s[1:], seen)
                else:
                    res.add(norm_id(s))
        btag_cache[tid] = res
        return res

    all_biomes = set(stores['biome'].keys())
    for t in list(btags.keys()):
        all_biomes |= resolve_btag(t)

    def resolve_biome_spec(spec):
        """Універсальний розбір NeoForge HolderSet<Biome> (рядок, #тег, масив, neoforge:and/or/not/any)."""
        if spec is None:
            return set()
        if isinstance(spec, str):
            s = spec.strip()
            if s.startswith('#'):
                return set(resolve_btag(s[1:]))
            return {norm_id(s)}
        if isinstance(spec, list):
            res = set()
            for x in spec: res |= resolve_biome_spec(x)
            return res
        if isinstance(spec, dict):
            t = norm_id(spec.get('type', ''))
            if t in ('neoforge:any', 'forge:any'):
                return set(all_biomes)
            if t in ('neoforge:or', 'forge:or'):
                res = set()
                for v in spec.get('values') or []: res |= resolve_biome_spec(v)
                return res
            if t in ('neoforge:and', 'forge:and'):
                vals = spec.get('values') or []
                if not vals: return set()
                res = resolve_biome_spec(vals[0])
                for v in vals[1:]: res &= resolve_biome_spec(v)
                return res
            if t in ('neoforge:not', 'forge:not'):
                return set(all_biomes) - resolve_biome_spec(spec.get('value'))
        return set()

    # Виміри: біоми, межі висот (min_y, top_y, logical_max_y), плоскі шари
    dim_biomes = {}
    dim_bounds = {}
    dim_flat_layers = {}
    mining_layers_meta = []

    def dt_bounds(dt_ref):
        dto = stores['dimtype'][dt_ref][1] if (isinstance(dt_ref, str) and dt_ref in stores['dimtype']) else (dt_ref if isinstance(dt_ref, dict) else {})
        mn = int(dto.get('min_y', -64))
        ht = int(dto.get('height', 384))
        lht = int(dto.get('logical_height', ht))
        return (mn, mn + ht - 1, mn + min(ht, lht) - 1)

    for did, (src, obj) in sorted(stores['dim'].items()):
        bnds = dt_bounds(obj.get('type'))
        dim_bounds[did] = bnds
        gen = obj.get('generator') or {}
        if norm_id(gen.get('type', '')) == 'minecraft:flat':
            b = (gen.get('settings') or {}).get('biome')
            dim_biomes[did] = {norm_id(b)} if b else set()
            fl = flat_layer_bounds(obj, bnds[0])
            if fl:
                dim_flat_layers[did] = fl[0]
                if did == 'allthemodium:mining':
                    mining_layers_meta = fl[1]
        else:
            bs = gen.get('biome_source') or {}
            bst = norm_id(bs.get('type', ''))
            if bst == 'minecraft:fixed':
                b = bs.get('biome')
                dim_biomes[did] = {norm_id(b)} if b else set()
            elif bst == 'minecraft:multi_noise':
                if 'biomes' in bs:
                    dim_biomes[did] = {norm_id(e['biome']) for e in bs['biomes'] if isinstance(e, dict) and e.get('biome')}
                elif norm_id(bs.get('preset', '')) == 'minecraft:overworld':
                    dim_biomes[did] = resolve_btag('minecraft:is_overworld') | resolve_btag('c:is_overworld')
            else:
                dim_biomes[did] = set()

    dim_biomes['minecraft:overworld'] = dim_biomes.get('minecraft:overworld', set()) | resolve_btag('minecraft:is_overworld') | resolve_btag('c:is_overworld')
    dim_bounds.setdefault('minecraft:overworld', dt_bounds('minecraft:overworld'))
    dim_biomes['minecraft:the_nether'] = resolve_btag('minecraft:is_nether') | resolve_btag('c:is_nether')
    dim_bounds['minecraft:the_nether'] = dt_bounds('minecraft:the_nether')
    dim_biomes['minecraft:the_end'] = dim_biomes.get('minecraft:the_end', set()) | resolve_btag('minecraft:is_end') | resolve_btag('c:is_end')
    dim_bounds.setdefault('minecraft:the_end', dt_bounds('minecraft:the_end'))

    # Породи кожного noise-виміру з worldgen/noise_settings/*.json (щоб відсіювати чужі targets у мульти-вимірних руд)
    def collect_json_block_names(node, acc):
        if isinstance(node, dict):
            nm = node.get('Name')
            if isinstance(nm, str) and ':' in nm:
                acc.add(norm_id(nm))
            for v in node.values():
                collect_json_block_names(v, acc)
        elif isinstance(node, list):
            for v in node:
                collect_json_block_names(v, acc)

    dim_noise_ref = {
        'minecraft:overworld': 'minecraft:overworld',
        'minecraft:the_nether': 'minecraft:nether',
        'minecraft:the_end': 'minecraft:end',
    }
    for did, (_, obj) in stores['dim'].items():
        gen = obj.get('generator') or {}
        if norm_id(gen.get('type', '')) == 'minecraft:noise' and gen.get('settings'):
            dim_noise_ref[did] = norm_id(gen['settings']) if isinstance(gen['settings'], str) else gen['settings']

    dim_default_block = {}
    dim_raw_blocks = {}
    for did, nref in dim_noise_ref.items():
        nobj = stores['noise'][nref][1] if (isinstance(nref, str) and nref in stores['noise']) else (nref if isinstance(nref, dict) else None)
        if not nobj: continue
        db = norm_id((nobj.get('default_block') or {}).get('Name', ''))
        if db and db != 'minecraft:air':
            dim_default_block[did] = db
        acc = set()
        collect_json_block_names(nobj, acc)
        if db: acc.add(db)
        dim_raw_blocks[did] = acc

    all_dim_defaults = set(dim_default_block.values())
    dim_exclusive_stones = all_dim_defaults | {'minecraft:deepslate', 'stellaris:moon_deepslate'}
    dim_allowed_blocks = {}
    for did, rblks in dim_raw_blocks.items():
        own = dim_default_block.get(did)
        allowed = (rblks - (all_dim_defaults - ({own} if own else set())))
        if own: allowed.add(own)
        dim_allowed_blocks[did] = allowed

    def host_for_dim(host_key, default_uk, did):
        """Повертає (allowed: bool, effective_host_uk: str) для target у noise-вимірі."""
        if not host_key or did not in dim_allowed_blocks:
            return True, default_uk
        hblocks = set()
        for part in str(host_key).split(','):
            part = part.strip()
            if not part: continue
            if part.startswith('#'):
                hblocks |= {norm_id(x) for x in (block_tags.get(part[1:]) or [])}
            else:
                hblocks.add(norm_id(part))
        if not hblocks:
            return True, default_uk
        matched = hblocks & dim_allowed_blocks[did]
        if matched:
            # Якщо це тег (напр. #minecraft:deepslate_ore_replaceables з blackstone), але у вимірі (Незер/Енд)
            # є лише чорнокамінь без глибинсланцю — підписуємо реальну породу виміру, а не "глибинсланець"!
            if str(host_key).startswith('#') and len(matched) < len(hblocks):
                own_core = {'minecraft:stone', 'minecraft:deepslate', 'minecraft:netherrack', 'minecraft:end_stone', 'allthemodium:ancient_stone'}
                # Якщо основної породи з тегу немає в matched, показуємо реальні matched-блоки українською
                if (hblocks & own_core) and not (matched & own_core):
                    eff = ' / '.join(dict.fromkeys(block_uk_label(x, names_items) for x in sorted(matched)[:3]))
                    return True, eff
            return True, default_uk
        # Якщо хоч один блок у host_key — чужа основна/глибинна порода (відсутня в цьому вимірі), target сюди не підходить
        if hblocks & dim_exclusive_stones:
            return False, default_uk
        return True, default_uk

    # Зворотна мапа biome → основні виміри (без дублювальних клонів пресету Overworld)
    biome_to_dims = collections.defaultdict(set)
    for did, bset in dim_biomes.items():
        if did in OVERWORLD_PRESET_CLONES: continue
        for b in bset:
            biome_to_dims[b].add(did)

    # Збираємо активні прив'язки (placed_feature → {biome → {src, ref, spec}})
    # 1) Вбудовані в worldgen/biome/*.json
    pf_biomes = collections.defaultdict(dict)  # pf_id -> {biome_id: (src, ref)}
    for bid, (src, obj) in sorted(stores['biome'].items()):
        for step_idx, step_list in enumerate(obj.get('features') or []):
            if not isinstance(step_list, list): continue
            for feat in step_list:
                if not isinstance(feat, str): continue
                pf_id = norm_id(feat)
                pf_biomes[pf_id].setdefault(bid, (src, f'biome:{bid}'))

    # 2) Biome modifiers: спершу add, потім remove; вимкнені записуємо у disabled_bms
    disabled_records = []
    removed_pairs = set()  # (pf_id, biome_id)
    bm_spec_hint = {}      # pf_id -> original biome spec string/obj (для красивого підпису)

    for bmid, (src, obj) in sorted(stores['bm'].items()):
        ok, why = eval_conditions(obj.get('neoforge:conditions') or [], installed_mods)
        if not ok:
            # Перевіримо, чи це був вимкнений рудний модифікатор (шукаємо початковий у jar або за назвою)
            disabled_records.append({'id': bmid, 'reason': why, 'src': src, 'type': 'condition'})
            continue
        t = norm_id(obj.get('type', ''))
        if t in ('neoforge:none', 'neoforge:add_spawns', 'neoforge:remove_spawns', 'aquaculture:fish_spawn', 'aquaculture:mob_spawn', 'apotheosis:blacklist', 'iceandfire:siren_spawns', 'balm:balm', 'thaumaturge:dynamic_trees_worldgen', ''):
            continue
        if t == 'neoforge:add_features':
            feats = obj.get('features')
            feats = [feats] if isinstance(feats, str) else list(feats or [])
            bset = resolve_biome_spec(obj.get('biomes'))
            if not bset:
                for f in feats:
                    disabled_records.append({'id': bmid, 'feature': norm_id(f), 'reason': f'порожній тег біомів ({obj.get("biomes")})', 'src': src, 'type': 'empty_biomes'})
                continue
            for f in feats:
                pf_id = norm_id(f)
                bm_spec_hint.setdefault(pf_id, obj.get('biomes'))
                for b in bset:
                    pf_biomes[pf_id][b] = (src, f'bm:{bmid}')
        elif t == 'neoforge:remove_features':
            feats = obj.get('features')
            feats = [feats] if isinstance(feats, str) else list(feats or [])
            bset = resolve_biome_spec(obj.get('biomes'))
            for f in feats:
                pf_id = norm_id(f)
                for b in bset:
                    removed_pairs.add((pf_id, b))
                disabled_records.append({'id': bmid, 'feature': pf_id, 'reason': 'вимкнено (neoforge:remove_features)', 'src': src, 'type': 'removed'})
        elif t == 'geore:add_config_features':
            ek = obj.get('enabledConfig')
            feats = obj.get('features')
            feats = [feats] if isinstance(feats, str) else list(feats or [])
            enabled, cfg_ref = geore_config_enabled(cfgs, ek)
            if not enabled:
                for f in feats:
                    disabled_records.append({'id': bmid, 'feature': norm_id(f), 'reason': f'вимкнено в конфігу ({cfg_ref})', 'src': cfg_ref, 'type': 'config'})
                continue
            bset = resolve_biome_spec(obj.get('biomes'))
            for f in feats:
                pf_id = norm_id(f)
                bm_spec_hint.setdefault(pf_id, obj.get('biomes'))
                for b in bset:
                    pf_biomes[pf_id][b] = (cfg_ref, f'bm:{bmid}')
        elif t.startswith(('mysticalagriculture:', 'mysticalagradditions:')):
            feat = obj.get('feature') or obj.get('features')
            feats = [feat] if isinstance(feat, str) else list(feat or [])
            enabled, cfg_ref = ma_config_enabled(cfgs, t)
            if not enabled:
                for f in feats:
                    disabled_records.append({'id': bmid, 'feature': norm_id(f), 'reason': f'вимкнено в конфігу ({cfg_ref})', 'src': cfg_ref, 'type': 'config'})
                continue
            bset = resolve_biome_spec(obj.get('biomes'))
            for f in feats:
                pf_id = norm_id(f)
                bm_spec_hint.setdefault(pf_id, obj.get('biomes'))
                for b in bset:
                    pf_biomes[pf_id][b] = (cfg_ref, f'bm:{bmid}')

    # 3) Lithostitched add_features / remove_features (на випадок, якщо там є руди)
    for lid, (src, obj) in sorted(stores['litho'].items()):
        t = norm_id(obj.get('type', ''))
        if t == 'lithostitched:add_features':
            feats = obj.get('features')
            feats = [feats] if isinstance(feats, str) else list(feats or [])
            bset = resolve_biome_spec(obj.get('biomes'))
            for f in feats:
                pf_id = norm_id(f)
                for b in bset:
                    pf_biomes[pf_id][b] = (src, f'litho:{lid}')
        elif t == 'lithostitched:remove_features':
            feats = obj.get('features')
            feats = [feats] if isinstance(feats, str) else list(feats or [])
            bset = resolve_biome_spec(obj.get('biomes'))
            for f in feats:
                pf_id = norm_id(f)
                for b in bset:
                    removed_pairs.add((pf_id, b))

    # Застосовуємо remove_features
    for pf_id, b in removed_pairs:
        if pf_id in pf_biomes:
            pf_biomes[pf_id].pop(b, None)

    def dim_uk_name(did):
        nv = names_dims.get(did)
        if isinstance(nv, list) and nv and nv[0]:
            return nv[0]
        return DIM_FALLBACK_UK.get(did, did.split(':', 1)[-1].replace('_', ' ').title())

    def biome_uk_name(bid):
        nv = names_biomes.get(bid)
        if isinstance(nv, list) and nv and nv[0]:
            return nv[0]
        return bid.split(':', 1)[-1].replace('_', ' ').title()

    def describe_biomes(dim_id, bset):
        total = dim_biomes.get(dim_id) or set()
        if not bset:
            return {'scope': 'none', 'label': 'немає біомів', 'count': 0}
        if total and len(bset) >= max(1, int(len(total) * 0.85)):
            return {'scope': 'all', 'label': 'усі біоми виміру', 'count': len(bset)}
        if total and len(bset) >= 12 and len(total - bset) <= 8:
            ex = sorted(total - bset)
            ex_uk = [biome_uk_name(x) for x in ex[:5]]
            return {'scope': 'except', 'label': f'майже всі (крім {", ".join(ex_uk)})', 'count': len(bset)}
        # Короткий список біомів
        sorted_b = sorted(bset)
        names_list = [biome_uk_name(x) for x in sorted_b[:6]]
        lbl = ', '.join(names_list) + (f' та ще {len(sorted_b) - 6}' if len(sorted_b) > 6 else '')
        return {'scope': 'subset', 'label': lbl, 'count': len(sorted_b), 'ids': sorted_b[:12]}

    # 5. Збираємо активні спавни для кожної рудної placed_feature
    groups = {}  # mat_key -> {id, mod, material, kind, blocks: set, spawns: []}
    active_blocks = set()

    def add_spawn_to_group(bid, kind, dim_id, spawn_obj):
        mk, mat = material_key(bid, block_to_ore_tag, kind)
        active_blocks.add(bid)
        if mk not in groups:
            groups[mk] = {
                'id': mk,
                'mod': bid.split(':', 1)[0],
                'material': mat,
                'kind': kind,
                'tag': block_to_ore_tag.get(bid),
                'blocks': set(),
                'spawns': [],
            }
        g = groups[mk]
        g['blocks'].add(bid)
        if not g['tag'] and block_to_ore_tag.get(bid):
            g['tag'] = block_to_ore_tag[bid]
        g['spawns'].append(spawn_obj)

    for pf_id, bmap in sorted(pf_biomes.items()):
        if not bmap or pf_id not in stores['pf']:
            continue
        pf_src, pf_obj = stores['pf'][pf_id]
        cf_ref = pf_obj.get('feature')
        if not isinstance(cf_ref, str): continue
        cf_id = norm_id(cf_ref)
        targets = extract_cf_targets(cf_id, stores['cf'], stores['pf'], ore_tag_blocks, names_items, block_tags)
        # Спеціальна конфіг-механіка Mystical Agriculture: soulstone генерує soulium_ore всередині з шансом souliumOreChance!
        if cf_id == 'mysticalagriculture:soulstone' and cf_id in stores['cf']:
            ma_w = (cfgs.get('mysticalagriculture-common.toml') or {}).get('World') or {}
            ch = float(ma_w.get('souliumOreChance', 0.05) or 0)
            if ch > 0:
                targets.append({
                    'block': 'mysticalagriculture:soulium_ore',
                    'host_key': 'minecraft:netherrack',
                    'host_uk': 'камінь душ (у незераку)',
                    'size': stores['cf'][cf_id][1].get('config', {}).get('size'),
                    'discard_air': 0.0,
                    'kind': 'ore',
                    'special': ['inside_soulstone'],
                    'cf_src': f'config/mysticalagriculture-common.toml#World.souliumOreChance={ch}',
                    'extra_note': f'шанс {round(ch * 100):g}% на кожен блок у кластері Каменю душ (Soulstone)',
                })
        if not targets:
            continue

        # Групуємо біоми цього placed_feature по вимірах
        by_dim = collections.defaultdict(set)
        dim_srcs = collections.defaultdict(set)
        for bid, (bsrc, bref) in bmap.items():
            for did in biome_to_dims.get(bid, ()):
                by_dim[did].add(bid)
                dim_srcs[did].add(bsrc)

        for did, d_biomes in sorted(by_dim.items()):
            bnds = dim_bounds.get(did, (-64, 319, 319))
            pl = parse_placement(pf_obj.get('placement'), bnds, cfgs)
            flat_map = dim_flat_layers.get(did)
            b_desc = describe_biomes(did, d_biomes)

            # Групуємо targets одного placed_feature по (material_key, y_min, y_max) — напр. stone + deepslate зливаються в один запис (або 2, якщо різні шари Mining Dim!)
            bucket = collections.OrderedDict()
            for t in targets:
                b = t['block']
                # Перевірка, що блок існує в реєстрі гри (якщо реєстр є)
                if reg_items and b not in reg_items and not b.endswith('_natural') and not b.endswith('_resource_node'):
                    # перевіримо ще block_tags / names_items
                    if b not in names_items:
                        continue
                mk, _ = material_key(b, block_to_ore_tag, t['kind'])
                ymin, ymax = pl['y_min'], pl['y_max']
                y_peak = pl['y_peak']
                layer_clamped = False
                eff_host_uk = t['host_uk']
                if flat_map:
                    ymin, ymax, layer_clamped = intersect_flat_layer(ymin, ymax, t['host_key'], flat_map, block_tags)
                    if ymin is None:
                        continue  # носія немає в цьому шарі плоского виміру!
                    if isinstance(y_peak, int):
                        y_peak = max(ymin, min(ymax, y_peak))
                    elif isinstance(y_peak, list):
                        y_peak = [max(ymin, min(ymax, y_peak[0])), max(ymin, min(ymax, y_peak[1]))]
                else:
                    ok_h, eff_host_uk = host_for_dim(t['host_key'], t['host_uk'], did)
                    if not ok_h:
                        continue  # чужа основна порода (напр. end_stone / netherrack у Верхньому світі)
                bkey = (mk, t['kind'], ymin, ymax)
                if bkey not in bucket:
                    # джерело: якщо перекрито dynamic_data / mining_dim / config — беремо його першим
                    srcs = [s for s in ([pf_src, t['cf_src']] + sorted(dim_srcs[did])) if s]
                    pri_src = next((s for s in srcs if s.startswith(('kubejs/', 'config/'))), srcs[0] if srcs else '')
                    bucket[bkey] = {
                        'mk': mk, 'kind': t['kind'], 'blocks': [], 'hosts': [],
                        'dim': did, 'dim_uk': dim_uk_name(did),
                        'y_min': ymin, 'y_max': ymax, 'dist': pl['dist'], 'y_peak': y_peak,
                        'size': t['size'], 'count': pl['count'], 'rarity': pl['rarity'],
                        'discard_air': t['discard_air'] if t['discard_air'] > 0 else None,
                        'biomes': b_desc,
                        'special': list(dict.fromkeys(pl['special'] + t['special'])),
                        'notes': list(pl['notes']) + ([t['extra_note']] if t.get('extra_note') else []),
                        'layer_clamped': layer_clamped,
                        'feature': pf_id,
                        'src': pretty_source(pri_src, mods_name, jar_to_mod),
                        'ref': pri_src,
                    }
                rec = bucket[bkey]
                if b not in rec['blocks']: rec['blocks'].append(b)
                if eff_host_uk and eff_host_uk not in rec['hosts']: rec['hosts'].append(eff_host_uk)

            for rec in bucket.values():
                # Очищаємо порожні поля
                sp = {
                    'dim': rec['dim'],
                    'dim_uk': rec['dim_uk'],
                    'y_min': rec['y_min'],
                    'y_max': rec['y_max'],
                    'dist': rec['dist'],
                    'y_peak': rec['y_peak'],
                    'size': rec['size'],
                    'count': rec['count'],
                    'rarity': rec['rarity'],
                    'discard_air': rec['discard_air'],
                    'biomes': rec['biomes']['label'] if rec['biomes']['scope'] == 'all' else rec['biomes'],
                    'hosts': rec['hosts'],
                    'blocks': rec['blocks'],
                    'special': rec['special'] or None,
                    'notes': rec['notes'] or None,
                    'feature': rec['feature'],
                    'src': rec['src'],
                    'ref': rec['ref'],
                }
                sp = {k: v for k, v in sp.items() if v is not None and v != []}
                add_spawn_to_group(rec['blocks'][0], rec['kind'], did, sp)
                for extra_b in rec['blocks'][1:]:
                    groups[rec['mk']]['blocks'].add(extra_b)
                    active_blocks.add(extra_b)

    # Фіналізуємо список активних руд (дедуплікуємо ідентичні спавни й сортуємо виміри)
    DIM_ORDER = {
        'minecraft:overworld': 0, 'allthemodium:mining': 1, 'minecraft:the_nether': 2,
        'minecraft:the_end': 3, 'allthemodium:the_other': 4, 'undergarden:undergarden': 5,
        'aether_ii:aether_holy_isles': 6, 'stellaris:moon': 7,
    }
    ores_list = []
    for mk, g in sorted(groups.items()):
        # Універсальна обробка маскованих руд із суфіксом _natural (напр. occultism:iesnium_ore_natural)
        disguise_notes = {}
        for b in list(g['blocks']):
            if b.endswith('_natural'):
                base_b = b[:-len('_natural')]
                if base_b in reg_items or base_b in names_items:
                    g['blocks'].add(base_b)
                    active_blocks.add(base_b)
                    nat_uk = (names_items.get(b) or [''])[0]
                    base_uk = (names_items.get(base_b) or [''])[0]
                    if nat_uk and base_uk and nat_uk.lower() != base_uk.lower():
                        disguise_notes[b] = f'у світі маскується під «{nat_uk}»'
        if disguise_notes:
            for sp in g['spawns']:
                for b in sp.get('blocks') or []:
                    if b in disguise_notes:
                        nts = sp.setdefault('notes', [])
                        if disguise_notes[b] not in nts:
                            nts.append(disguise_notes[b])
        blocks = sorted(g['blocks'])
        uk, en = clean_ore_title(blocks, names_items, g['material'], g['kind'])
        # Сортуємо спавни за порядком вимірів, потім y_min
        spawns = sorted(g['spawns'], key=lambda s: (DIM_ORDER.get(s['dim'], 50), s['dim'], s.get('y_min') if s.get('y_min') is not None else 9999, s.get('feature', '')))
        entry = {
            'id': g['id'],
            'mod': g['mod'],
            'mod_name': mods_name.get(g['mod'], g['mod']),
            'material': g['material'],
            'kind': g['kind'],
            'name': uk,
            'en': en,
            'tag': g['tag'],
            'blocks': blocks,
            'dims': list(dict.fromkeys(s['dim'] for s in spawns)),
            'spawns': spawns,
        }
        entry = {k: v for k, v in entry.items() if v is not None}
        ores_list.append(entry)

    # 6. Вимкнені руди/жеоди (лише ті, що стосуються руд/геод/мінералів!)
    disabled_grouped = collections.OrderedDict()
    seen_dis = set()
    for d in disabled_records:
        bmid = d['id']
        feat = d.get('feature')
        key = (bmid, feat)
        if key in seen_dis: continue
        seen_dis.add(key)
        ns = bmid.split(':', 1)[0]
        # Пропускаємо моди, яких взагалі немає в збірці (напр. mekanism, modern_industrialization, create)
        if ns != 'atm' and ns not in installed_mods:
            continue
        # Спробуємо визначити реальні блоки зі збереженого pf/cf або з попереднього biome_modifier (prev_bm до перезапису neoforge:never)
        cand_feats = []
        if feat:
            cand_feats.append(feat)
        elif bmid in prev_bm:
            pobj = prev_bm[bmid][1]
            pfs = pobj.get('features') or pobj.get('feature')
            pfs = [pfs] if isinstance(pfs, str) else list(pfs or [])
            cand_feats.extend(norm_id(x) for x in pfs if isinstance(x, str))
        blocks_dis = set()
        for cf_pf in cand_feats:
            if cf_pf in stores['pf']:
                cfr = stores['pf'][cf_pf][1].get('feature')
                if isinstance(cfr, str):
                    for t in extract_cf_targets(norm_id(cfr), stores['cf'], stores['pf'], ore_tag_blocks, names_items, block_tags):
                        blocks_dis.add(t['block'])
        blocks_dis = sorted(blocks_dis)
        # Якщо попередній biome_modifier був і НЕ мав жодного рудного блока — це не руда (напр. моби/квіти/дерева)
        if not blocks_dis:
            if bmid in prev_bm:
                continue
            is_ore_like = any(w in (bmid + ' ' + str(feat or '')).lower() for w in ('ore', 'geode', 'debris', 'dry_ice', 'yellorite', 'silver', 'lead', 'tin', 'nickel', 'zinc', 'sulfur', 'uranium', 'osmium', 'platinum', 'aluminum', 'sapphire', 'ruby', 'peridot', 'fluorite', 'salt', 'cinnabar', 'iridium'))
            if not is_ore_like:
                continue
        leaf = (feat or bmid).split(':', 1)[-1].replace('add_', '').replace('ore_', '').replace('_ore', '').replace('_placed', '')
        kind_dis = 'geode' if ('geode' in bmid or any('budding' in x for x in blocks_dis)) else 'ore'
        if blocks_dis:
            name_uk, name_en = clean_ore_title(blocks_dis, names_items, leaf, kind_dis)
        else:
            name_uk, name_en = leaf.replace('_', ' '), leaf.replace('_', ' ').title()
        # Людська причина вимкнення
        reason_uk = d['reason']
        if reason_uk == 'neoforge:never':
            reason_uk = 'вимкнено збіркою ATM11 (уніфікація руд / AllTheOres)'
        gkey = (ns, name_uk.lower(), reason_uk)
        if gkey not in disabled_grouped:
            disabled_grouped[gkey] = {
                'id': bmid,
                'mod': ns,
                'mod_name': mods_name.get(ns, ns),
                'name': name_uk,
                'en': name_en,
                'blocks': list(blocks_dis),
                'reason': reason_uk,
                'src': pretty_source(d['src'], mods_name, jar_to_mod),
                'ref': d['src'],
            }
        else:
            cur = disabled_grouped[gkey]
            for xb in blocks_dis:
                if xb not in cur['blocks']:
                    cur['blocks'].append(xb)
    disabled_list = [{k: v for k, v in x.items() if v is not None and v != []} for x in disabled_grouped.values()]

    # 7. Звірка проти всіх руд у c:ores, що є в реєстрі гри, але не потрапили в підземну генерацію
    # (автоматично виявляємо руди, які є в структурах чи добуваються конверсією/рецептом)
    struct_blocks = {}  # block_id -> list of structure_id
    missing_c_ores = sorted(b for b in ore_tag_blocks if b in reg_items and b not in active_blocks and b not in storage_blocks)
    disabled_blocks = {b for d in disabled_list for b in (d.get('blocks') or [])}
    dis_mod_tokens = [(d['mod'], re.sub(r'[^a-z0-9]+', '_', d['id'].split(':', 1)[-1].lower())) for d in disabled_list]

    # Перевірка наявності відсутніх руд у структурах .nbt
    missing_set = set(missing_c_ores)
    for p in mod_jars:
        try:
            with zipfile.ZipFile(p) as z:
                ns_cand = {n.split('/')[1] for n in z.namelist() if n.startswith('data/') and n.count('/') >= 2}
                want_here = [b for b in missing_set if b.split(':')[0] in ns_cand]
                if not want_here: continue
                for n in z.namelist():
                    if re.match(r'^data/[^/]+/structures?/.+\.nbt$', n):
                        raw = z.read(n)
                        try:
                            import gzip
                            raw = gzip.decompress(raw)
                        except Exception:
                            pass
                        for b in want_here:
                            if b.encode('utf-8') in raw:
                                struct_blocks.setdefault(b, []).append(n)
        except Exception:
            pass

    # Універсальна перевірка рецептів конверсії для не-підземних руд (напр. Just Dire Things Goo Spread)
    ridx = jload(os.path.join(RAW, 'recipes_index.json'), {}) or {}
    CONV_SKIP_TYPES = {'minecraft:crafting_shaped', 'minecraft:crafting_shapeless', 'minecraft:stonecutting', 'minecraft:smelting', 'minecraft:blasting', 'minecraft:campfire_cooking', 'minecraft:smoking'}
    recipe_by_out = collections.defaultdict(list)
    for rid, r in ridx.items():
        if not isinstance(r, dict) or not r.get('a'): continue
        rt = norm_id(r.get('t') or '')
        if rt in CONV_SKIP_TYPES: continue
        for ob in (r.get('out') or []):
            if ob in missing_set:
                recipe_by_out[ob].append((rid, rt, r.get('in') or []))

    def pretty_ing(ing):
        if ing.startswith('#'):
            tkey = ing[1:]
            titems = (tags_idx.get('item') or {}).get(tkey) or block_tags.get(tkey) or []
            for ti in titems:
                nv = names_items.get(ti)
                if isinstance(nv, list) and nv and nv[0]:
                    return nv[0]
            leaf = ing.split('/')[-1].replace('_', ' ')
            return f'#{tkey} ({leaf})'
        nv = names_items.get(ing)
        if isinstance(nv, list) and nv and nv[0]:
            return nv[0]
        return ing.split(':')[-1].replace('_', ' ')

    special_sources = []
    # Також додамо метеорити AE2 (якщо ae2 встановлено і є structure ae2:meteorite)
    if 'ae2:meteorite' in stores['struct']:
        ae2_wg = (cfgs.get('ae2-common.toml') or {}).get('worldGen') or {}
        flawless_only = bool(ae2_wg.get('spawnFlawlessOnly', False))
        special_sources.append({
            'id': 'ae2:certus_quartz_meteorite',
            'mod': 'ae2',
            'mod_name': mods_name.get('ae2', 'Applied Energistics 2'),
            'name': 'Квітучий сертус-кварц (метеорити AE2)',
            'en': 'Budding Certus Quartz (AE2 Meteorites)',
            'blocks': ['ae2:flawless_budding_quartz'] if flawless_only else ['ae2:flawless_budding_quartz', 'ae2:flawed_budding_quartz', 'ae2:chipped_budding_quartz', 'ae2:damaged_budding_quartz'],
            'dim': 'minecraft:overworld',
            'dim_uk': 'Верхній світ',
            'how': 'Усередині небесних метеоритів AE2 на поверхні Верхнього світу (шукається Метеоритним компасом)' + ('; у ATM11 кожен метеорит гарантовано містить Бездоганний квітучий сертус-кварц (spawnFlawlessOnly = true)' if flawless_only else ''),
            'src': 'дані генерації мода Applied Energistics 2, конфіг ae2-common.toml',
            'ref': 'config/ae2-common.toml#worldGen.spawnFlawlessOnly',
        })

    unaccounted = []
    for b in missing_c_ores:
        ns, path = b.split(':', 1)
        if b in disabled_blocks or any(dm == ns and any(tok in dt for tok in path.split('_') if tok not in ('ore', 'deepslate', 'nether', 'end', 'raw', 'block')) for dm, dt in dis_mod_tokens):
            continue
        uk_n = (names_items.get(b) or [path.replace('_', ' ')])[0]
        en_n = (names_items.get(b) or ['', ''])[1] if len(names_items.get(b) or []) > 1 else ''
        if b in struct_blocks:
            st_paths = sorted(set(struct_blocks[b]))
            special_sources.append({
                'id': b,
                'mod': ns,
                'mod_name': mods_name.get(ns, ns),
                'name': uk_n,
                'en': en_n or path.replace('_', ' ').title(),
                'blocks': [b],
                'how': f'Генерується у структурі світу ({", ".join(os.path.basename(x)[:-4] for x in st_paths[:3])})',
                'src': f'шаблон структури мода {mods_name.get(ns, ns)}',
                'ref': st_paths[0],
            })
        elif b in recipe_by_out:
            recs_b = recipe_by_out[b]
            rid0, rt0, _ = recs_b[0]
            all_ins = list(dict.fromkeys(pretty_ing(x) for _, _, ins in recs_b for x in ins))
            rt_leaf = rt0.split(':', 1)[-1].replace('_', ' ')
            special_sources.append({
                'id': b,
                'mod': ns,
                'mod_name': mods_name.get(ns, ns),
                'name': uk_n,
                'en': en_n or path.replace('_', ' ').title(),
                'blocks': [b],
                'how': f'Не генерується під землею — створюється в світі з: {", ".join(all_ins[:3])} (рецепт {mods_name.get(ns, ns)}: {rt_leaf})',
                'src': f'рецепти мода {mods_name.get(ns, ns)}',
                'ref': f'recipe:{rid0}',
            })
        else:
            unaccounted.append({'id': b, 'mod': ns, 'name': uk_n})

    # Збираємо вихідний JSON
    dims_summary = {}
    for o in ores_list:
        for d in o['dims']:
            dims_summary[d] = dims_summary.get(d, 0) + 1

    out = {
        'generated': t0.strftime('%Y-%m-%d %H:%M'),
        'meta': {
            'ores': len(ores_list),
            'active_blocks': len(active_blocks),
            'spawns': sum(len(o['spawns']) for o in ores_list),
            'disabled': len(disabled_list),
            'special_sources': len(special_sources),
            'dims': {d: {'name': dim_uk_name(d), 'ores': cnt, 'y_min': dim_bounds[d][0], 'y_max': dim_bounds[d][2]} for d, cnt in sorted(dims_summary.items(), key=lambda kv: (DIM_ORDER.get(kv[0], 50), kv[0]))},
            'mining_layers': [{'block': l['block'], 'name': HOST_LABELS.get(l['block'], l['block'].split(':')[-1]), 'y_min': l['y_min'], 'y_max': l['y_max']} for l in mining_layers_meta],
            'overworld_clones_note': 'Виміри Світ снів і Світ кошмарів (Witchery) наслідують біоми й генерацію Верхнього світу.',
            'special_labels': SPECIAL_LABELS,
        },
        'ores': ores_list,
        'disabled': disabled_list,
        'special_sources': special_sources,
    }
    jsave(os.path.join(RAW, 'ores_auto.json'), out, compact=False)

    # Звіт raw/ores_report.md
    rep = [
        f'# Звіт генерації руд ATM11 ({out["generated"]})',
        '',
        f'- Рудних записів (груп): **{len(ores_list)}** (унікальних активних блоків: **{len(active_blocks)}**, точок спавну: **{out["meta"]["spawns"]}**)',
        f'- Вимкнених у ATM11 руд/жеод: **{len(disabled_list)}**',
        f'- Особливих джерел (структури / метеорити): **{len(special_sources)}**',
        f'- KubeJS `ServerEvents.generateData` записів генерації: **{kjs_wg_applied}**',
        f'- Залишок з `#c:ores` поза підземною генерацією і структурами (конверсія блоків, данжі, блоки зберігання): **{len(unaccounted)}**',
        '',
        '## По вимірах',
    ]
    for d, info in out['meta']['dims'].items():
        rep.append(f'- **{info["name"]}** (`{d}`, Y {info["y_min"]}..{info["y_max"]}): {info["ores"]} руд')
    rep += ['', '## Шари Виміру видобутку (`allthemodium:mining`)']
    for l in out['meta']['mining_layers']:
        rep.append(f'- Y **{l["y_min"]}..{l["y_max"]}** — {l["name"]} (`{l["block"]}`)')
    rep += ['', f'## Вимкнені руди й жеоди ({len(disabled_list)})']
    for d in disabled_list:
        rep.append(f'- `{d["id"]}` ({d["mod_name"]}): {d["name"]} — {d["reason"]} [{d["ref"]}]')
    rep += ['', f'## Залишок `#c:ores` без підземних жил ({len(unaccounted)})']
    for u in unaccounted:
        rep.append(f'- `{u["id"]}` ({u["mod"]}): {u["name"]}')
    open(os.path.join(RAW, 'ores_report.md'), 'w', encoding='utf-8').write('\n'.join(rep) + '\n')

    dt = (datetime.datetime.now() - t0).total_seconds()
    print(f'руд {len(ores_list)} (блоків {len(active_blocks)}, спавнів {out["meta"]["spawns"]}) | вимірів {len(dims_summary)} | вимкнено {len(disabled_list)} | спец.джерел {len(special_sources)} | поза жилами {len(unaccounted)} | {dt:.1f} с')

if __name__ == '__main__':
    main()
