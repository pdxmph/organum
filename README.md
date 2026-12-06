# Organum

An outliner that runs in your browser, built on org-mode's outline: headings and bodies, TODO states, priorities, tags, SCHEDULED and DEADLINE dates, an agenda, and org files in and out. The outline is kept in the browser (IndexedDB), or synced with the Organon apps for Mac and iPhone through your own iCloud. There is no account and no server.

Organum is Organon's workshop. Try it at https://organum.puddingtime.net: it is Organon with the features still being tried switched on. They may change or go away, and the ones that work move to Organon, at https://organon.puddingtime.net. Settings > Experiments lists what is being tried, with a switch for each. Both install as PWAs and work offline.

This repo is the source of Organon's web app, published from Organon's own repo. `npm run build` builds Organon; `npm run build:organum` builds the workshop. The experiments are listed in `frontend/src/experiments/registry.ts`.

## Using it

- **Opt** is the Option key on a Mac and **Alt** on Windows and Linux (Emacs calls it Meta); off the Mac the app labels it Alt. **Opt+H** lists every key; type in its search field to find one. Settings > Keys offers Emacs (org-mode) bindings.
- **Settings > Data** imports and exports `.org` files. Export now and then: clearing the browser's site data clears the outline. The corner word says `not exported` after a week of edits with no export.
- New to org-mode? https://orgreps.puddingtime.net

## Building

Node 22 or later.

```sh
cd frontend
npm ci
npm run dev          # http://localhost:5173
npm test             # unit tests (vitest)
npm run typecheck
npm run build        # static files in frontend/dist
npm run e2e          # browser tests (Playwright, WebKit: npx playwright install webkit first)
```

`frontend/dist` is plain static files. Host it anywhere that serves `index.html` for unknown paths (deep links such as `/n/<id>` and `/settings` are client routes).

`fixtures/` holds the model and org fixtures the tests replay (`npm run fixtures` regenerates them).

## Contributing

Issues and ideas welcome; pull requests aren't accepted at this time. See [CONTRIBUTING.md](CONTRIBUTING.md).

## Licence

MIT. See [LICENSE](LICENSE).
