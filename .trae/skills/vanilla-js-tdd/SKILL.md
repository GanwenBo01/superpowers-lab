---
name: "vanilla-js-tdd"
description: "Test-driven workflow for no-build vanilla HTML/CSS/JS apps: pure logic in Node via node:test, then browser e2e verification. Invoke when building or extending a framework-free front-end app test-first."
---

# Vanilla JS TDD

A test-driven delivery workflow for **no-build** front-end apps (plain HTML + CSS +
ES modules, no framework, no bundler). Pure logic lives in Node-testable modules; DOM
wiring is kept thin and verified in a real browser.

## When to invoke

- Starting or extending a framework-free web app where `package.json` has
  `"type":"module"` and `"test": "node --test"`.
- Adding a feature that has testable pure logic (validation, calculation, state
  transitions, filtering/sorting).
- A bug was found in the UI; reproduce it with a failing unit test before fixing.

## Architecture: logic / DOM separation

Keep three layers so logic is testable in Node (no DOM, no `localStorage`):

1. **Pure logic** (`src/*.js`) — exported functions/classes only. No `document`,
   no `window`, no `localStorage`. Date/id access goes through `globalThis`
   fallbacks so the same module runs in Node and the browser.
2. **Storage** (`src/storage.js`) — an injectable backend (`{getItem, setItem,
   removeItem}`). Constructor `({backend, key})`; `load()` returns `[]` on missing
   or corrupt JSON; never throws.
3. **UI** (`src/app.js`) — DOM only. Imports pure functions; never reimplements
   logic. All user input rendered with an `escapeHtml` helper (XSS-safe).

## The cycle: red → green → refactor

1. **Red** — write the test file first (`test/<feature>.test.js`) importing from a
   not-yet-complete source module. Run `npm test`; confirm the new cases fail for
   the *right* reason (missing export / wrong behavior), not a typo.
2. **Green** — implement the minimum in `src/*.js` to make every test pass.
3. **Refactor** — clean up while tests stay green. Do not add behavior without a
   test.
4. **Browser e2e** — serve (`python3 -m http.server`) and walk the real UI; unit
   green alone is not delivery (see the selector-collision lesson below).

## `node:test` patterns

```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { thing } from '../src/thing.js';

test('does X', () => {
  assert.equal(thing(input), expected);
});
```

- **Freeze expected outputs** in assertions so a regression flips the test red
  instead of silently passing.
- **Memory backend mock** for storage tests: a plain object `{}` wrapped with
  `getItem/setItem/removeItem`. Never touch the real `localStorage` in unit tests.
- **Boundary tests**: invalid input, empty collections, zero values, off-by-one
  thresholds, timezone-safe dates. Each bug fix gets a regression test first.
- Use `Date.UTC(y, m, d, 12)` for deterministic "now" timestamps in date tests.

## Isomorphic ES modules

- Use `globalThis.crypto?.randomUUID()` with a `Math.random` fallback for ids.
- Avoid top-level `window`/`document` references in logic modules.
- `localStorage` is injected into the storage layer at construction time in
  `app.js`; the module itself never references it.

## Browser e2e checklist (verify before claiming done)

1. Page loads with **no console errors**.
2. Happy-path create → row appears with correct derived values (totals, badges).
3. Validation blocks invalid input and shows a message; no partial save.
4. Edit preserves the original `id`/`createdAt` and recomputes derived fields.
5. Delete removes the row and updates aggregates.
6. Filters (category + multi-keyword AND) narrow the list correctly.
7. New feature's modal/notifications fire and dismiss; state persists across reload.
8. **Selector-collision regression**: if a second form shares field names with an
   existing form, confirm each form reads its OWN fields (see below).

## Security & correctness checklist

- `escapeHtml` on every string rendered from user input; toasts use `textContent`.
- Incremental merge on edit (`mergeForEdit`) — never let the client overwrite `id`
  or `createdAt`.
- Single source of truth for enums (categories, types) — populate `<select>`s from
  one exported array.
- Live-derived status (e.g. reminder overdue) is recomputed at render time, never
  cached at creation time.
- Notification cooldown: set `notifiedAt` when the user defers; re-scan overdue
  items whose `notifiedAt` is null or older than the cooldown.

## Hard-won lesson: cross-form selector collision

When a second form is added to a page (e.g. a reminder form with its own
`<select name="vehicle">` placed above the record form), an unscoped
`document.querySelector('[name="vehicle"]')` will match the **wrong** element,
silently breaking saves/backfills while all unit tests stay green.

**Fix:** scope every form read to its form root:
```js
const rf = () => document.querySelector('#record-form');
const $rf = (sel) => document.querySelector(sel, rf());
```
Replace all record-form reads with `$rf(...)`. The second form reads through its own
form-element reference (`form.querySelector(...)`). Always add a browser e2e check
that a saved record carries the correct vehicle value.

## Delivery checklist

- [ ] `npm test` → 100% pass, no skipped TODOs masquerading as done.
- [ ] New feature has both unit coverage and a browser e2e pass.
- [ ] No leftover debug logs; no secrets in code or output.
- [ ] App served and manually walkable; state persists on reload.
