# Terra Ascend development status

## Playable release

Terra Ascend v0.1 focuses on the gather, craft, build, explore, and fight loop. It includes 11 named regions, 59 foreground tile types, nine background wall types, six equipment tiers, seven crafting stations, 124 item definitions, 97 recipes, 17 creatures, and three guardians. World sizes range from 768×256 to 2560×384 tiles.

The opening shelter offers a starting cache, workbench, camp bed, and room for a merchant. The east trail gives early access to ore. Later exploration reaches surface ruins, caves, submerged terrain, the crystal and volcanic layers, and floating sanctuaries. The three guardians gate the highest crafting stations and materials. Players can build separately from the boss progression.

## Verification

- All 14 Node tests passed. They cover deterministic generation across all three sizes, content references, inventory conservation, equipment, crafting, movement and platforms, mining, placement, pickups, paired doors, housing, fluids, boss mechanics, and save serialization and validation.
- The browser run exercised traveler and seeded world creation, walking, jumping and solid collision, opening the starter door and chest, taking loot, crafting and equipping a mantle, surveying a room, buying supplies, placing and recovering a block, enemy spawning and melee combat, and atlas controls.
- Manual save, reload, archive metadata, resume, and return to title were verified. The import UI loaded a generated JSON backup as a new adventure, then saved it. Export reached the application's backup-prepared message. The browser tooling did not verify where the download was saved.
- The browser entered and exited fullscreen. The gameplay viewport was checked at 1280×720, 1920×1080, and 2560×1440. The preview HUD reported 60 FPS and 16.7 ms per frame at the default cap during the two larger viewport checks. These readings cover the tested scene and are not a hardware benchmark. The browser console showed no errors in the checked play and import sessions.
- The hub was run under `/Games/`. All five game cards opened their game pages from that prefix, including the pre-existing Neon Snake card. The Terra Ascend return link opened the hub. All 28 local runtime and entry URLs checked returned HTTP 200.

## Scope and limitations

- This is an initial playable release. The architecture supports more content and tuning but the entire full-scale brief exceeds this build. Structures reuse a cabin framework with different materials and cache contents. Several creatures share animation and movement families, with distinct timing, statistics, palettes, drops, and territories.
- Liquid simulation is local and approximate. Caves can spawn water and lava pools, and nearby active liquid can flow and quench. Map discovery uses proximity, including limited terrain behind nearby solid walls.
- Character profiles identify the traveler in multiple worlds. Character progress is stored per world. The current save validator supports schema and generator version 1 and reports unsupported versions.
- Desktop input is implemented. Dedicated touch and gamepad inputs, translations, freeform paint, and advanced resident schedules are future work. The current tiles provide material color variants for construction.
- High-refresh caps are available. Hardware-specific 120–240 FPS performance and long-running large-world stability require separate testing. Generated audio is intentionally minimal. The game pauses while its panels are open.

## Roadmap

1. Play the full progression on Casual, Normal, and Expert. Tune mining time, ore availability, and guardian windows with real playthroughs.
2. Add biome-specific structures with unique footprints, room layouts, loot rolls, and traversal challenges. Add art and new silhouettes for the creature families.
3. Run longer sessions at 1440p and different refresh rates. Profile lighting and terrain-cache invalidation in crowded builds and dense liquid areas.
4. Expand settlement management, accessibility options, translations, and optional touch or controller input.
5. Add migrations when a new world-generator or save format ships. Keep versioned fixtures for older worlds.
