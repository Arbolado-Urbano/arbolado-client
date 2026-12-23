# CLAUDE.md

Frontend for Arbolado Urbano (collaborative map of urban trees). Talks to the separate [Arbolado API](https://github.com/Arbolado-Urbano/arbolado-api) repo.

## Stack

Vanilla TypeScript + Vite, no framework. Plain CSS, Mapbox GL, Lucide icons. Node 26.

No CSS framework: the markup uses Bootstrap-like class names (`btn`, `form-control`, `d-none`, `mb-3`...), but they're our own CSS and only the ones in use exist. Check the stylesheets before using one.

## Commands

- `npm run dev` — dev server (needs the API running)
- `npm run typecheck` — `tsc`
- `npm run lint` — oxlint
- `npm test` — Vitest (jsdom + fake-indexeddb); `npm run test:watch` while developing. Verify changes with `test`, `typecheck` and `lint`.
- `npm run deploy` — checks, builds and rsyncs `dist/` to the server (settings in `deploy.env`, see `deploy.env.example`). Only the folders the build produces are mirrored: the web root also holds server-only files (`.htaccess`, `notas/` blog, `.well-known/acme-challenge`).

## Tests

- Colocated as `*.test.ts` next to the code. Shared setup in `src/test/setup.ts`, helpers in `src/test/helpers.ts`.
- `setupArbolado()` creates `window.Arbolado` with mocked species; `mockFetch()` stubs API routes by path.
- jsdom has no layout, so no `innerText`: use `textContent` to set text.
- Components that need a map (`GeoInput`, `MapElement`) can't run in jsdom: replace them with a fake element, as `AddTreeForm.test.ts` does.

## Architecture

- `src/main.ts` registers custom elements; some are defined only after the map loads (order matters).
- `window.Arbolado` (`src/Arbolado.ts`) is the global singleton: API fetch (`fetchAPI`), species, templates (`loadTemplate`), events (`emitEvent`).
- UI pieces are Web Components in `src/elements/<Name>/` with a `.ts` and an `.html` template imported via `?raw`. Elements find children with `js-*` attributes.
- Element constructors only bind handlers and set internal state. Rendering, reading attributes/children and adding listeners go in `connectedCallback`, guarded by an `initialized` flag since it runs again whenever the element is moved.
- Components talk through custom events named `arbolado:<area>/<action>`. Add new ones, typed, to `src/types/Events.ts`.
- Trees are cached in IndexedDB (`src/Database.ts`) and synced by `src/Datasource.ts`. The species list keeps a copy there too, used offline.
- `src/serviceWorker/sw.ts` keeps the app's files on the device so it opens offline (production only). `scripts/serviceWorkerPlugin.ts` builds it to `/sw.js` and fills in the files to keep; `routes.ts` decides what it answers (never the API). It runs in a worker, so `tsconfig.sw.json` checks it, not `tsconfig.json`.
- New trees go through `src/Outbox.ts` (`Arbolado.outbox`): stored in IndexedDB first, then sent and retried until the API takes them. Censists' trees use a cookie session opened by validating their code (`POST /usuarios`, with credentials), reopened with a captcha when it expires.
- Log errors with `Arbolado.logError`, not `console.error`: `src/ErrorReporter.ts` also sends them to the API (`POST /errores`), which only takes them with a censist session. Failed requests aren't sent. Uncaught errors are caught too.
- Config comes from `VITE_*` env vars in `.env*` files (not committed).

## Conventions

- User-facing text is in rioplatense Spanish, with voseo (`intentá`, `activalo`, `verificá`), not `tú` or `usted`; code and comments in English. Much existing text predates this rule: bring any text you touch up to it.
- No semicolons, single quotes, 2-space indent.
- JSDoc on every function, method, class, property and exported type/constant. Use `@param name - Description.` and `@return Description.` with no types (TS has them). Much existing code predates these rules: bring any code you touch up to these conventions.
- Use `//` for all other comments, even multi-line ones. `/** */` is only for JSDoc.
- Accessibility: meet WCAG 2.2 level AA at least. New UI must comply. Much existing UI doesn't yet: fix any accessibility issues in code you touch.
- Styles live in `src/styles/`, imported from `src/styles/index.css` into cascade layers (`vendor, base, components, utilities`: later layers win whatever the specificity), not next to the components. Custom elements' styles go in `elements/<name>.css`, shared components (buttons, forms, modals...) in `components/`, single-purpose classes in `utilities.css`. Use the custom properties in `variables.css`.
- Icons are `<arbolado-icon name="<lucide-name>">` (`src/elements/Icon.ts`), sized and colored like the text around them. Only the icons listed in its `icons` map are bundled: add new ones there. Lucide has no brand logos: those (`brand-*`) are paths from Simple Icons.
- Modals are `<arbolado-modal>` elements (`src/elements/Modal.ts`), opened by `[js-modal-open="<name>"]` buttons. They're modal dialogs (top layer, rest of the page inert): anything that must show over them is a `popover="manual"` shown after them (loader, alerts). Alerts must stay on top: call `Arbolado.raiseAlerts()` after showing anything in the top layer. Opening one adds a history entry so the back button closes it: add URLs to the history with `Arbolado.pushHistory` (it replaces an open modal's entry), not `history.pushState`, and react to back/forward with `arbolado:url/change`, not `popstate`.

## Maintaining this file

Update this file when the project's structure, commands or conventions change. Keep it minimal: only what can't be quickly inferred from the code.
