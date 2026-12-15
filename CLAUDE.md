# CLAUDE.md

Frontend for Arbolado Urbano (collaborative map of urban trees). Talks to the separate [Arbolado API](https://github.com/Arbolado-Urbano/arbolado-api) repo.

## Stack

Vanilla TypeScript + Vite, no framework. Bootstrap 5 (SCSS), Mapbox GL. Node 26.

## Commands

- `npm run dev` — dev server (needs the API running)
- `npm run typecheck` — `tsc`
- `npm run lint` — oxlint
- No test suite. Verify changes with `typecheck` and `lint`.

## Architecture

- `src/main.ts` registers custom elements; some are defined only after the map loads (order matters).
- `window.Arbolado` (`src/Arbolado.ts`) is the global singleton: API fetch (`fetchAPI`), species, templates (`loadTemplate`), events (`emitEvent`).
- UI pieces are Web Components in `src/elements/<Name>/` with a `.ts` and an `.html` template imported via `?raw`. Elements find children with `js-*` attributes.
- Components talk through custom events named `arbolado:<area>/<action>`. Add new ones, typed, to `src/types/Events.ts`.
- Trees are cached in IndexedDB (`src/Database.ts`) and synced by `src/Datasource.ts`.
- Config comes from `VITE_*` env vars in `.env*` files (not committed).

## Conventions

- User-facing text is in Spanish; code and comments in English.
- No semicolons, single quotes, 2-space indent.
- JSDoc on every function, method, class, property and exported type/constant. Use `@param name - Description.` and `@return Description.` with no types (TS has them). Much existing code predates these rules: bring any code you touch up to these conventions.
- Use `//` for all other comments, even multi-line ones. `/** */` is only for JSDoc.
- Styles live in `src/styles/elements/<name>.scss`, not next to the components.

## Maintaining this file

Update this file when the project's structure, commands or conventions change. Keep it minimal: only what can't be quickly inferred from the code.
