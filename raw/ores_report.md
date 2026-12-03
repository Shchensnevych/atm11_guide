# Звіт генерації руд ATM11 (2026-12-02 16:27)

- Рудних записів (груп): **132** (унікальних активних блоків: **309**, точок спавну: **427**)
- Вимкнених у ATM11 руд/жеод: **36**
- Особливих джерел (структури / метеорити): **11**
- KubeJS `ServerEvents.generateData` записів генерації: **52**
- Залишок з `#c:ores` поза підземною генерацією і структурами (конверсія блоків, данжі, блоки зберігання): **2**

## По вимірах
- **Верхній світ** (`minecraft:overworld`, Y -64..319): 97 руд
- **Вимір видобутку** (`allthemodium:mining`, Y -64..319): 41 руд
- **Незер** (`minecraft:the_nether`, Y 0..127): 51 руд
- **Енд** (`minecraft:the_end`, Y 0..383): 43 руд
- **Інший світ** (`allthemodium:the_other`, Y -64..447): 27 руд
- **Підземний сад** (`undergarden:undergarden`, Y -64..127): 9 руд
- **Святі острови Етеру** (`aether_ii:aether_holy_isles`, Y -32..383): 7 руд
- **Місяць (Stellaris)** (`stellaris:moon`, Y -64..255): 3 руд

## Шари Виміру видобутку (`allthemodium:mining`)
- Y **-64..-64** — корінна порода (бедрок) (`minecraft:bedrock`)
- Y **-63..0** — ендерняк (`minecraft:end_stone`)
- Y **1..64** — незерак (`minecraft:netherrack`)
- Y **65..128** — глибинсланець (`minecraft:deepslate`)
- Y **129..247** — камінь (`minecraft:stone`)
- Y **248..251** — земля (`minecraft:dirt`)
- Y **252..252** — блок трави (`minecraft:grass_block`)

