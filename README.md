# sound-alchemist
Sound Alchemist v3.0 — audio-synced roguelike tower defense web game

## Hot-path loops (`.hot.ts`) & zero-allocation lint

Per-frame audio-sync and combat/collision loops live under `src/hot/*.hot.ts` and
compile to `assets/js/hot-loop.js` (classic IIFE so both GitHub Pages and direct
`file://` opens work identically):

```bash
npm run lint:hot       # AST check forbidding heap allocations in *.hot.ts
npm run typecheck:hot  # TypeScript strict check
npm run build:hot      # Rebuild assets/js/hot-loop.js
npm run test:hot       # Unit tests for hot loops + allocation linter
```

See `docs/game-feel-spec.md` for the combat feel vocabulary (`coyote time`,
`hitstop`, `impact frame`) and `docs/statecharts.md` for the user-perspective
Mermaid Statecharts and audited edge cases.

## QA and deployment safety net

Pull requests run the hot-loop checks plus a fast HTTP Playwright smoke suite
(game startup, onboarding, rewards, audio loading, service-worker offline playback,
and 480px layout interactions). Run the same smoke suite locally with:

```bash
cd qa
npm ci
npx playwright install chromium
QA_HTTP=1 npm run test:ci
```

The long stress harness remains manual (`cd qa && npm test`); it is intentionally
outside CI. GitHub Pages deployment is gated on the same CI checks before publishing.

## Rebuild Tailwind CSS

Run `npm ci` once from the repository root, then run `npm run build:css` after
editing utility classes in `sound_alchemist.html`. Commit the generated
`assets/css/tailwind.css` so GitHub Pages and direct HTML opens use the same CSS.
Keep complete class names in JavaScript strings or add computed classes to
`tailwind.config.cjs`'s safelist.

## Rebuild the Traditional Chinese font subset

Install the font build dependencies with `python -m pip install fonttools==4.65.0 Brotli==1.2.1`.
After adding game text, run `python scripts/build-font.py` and commit the updated
`assets/fonts/noto-sans-tc.woff2`. The script keeps glyphs used by the HTML and
inline JavaScript, including Canvas labels. The source and font license are
pinned to the same Google Fonts revision.
