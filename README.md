# English Divine Office Hymns

A static, framework-free web application for browsing English hymns from the 1974 *Divine Office* (non-ICEL), pairing any text with any compatible melody, rendering sheet music with `abcjs`, transposing cleanly by key, and playing the melody via a self-contained WebAudio synthesizer.

## Architecture

- **Zero framework, zero bundler**: plain `index.html`, `app.css`, `app.js`, and ES5-style IIFE modules under `js/` (`align.js`, `abc-builder.js`, `player.js`).
- **Node-only build & test tooling**: `tools/build-index.js` validates every text and tune JSON file and compiles `data/index.json`; `tools/test-align.js` runs pure Node unit tests; `tools/serve.js` provides a local static server on port 3000.

## Commands

```bash
# Validate all texts/tunes and emit data/index.json
npm run build

# Run the Node alignment, transposition, and build-failure tests
npm test

# Syntax-check all JavaScript files
npm run lint

# Serve the static site locally on http://localhost:3000
npm run dev
```

To run the browser ABC parser check (**Test 7**: zero-warning `abcjs` parsing across all valid pairings and transpositions), start the server with `npm run dev` and open `/test.html` in a browser.

## Data Conventions

### Slot-Syllabification (`data/texts/*.json`)

Hyphens in text data mark **singable slots**, not dictionary syllables:
- **Elided words** are written without hyphens and occupy one slot even if spelled with two orthographic syllables (`heaven`, `given`).
- **Contracted words** sung with fewer syllables than spelled are hyphenated only at the sung split (`med-icine`, `ev-ery`).
- **Compound hyphenated words** (`earth-bound`) naturally split into two singable slots.
- Words are separated by spaces; typographic quotes and punctuation are preserved inside the slot text.
- Every line of every stanza must match the corresponding entry in `metre` (e.g. `[8, 7, 8, 7]`). `npm run build` fails with a non-zero exit code if any line disagrees.

## How to Add a Text

1. Create a new JSON file in `data/texts/<id>.json` following the schema of `data/texts/hark-a-herald-voice.json`:
   - `id`, `bookNumber`, `title`, `author`, `year`, `translating`, `latin` (optional Latin incipit for linking)
   - `metre` (array of integers, e.g. `[8, 8, 8, 8]`), `metreName`, `foot` (`"trochaic" | "iambic" | "dactylic" | "free"`)
   - `seasons`, `hours`, `rights`, `source`
   - `bookVersion`: `"unverified"` or `"verified"`, plus `bookVersionNote`
   - `defaultTune`: ID of a compatible tune in `data/tunes/`
   - `stanzas`: array of stanzas, each an array of slot-syllabified lines
2. Run `npm run build` to validate slot counts and regenerate `data/index.json`. No code changes are required.

## How to Add a Tune

1. Create a new JSON file in `data/tunes/<id>.json` following `data/tunes/merton.json` or `data/tunes/conditor-alme-siderum.json`:
   - `id`, `name`, `kind` (`"metrical" | "chant"`), `composer`, `year`, `source`, `rights`
   - `verified` (`false` until checked against a primary public-domain print/manuscript) and `sourceHint`
   - `metre` (array of integers), `foot`, `defaultKey` (e.g. `"Eb"`, `"G"`, `"Ephr"`), `timeSignature` (`"4/4"`, `"3/2"`, or `"none"` for chant), `unitNoteLength` (`"1/4"`, `"1/8"`), `tempo`, `anacrusis`
   - `lines`: array of line objects (`fermata`, `ritard`, `events`). Each `events` array contains ordered items of:
     - `{ "type": "slot", "notes": [{ "pitch": "Eb4", "duration": 1 }], "mergeable": true/false, "splittable": true/false }`
     - `{ "type": "bar", "style": "|" }`
     - `{ "type": "rest", "duration": 1 }`
2. Run `npm run build` and `npm test` to verify metre slot counts and pitch syntax.

## How to Verify a Melody

1. Open the tune's `sourceHint` (e.g. Hymnary.org, *The Parish Choir*, *Psalmodia Sacra*, *Genevan Psalter*, or a Sarum/Solesmes chant edition in the public domain).
2. Check every pitch, accidental, time signature, anacrusis, and neume grouping note-for-note against the public-domain source.
3. For variant tunes (such as *Old Hundredth*), document the exact edition/rhythm in `variantNote`.
4. Once confirmed, set `"verified": true` in the tune JSON and rebuild with `npm run build`.

## Vendoring `abcjs` for Offline Use

The `abcjs` version (`6.4.4`) is pinned in **one place**: the `<script id="abcjs-script">` tag in `index.html` (which `test.html` also reads dynamically).

To make the site work completely offline without a CDN:

1. Download `abcjs-basic-min.js` for version `6.4.4`:
   ```bash
   mkdir -p vendor
   curl -L https://cdn.jsdelivr.net/npm/abcjs@6.4.4/dist/abcjs-basic-min.js -o vendor/abcjs-basic-min.js
   ```
2. Update the single `<script id="abcjs-script">` tag in `index.html`:
   ```html
   <script id="abcjs-script" src="vendor/abcjs-basic-min.js"></script>
   ```
3. Commit `vendor/abcjs-basic-min.js` alongside your static site files.

## Rights Policy

- **Texts**: Only public-domain translations (e.g. Caswall 1849, Neale 1852) are included. Texts whose exact wording in the 1974 *Divine Office* has not been checked against a physical copy are flagged `bookVersion: "unverified"`.
- **Tunes**: Melody only. Four-part harmonisations are excluded because modern hymnals hold separate copyright on arrangements and harmonisations.