## Вимкнені руди й жеоди (36)
- `atm:remove_silentgems_ores` (atm): Руда: Рубін — вимкнено (neoforge:remove_features) [kubejs/dynamic_data/atm/neoforge/biome_modifier/remove_silentgems_ores.json]
- `atm:remove_silentgems_ores` (atm): Руда: Перидот — вимкнено (neoforge:remove_features) [kubejs/dynamic_data/atm/neoforge/biome_modifier/remove_silentgems_ores.json]
- `atm:remove_silentgems_ores` (atm): Руда: Сапфір — вимкнено (neoforge:remove_features) [kubejs/dynamic_data/atm/neoforge/biome_modifier/remove_silentgems_ores.json]
- `atm:remove_silentgems_ores` (atm): Срібна руда — вимкнено (neoforge:remove_features) [kubejs/dynamic_data/atm/neoforge/biome_modifier/remove_silentgems_ores.json]
- `geore:allthemodium_geode` (GeOre): Родючий GeOre: усемодій — вимкнено в конфігу (config/geore-common.toml#ModdedGeneration.generateAllthemodiumGeore=false) [config/geore-common.toml#ModdedGeneration.generateAllthemodiumGeore=false]
- `geore:aluminum_geode` (GeOre): Родючий GeOre: алюміній — вимкнено в конфігу (config/geore-common.toml#ModdedGeneration.generateAluminumGeore=false) [config/geore-common.toml#ModdedGeneration.generateAluminumGeore=false]
- `geore:black_quartz_geode` (GeOre): Родючий GeOre: чорний кварц — вимкнено в конфігу (config/geore-common.toml#ModdedGeneration.generateBlackQuartzGeore=false) [config/geore-common.toml#ModdedGeneration.generateBlackQuartzGeore=false]
- `geore:lead_geode` (GeOre): Родючий GeOre: свинець — вимкнено в конфігу (config/geore-common.toml#ModdedGeneration.generateLeadGeore=false) [config/geore-common.toml#ModdedGeneration.generateLeadGeore=false]
- `geore:monazite_geode` (GeOre): Родючий GeOre: монацит — вимкнено в конфігу (config/geore-common.toml#ModdedGeneration.generateMonaziteGeore=false) [config/geore-common.toml#ModdedGeneration.generateMonaziteGeore=false]
- `geore:nickel_geode` (GeOre): Родючий GeOre: нікель — вимкнено в конфігу (config/geore-common.toml#ModdedGeneration.generateNickelGeore=false) [config/geore-common.toml#ModdedGeneration.generateNickelGeore=false]
- `geore:osmium_geode` (GeOre): Родючий GeOre: осмій — вимкнено в конфігу (config/geore-common.toml#ModdedGeneration.generateOsmiumGeore=false) [config/geore-common.toml#ModdedGeneration.generateOsmiumGeore=false]
- `geore:platinum_geode` (GeOre): Родючий GeOre: платина — вимкнено в конфігу (config/geore-common.toml#ModdedGeneration.generatePlatinumGeore=false) [config/geore-common.toml#ModdedGeneration.generatePlatinumGeore=false]
- `geore:ruby_geode` (GeOre): Родючий GeOre: рубін — вимкнено в конфігу (config/geore-common.toml#ModdedGeneration.generateRubyGeore=false) [config/geore-common.toml#ModdedGeneration.generateRubyGeore=false]
- `geore:sapphire_geode` (GeOre): Родючий GeOre: сапфір — вимкнено в конфігу (config/geore-common.toml#ModdedGeneration.generateSapphireGeore=false) [config/geore-common.toml#ModdedGeneration.generateSapphireGeore=false]
- `geore:silver_geode` (GeOre): Родючий GeOre: срібло — вимкнено в конфігу (config/geore-common.toml#ModdedGeneration.generateSilverGeore=false) [config/geore-common.toml#ModdedGeneration.generateSilverGeore=false]
- `geore:tin_geode` (GeOre): Родючий GeOre: олово — вимкнено в конфігу (config/geore-common.toml#ModdedGeneration.generateTinGeore=false) [config/geore-common.toml#ModdedGeneration.generateTinGeore=false]
- `geore:topaz_geode` (GeOre): Родючий GeOre: топаз — вимкнено в конфігу (config/geore-common.toml#ModdedGeneration.generateTopazGeore=false) [config/geore-common.toml#ModdedGeneration.generateTopazGeore=false]
- `geore:tungsten_geode` (GeOre): Родючий GeOre: вольфрам — вимкнено в конфігу (config/geore-common.toml#ModdedGeneration.generateTungstenGeore=false) [config/geore-common.toml#ModdedGeneration.generateTungstenGeore=false]
- `geore:unobtainium_geode` (GeOre): Родючий GeOre: унобтаній — вимкнено в конфігу (config/geore-common.toml#ModdedGeneration.generateUnobtainiumGeore=false) [config/geore-common.toml#ModdedGeneration.generateUnobtainiumGeore=false]
- `geore:uraninite_geode` (GeOre): Родючий GeOre: уранініт — вимкнено в конфігу (config/geore-common.toml#ModdedGeneration.generateUraniniteGeore=false) [config/geore-common.toml#ModdedGeneration.generateUraniniteGeore=false]
- `geore:uranium_geode` (GeOre): Родючий GeOre: уран — вимкнено в конфігу (config/geore-common.toml#ModdedGeneration.generateUraniumGeore=false) [config/geore-common.toml#ModdedGeneration.generateUraniumGeore=false]
- `geore:vibranium_geode` (GeOre): Родючий GeOre: вібраній — вимкнено в конфігу (config/geore-common.toml#ModdedGeneration.generateVibraniumGeore=false) [config/geore-common.toml#ModdedGeneration.generateVibraniumGeore=false]
- `geore:zinc_geode` (GeOre): Родючий GeOre: цинк — вимкнено в конфігу (config/geore-common.toml#ModdedGeneration.generateZincGeore=false) [config/geore-common.toml#ModdedGeneration.generateZincGeore=false]
- `iceandfire:sapphire_ore` (Ice And Fire Community Edition): Сапфірова руда — вимкнено збіркою ATM11 (уніфікація руд / AllTheOres) [kubejs/dynamic_data/iceandfire/neoforge/biome_modifier/sapphire_ore.json]
- `iceandfire:silver_ore` (Ice And Fire Community Edition): Срібна руда — вимкнено збіркою ATM11 (уніфікація руд / AllTheOres) [kubejs/dynamic_data/iceandfire/neoforge/biome_modifier/silver_ore.json]
- `occultism:add_ore_silver` (Occultism): Срібна руда — вимкнено збіркою ATM11 (уніфікація руд / AllTheOres) [kubejs/dynamic_data/occultism/neoforge/biome_modifier/add_ore_silver.json]
- `occultism:add_ore_silver_deepslate` (Occultism): Глибосланцева срібна руда — вимкнено збіркою ATM11 (уніфікація руд / AllTheOres) [kubejs/dynamic_data/occultism/neoforge/biome_modifier/add_ore_silver_deepslate.json]
- `oritech:ore_nickel` (Oritech): Нікелева руда — вимкнено збіркою ATM11 (уніфікація руд / AllTheOres) [kubejs/dynamic_data/oritech/neoforge/biome_modifier/ore_nickel.json]
- `oritech:ore_platinum` (Oritech): Платинова руда Енду — вимкнено збіркою ATM11 (уніфікація руд / AllTheOres) [kubejs/dynamic_data/oritech/neoforge/biome_modifier/ore_platinum.json]
- `powah:dry_ice` (Powah): Сухий лід — порожній тег біомів (#powah:has_dry_ice) [Powah-7.0.4-alpha.jar]
- `railcraft:add_lead_ore` (Railcraft Reborn): Свинцева руда — вимкнено збіркою ATM11 (уніфікація руд / AllTheOres) [kubejs/dynamic_data/railcraft/neoforge/biome_modifier/add_lead_ore.json]
- `railcraft:add_nickel_ore_middle` (Railcraft Reborn): Нікелева руда — вимкнено збіркою ATM11 (уніфікація руд / AllTheOres) [kubejs/dynamic_data/railcraft/neoforge/biome_modifier/add_nickel_ore_middle.json]
- `railcraft:add_silver_ore` (Railcraft Reborn): Срібна руда — вимкнено збіркою ATM11 (уніфікація руд / AllTheOres) [kubejs/dynamic_data/railcraft/neoforge/biome_modifier/add_silver_ore.json]
- `railcraft:add_sulfur_ore_lower` (Railcraft Reborn): Сірчана руда — вимкнено збіркою ATM11 (уніфікація руд / AllTheOres) [kubejs/dynamic_data/railcraft/neoforge/biome_modifier/add_sulfur_ore_lower.json]
- `railcraft:add_tin_ore_large` (Railcraft Reborn): Олов'яна руда — вимкнено збіркою ATM11 (уніфікація руд / AllTheOres) [kubejs/dynamic_data/railcraft/neoforge/biome_modifier/add_tin_ore_large.json]
- `railcraft:add_zinc_ore` (Railcraft Reborn): Цинкова руда — вимкнено збіркою ATM11 (уніфікація руд / AllTheOres) [kubejs/dynamic_data/railcraft/neoforge/biome_modifier/add_zinc_ore.json]

## Залишок `#c:ores` без підземних жил (2)
- `arsmagicalegacy:deepslate_moonstone_ore` (arsmagicalegacy): Глибосланцева руда місячного каменю
- `regions_unexplored:raw_redstone_block` (regions_unexplored): Блок необробленого редстоуну
