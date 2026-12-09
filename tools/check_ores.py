# Автотест бази генерації руд ATM11 (K43): перевіряє властивості на різних рудах, вимірах,
# плоских шарах Виміру видобутку, вимкнених дублікатах і особливих джерелах (за Законом універсальності).
# Запуск з atm11_guide: py -X utf8 -I tools/check_ores.py
import os, sys, re
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import DATA, DOCS, RAW, jload

def run():
    path = os.path.join(DATA, 'ores.json')
    if not os.path.isfile(path):
        path = os.path.join(RAW, 'ores_auto.json')
    d = jload(path, None)
    assert isinstance(d, dict) and d.get('ores'), f'порожня або відсутня база руд: {path}'

    ores = d['ores']
    disabled = d.get('disabled') or []
    special = d.get('special_sources') or []
    meta = d.get('meta') or {}
    by_id = {o['id']: o for o in ores}
    by_block = {b: o for o in ores for b in o.get('blocks', [])}

    # 1. Структурні інваріанти для ВСІХ записів (без винятків)
    assert len(ores) >= 100, f'замало руд: {len(ores)}'
    assert len(meta.get('dims') or {}) >= 7, f'замало вимірів: {list((meta.get("dims") or {}).keys())}'
    assert len(meta.get('mining_layers') or []) >= 5, 'немає шарів Виміру видобутку'

    for o in ores:
        for k in ('id', 'mod', 'mod_name', 'material', 'kind', 'name', 'en', 'blocks', 'dims', 'spawns'):
            assert o.get(k), f'{o.get("id")}: порожнє обов’язкове поле {k}'
        assert len(o['spawns']) > 0, f'{o["id"]}: порожній spawns[]'
        for sp in o['spawns']:
            assert sp.get('dim') and sp.get('dim_uk'), f'{o["id"]}: спавн без dim'
            assert sp.get('src') and '.jar' not in sp['src'] and 'дані генерації (' not in sp['src'], f'{o["id"]}: сирий src={sp.get("src")}'
            if sp.get('y_min') is not None and sp.get('y_max') is not None:
                assert sp['y_min'] <= sp['y_max'], f'{o["id"]}: y_min > y_max ({sp["y_min"]}..{sp["y_max"]})'
            for h in sp.get('hosts') or []:
                assert 'replaceables' not in h and '_' not in h, f'{o["id"]}: сирий host={h}'
            # Перевірка, що у Верхньому світі не пролізли ендерняк / давній камінь / незерак
            if sp['dim'] == 'minecraft:overworld':
                for b in sp.get('blocks') or []:
                    assert not re.search(r'^(alltheores|allthemodium):(end_|nether_|other_)', b), f'{o["id"]}: чужий блок {b} у Верхньому світі'

    # 2. Ванільні руди: trapezoid peak + смарагдова геода Terralith + Незерит у Незері та Вимірі видобутку
    dia = by_id['minecraft:diamond']
    ow_dia = [s for s in dia['spawns'] if s['dim'] == 'minecraft:overworld' and s.get('dist') == 'trapezoid']
    assert ow_dia and all(s['y_min'] == -64 and s['y_max'] == 16 and s['y_peak'] == -64 for s in ow_dia), 'неточний trapezoid для діамантів'
    md_dia = [s for s in dia['spawns'] if s['dim'] == 'allthemodium:mining']
    assert any(s['y_min'] == 65 and s['y_max'] == 128 for s in md_dia), 'немає глибинсланцевого шару діамантів (65..128) у Вимірі видобутку'
    assert any(s['y_min'] == 129 and s['y_max'] == 247 for s in md_dia), 'немає кам’яного шару діамантів (129..247) у Вимірі видобутку'

    em = by_id['minecraft:emerald']
    assert any('geode' in (s.get('special') or []) and s.get('y_peak') == 200 for s in em['spawns']), 'смарагдова жеода Terralith не об’єднана з minecraft:emerald'

    deb = by_id['minecraft:netherite_scrap']
    assert any(s['dim'] == 'minecraft:the_nether' and s.get('y_peak') == 16 for s in deb['spawns']), 'немає піку Y=16 для Стародавніх залишків у Незері'
    assert any(s['dim'] == 'allthemodium:mining' and s['y_min'] == 1 and s['y_max'] == 64 for s in deb['spawns']), 'немає шару Y=1..64 для Стародавніх залишків у Вимірі видобутку'

    # 3. Ключові модові руди ATM11: AllTheModium (cave_exposed_up/down), AllTheOres (KubeJS), Powah (об'єднані 3 тири), Occultism (маскування)
    atm = by_id['allthemodium:allthemodium']
    assert any(s['dim'] == 'minecraft:overworld' and 'cave_exposed_up' in (s.get('special') or []) for s in atm['spawns']), 'allthemodium має бути cave_exposed_up у Темних глибинах'
    assert any(s['dim'] == 'allthemodium:mining' and s['y_min'] == 65 for s in atm['spawns']), 'allthemodium має спавнитись у Вимірі видобутку'

    vib = by_id['allthemodium:vibranium']
    assert {'minecraft:the_nether', 'allthemodium:the_other'}.issubset(set(vib['dims'])), 'vibranium має бути в Незері та Іншому світі'

    unob = by_id['allthemodium:unobtainium']
    assert unob['dims'] == ['minecraft:the_end'] and any('cave_exposed_down' in (s.get('special') or []) for s in unob['spawns']), 'unobtainium має бути в Енді (cave_exposed_down)'

    ur = by_id['alltheores:uranium']
    assert any(s['dim'] == 'minecraft:overworld' and s.get('y_peak') == -24 and 'dynamic_data' in s.get('ref', '') for s in ur['spawns']), 'alltheores:uranium має підхопити dynamic_data ATM11 (пік -24)'
    nether_ur = [s for s in ur['spawns'] if s['dim'] == 'minecraft:the_nether']
    assert nether_ur and all('глибинсланець' not in (s.get('hosts') or []) for s in nether_ur), 'у Незері не має бути "глибинсланець" для uranium'

    p_ur = by_id['powah:uraninite']
    assert len(p_ur['blocks']) == 6, f'powah:uraninite має об’єднати poor/regular/dense (6 блоків), отримано {len(p_ur["blocks"])}'

    ies = by_id['occultism:iesnium']
    assert 'occultism:iesnium_ore' in ies['blocks'] and 'occultism:iesnium_ore_natural' in ies['blocks'], 'iesnium має містити обидва блоки'
    assert ies['name'] != 'Незерак', f'iesnium не має називатися Незерак: {ies["name"]}'
    assert any('маскується' in n for s in ies['spawns'] for n in (s.get('notes') or [])), 'iesnium має мати примітку про маскування'

    # 4. Інші виміри: Підземний сад, Етер II, Місяць Stellaris, Mystical Agriculture soulium
    assert 'undergarden:undergarden' in by_id['undergarden:utherium']['dims']
    assert 'aether_ii:aether_holy_isles' in by_id['aether_ii:gravitite']['dims']
    assert 'stellaris:moon' in by_id['stellaris:desh']['dims']
    assert any('inside_soulstone' in (s.get('special') or []) for s in by_id['mysticalagriculture:soulium']['spawns'])

    # 5. Вимкнені руди/жеоди: GeOre модові вимкнено, GeOre ванільні активні, Occultism silver & Powah dry_ice вимкнено
    assert 'geore:geode_diamond' in by_id and 'geore:geode_allthemodium' not in by_id, 'GeOre: diamond активний, allthemodium вимкнений'
    dis_ids = {x['id'] for x in disabled}
    assert 'geore:allthemodium_geode' in dis_ids, 'geore:allthemodium_geode має бути у disabled[]'
    assert 'powah:dry_ice' in dis_ids, 'powah:dry_ice має бути у disabled[] (порожній тег)'
    assert any(x['mod'] == 'occultism' and 'сріб' in x['name'].lower() for x in disabled), 'occultism silver має бути у disabled[] українською'
    assert any(x['mod'] == 'railcraft' and 'олов' in x['name'].lower() for x in disabled), 'railcraft tin має бути у disabled[] українською'

    # 6. Особливі джерела: метеорити AE2 + Just Dire Things goospread + структури
    sp_ids = {x['id'] for x in special}
    assert 'ae2:certus_quartz_meteorite' in sp_ids, 'метеорити AE2 мають бути у special_sources[]'
    assert 'justdirethings:raw_ferricore_ore' in sp_ids, 'Just Dire Things goospread має бути у special_sources[]'
    assert 'stellaris:novite_ore' in sp_ids, 'stellaris:novite_ore має бути у special_sources[]'

    # 7. Універсальні профілі будови всіх вимірів (для графіків висот і розрізів)
    dims = meta.get('dims') or {}
    for did, info in dims.items():
        p = info.get('profile')
        assert isinstance(p, dict), f'{did}: відсутній profile'
        assert p.get('kind') in ('flat', 'cavern', 'islands', 'open'), f'{did}: невідомий kind={p.get("kind")}'
        assert p.get('summary') and p.get('kind_uk'), f'{did}: порожній summary / kind_uk'
        strata = p.get('strata') or []
        assert len(strata) >= 2, f'{did}: замало шарів strata ({len(strata)})'
        assert strata[0]['y_min'] == info['y_min'], f'{did}: strata[0].y_min != dim.y_min'
        assert strata[-1]['y_max'] == info['y_max'], f'{did}: strata[-1].y_max != dim.y_max'
        for i, st in enumerate(strata):
            assert st['y_min'] <= st['y_max'], f'{did}: stratum y_min > y_max'
            if i > 0:
                assert st['y_min'] == strata[i - 1]['y_max'] + 1, f'{did}: розрив у strata між {strata[i-1]["y_max"]} і {st["y_min"]}'
            if st.get('block'):
                ns, _, bp = st['block'].partition(':')
                tp = os.path.join(DOCS, 'img', 'strata', ns, bp + '.png')
                assert os.path.isfile(tp) and os.path.getsize(tp) > 0, f'{did}: відсутня плоска текстура породи {tp} (tools/extract_icons.py --strata)'
        for lm in p.get('landmarks') or []:
            assert info['y_min'] <= lm['y'] <= info['y_max'], f'{did}: landmark поза межами Y ({lm})'
    assert dims['allthemodium:mining']['profile']['kind'] == 'flat' and dims['allthemodium:mining']['profile']['surface_y'] == 252
    assert dims['minecraft:the_nether']['profile']['kind'] == 'cavern' and dims['minecraft:the_nether']['profile']['sea_level'] == 32
    assert dims['minecraft:the_end']['profile']['kind'] == 'islands'
    assert dims['aether_ii:aether_holy_isles']['profile']['kind'] == 'islands' and dims['aether_ii:aether_holy_isles']['profile']['surface_y'] == 110
    assert dims['stellaris:moon']['profile']['surface_y'] == 60

    print(f'check_ores: OK ({len(ores)} руд, {meta.get("spawns")} спавнів, {len(disabled)} вимкнених, {len(special)} спец.джерел, {len(dims)} вимірів + профілі)')

if __name__ == '__main__':
    run()
