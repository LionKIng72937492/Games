# Terra Ascend

Terra Ascend is a single-player, side-view sandbox adventure for My Game Hub. Start near a stocked wayhouse, open the eastern mine, build a camp, and progress from trail tools to Aether equipment. The field journal describes where to find materials, how to attract residents, and how to summon each guardian.

## Play locally

From the Games repository root, run the static preview server with Node.js 20 or newer:

```powershell
node terra-ascend/tools/serve.mjs
```

Open [My Game Hub](http://127.0.0.1:8787/Games/) and select **Terra Ascend**. The game also has a [direct entry point](http://127.0.0.1:8787/Games/terra-ascend/index.html). Use the same origin and port each time to see your saved worlds. The browser needs HTTP or HTTPS to load the ES modules. You can stop the local server with Ctrl+C.

No package installation or game build is needed. The published files run on a static host. The game generates its own tile atlas, character sprites, landscape artwork, item icons, sound effects, and music. Terra Ascend has no third-party runtime dependencies or media. The existing hub still loads its original fonts.

## Controls

| Input | Action |
| --- | --- |
| A / D | Move left or right |
| Shift + A / D | Run |
| Space | Jump. Hold for a higher jump |
| W / S | Climb a rope or move vertically while swimming. Space also swims up |
| S + Space | Drop through a platform |
| Left mouse | Hold to mine or repeat weapon attacks. Click to use a supply or summon a guardian |
| Right mouse | Place the selected building item or interact with the pointed door, chest, bed, or station |
| Shift + left mouse | Snap a mining cursor to a nearby reachable tile |
| Shift + right mouse | Remove a reachable background wall |
| Wheel / 1–0 | Select a hotbar slot |
| F | Interact with the pointed object or nearby object or resident |
| E | Open or close inventory |
| M | Open or close the discovered world map. Drag to pan and scroll to zoom |
| H | Survey the room you are standing inside |
| J | Open or close the field journal |
| Escape | Pause or close the active panel |

Rebind movement and action keys in **Controls**. The game reads physical key positions. The keyboard and mouse are the primary inputs. Use **Settings** for fullscreen, zoom, HUD scaling, graphics, audio, and frame-rate limits.

### Inventory and camp

- Click a stack and a destination, or drag it between slots. Right-click a stack before choosing a destination to move half. Shift-click transfers a stack between your pack and an open chest.
- Double-click gear in your pack to equip it. You can also choose a gear item and click its equipment slot. Click equipped gear to return it to your pack.
- Craft near the required station. Recipes show their ingredients, available quantities, and any guardian prerequisite. The batch field controls how many times to run the recipe.
- To place a door, aim one tile above the floor with room for its upper half. Use solid foreground blocks and fill a room's interior with background walls. Add a chair, table or workbench, and torch or lantern. Press **H** inside to survey it.
- A bed in a valid room sets your respawn point and advances the night when the area is safe. Falling in battle returns you to camp with your pack. An active guardian's sigil is returned on defeat or on restoring a save from an interrupted encounter.

## Saving and backup

The game saves in IndexedDB every 24 seconds of play and on **Save world** or **Save & return to title**. Graphics, audio, and bindings use namespaced localStorage. Each world holds its own position, pack, equipment, edits, discoveries, residents, and progression. A traveler profile supplies the name and coat for newly created worlds.

**Export adventure** downloads one world as versioned JSON. **Load world → Import adventure** validates it and adds a new copy. Use an export when switching browsers, changing ports, or moving a world between local and hosted play. Browser data can be cleared independently of the game files.

## Engine and files

```text
index.html                    MY GAME HUB with the Terra Ascend card
terra-ascend/
  index.html                  Game shell, HUD and dialog markup
  css/
    main.css                  Title, panel, inventory and HUD styles
    hub-card.css              Styles scoped to the Terra Ascend card
  data/
    blocks.js                 Foreground blocks and background walls
    content.js                Biomes, items, recipes, creatures and guardians
  src/
    main.js                   Application, input, fixed-step clock and HUD
    world.js                  Seeded generation, chunk storage and liquids
    simulation.js             World interaction, drops, progression and respawn
    physics.js                Tile collision, movement, swimming and ropes
    combat.js                 Spawning, AI, attacks, projectiles and encounters
    inventory.js              Inventory and crafting transactions
    housing.js                Room checks and resident trade definitions
    renderer.js               Camera, cached chunks, scenery, effects and maps
    lighting.js               Local propagation and lighting mask
    sprites.js                Pixel atlas, actors and item icons
    landscape.js              Parallax scenery and title illustration
    audio.js                  Synthesized ambience, music and effects
    save.js                   World database, preferences and import validation
    menu.js                   Title and gameplay dialogs
    pack-ui.js                Inventory, chest, equipment and crafting UI
    dom.js                    DOM construction helpers
    math.js                   Deterministic noise and math helpers
    hub-card.js               Hub artwork and visible-only animation
  tests/core.test.mjs         Node test suite for core game logic
  tools/serve.mjs             Local static server mounted under /Games/
  package.json                Local serve and test commands
  README.md
  DEVELOPMENT_STATUS.md
```

The simulation advances at 60 updates per second. Rendering uses requestAnimationFrame with a configurable cap, interpolated player movement, and Canvas 2D. Terrain and walls live in 32×32 chunks backed by typed arrays. Only the camera's visible chunks are drawn. Edited chunks invalidate cached terrain or light data. Nearby liquids have a bounded cell queue, and particles are capped and reused. The world generator breaks work into passes and shows progress as columns and structures are generated. Saves retain the generator version, seed, and changed cells so the base terrain can be regenerated.

## Tests

```powershell
npm.cmd --prefix terra-ascend test
```

The suite uses Node's built-in test runner. See [Development status](DEVELOPMENT_STATUS.md) for verified paths, release limits, and remaining work.

## Publish on GitHub Pages

The current checkout uses `main` and `origin` points to `LionKIng72937492/Games`. The checkout contains the hub in the repository root and has no `docs` directory or Pages workflow. The current remote Pages publishing setting could not be verified. Preserve it if it already publishes the root from `main`. If Pages is disabled and you want to enable it, go to **Settings → Pages → Build and deployment**, select **Deploy from a branch**, then choose **main** and **/(root)**. [GitHub Pages publishing source](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

Run these from the repository root when ready to publish. The commands include the pre-existing local Neon Snake file because the current hub already links to it.

```powershell
git status --short --branch
git diff -- index.html
git add -- index.html snake/index.html terra-ascend
git diff --cached --check
git diff --cached --stat
git commit -m "Add Terra Ascend sandbox adventure to My Game Hub"
git push origin main
```

Check the Pages deployment result and open the site URL shown in **Settings → Pages**. From the project site, Terra Ascend's relative URL is `terra-ascend/index.html`. No remote changes are required for local play.
