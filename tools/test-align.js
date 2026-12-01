#!/usr/bin/env node
'use strict';

var assert = require('assert');
var fs = require('fs');
var os = require('os');
var path = require('path');
var childProcess = require('child_process');

var HymnAlign = require('../js/align.js');
var HymnAbc = require('../js/abc-builder.js');
var HymnPlayer = require('../js/player.js');

var ROOT = path.resolve(__dirname, '..');

function loadJson(relPath) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, relPath), 'utf8'));
}

var texts = [
  loadJson('data/texts/hark-a-herald-voice.json'),
  loadJson('data/texts/creator-of-the-stars-of-night.json')
];

var tunes = [
  loadJson('data/tunes/merton.json'),
  loadJson('data/tunes/stuttgart.json'),
  loadJson('data/tunes/old-hundredth.json'),
  loadJson('data/tunes/conditor-alme-siderum.json')
];

var textById = {};
texts.forEach(function (t) { textById[t.id] = t; });
var tuneById = {};
tunes.forEach(function (t) { tuneById[t.id] = t; });

var passed = 0;
var failed = 0;

function runTest(name, fn) {
  try {
    fn();
    console.log('PASS: ' + name);
    passed++;
  } catch (err) {
    console.error('FAIL: ' + name);
    console.error('  ' + (err && err.stack ? err.stack : String(err)));
    failed++;
  }
}

// Test 1: Both texts: every line of every stanza has the slot count the declared metre says
runTest('1. Both texts match declared metre on every line of every stanza', function () {
  texts.forEach(function (text) {
    var errs = HymnAlign.validateText(text);
    assert.deepStrictEqual(errs, [], 'Expected no validation errors for ' + text.id + ': ' + errs.join('; '));
  });
  tunes.forEach(function (tune) {
    var errs = HymnAlign.validateTune(tune);
    assert.deepStrictEqual(errs, [], 'Expected no validation errors for ' + tune.id + ': ' + errs.join('; '));
  });
});

// Test 2: Elision: "heaven" and "given" each occupy 1 slot; "med-icine" and "ev-ery" exactly 2
runTest('2. Elision and slot-syllabification rules', function () {
  var heavenTokens = HymnAlign.parseLine('Comes with par-don down from heaven;');
  assert.strictEqual(heavenTokens.length, 7);
  assert.strictEqual(heavenTokens[6].text, 'heaven;');

  var givenTokens = HymnAlign.parseLine('One and all to be for-given;');
  assert.strictEqual(givenTokens.length, 7);
  assert.strictEqual(givenTokens[5].text, 'for');
  assert.strictEqual(givenTokens[5].continues, true);
  assert.strictEqual(givenTokens[6].text, 'given;');
  assert.strictEqual(givenTokens[6].continues, false);

  var medTokens = HymnAlign.parseLine('Hast found the med-icine, full of grace,');
  assert.strictEqual(medTokens.length, 8);
  assert.strictEqual(medTokens[3].text, 'med');
  assert.strictEqual(medTokens[3].continues, true);
  assert.strictEqual(medTokens[4].text, 'icine,');
  assert.strictEqual(medTokens[4].continues, false);

  var everyTokens = HymnAlign.parseLine('From ev-ery in-sult of the foe.');
  assert.strictEqual(everyTokens.length, 8);
  assert.strictEqual(everyTokens[1].text, 'ev');
  assert.strictEqual(everyTokens[1].continues, true);
  assert.strictEqual(everyTokens[2].text, 'ery');
  assert.strictEqual(everyTokens[2].continues, false);
});

// Test 3: compatibleTunes sorting and filtering
runTest('3. compatibleTunes returns exact metre matches with default tune first', function () {
  var harkCompat = HymnAlign.compatibleTunes(textById['hark-a-herald-voice'], tunes).map(function (t) { return t.id; });
  assert.deepStrictEqual(harkCompat, ['merton', 'stuttgart']);

  var creatorCompat = HymnAlign.compatibleTunes(textById['creator-of-the-stars-of-night'], tunes).map(function (t) { return t.id; });
  assert.deepStrictEqual(creatorCompat, ['conditor-alme-siderum', 'old-hundredth']);
});

// Test 4: Strict mode rejects hark-a-herald-voice x old-hundredth with message naming line 2 (7 slots vs 8)
runTest('4. Strict mode rejects hark-a-herald-voice x old-hundredth naming line 2 (7 vs 8)', function () {
  var res = HymnAlign.tryAlign(textById['hark-a-herald-voice'], tuneById['old-hundredth'], 0, { allowAdaptation: false });
  assert.strictEqual(res.ok, false);
  assert.ok(/line 2/i.test(res.error), 'Error should mention line 2: ' + res.error);
  assert.ok(/7/.test(res.error) && /8/.test(res.error), 'Error should mention 7 and 8 slots: ' + res.error);
});

// Test 5: align(): hark x merton stanza 1 maps 8,7,8,7 syllables with nothing unmapped
runTest('5. align() maps hark-a-herald-voice x merton stanza 1 (8,7,8,7) completely', function () {
  var aligned = HymnAlign.align(textById['hark-a-herald-voice'], tuneById['merton'], 0);
  assert.strictEqual(aligned.lines.length, 4);
  var counts = aligned.lines.map(function (l) { return l.slots.length; });
  assert.deepStrictEqual(counts, [8, 7, 8, 7]);
  aligned.lines.forEach(function (line) {
    line.slots.forEach(function (slot) {
      assert.ok(slot.syllable && typeof slot.syllable.text === 'string' && slot.syllable.text.length > 0);
      assert.ok(Array.isArray(slot.notes) && slot.notes.length >= 1);
      assert.ok(typeof slot.slotId === 'string');
    });
  });
});

// Test 6: Transposition shifts every pitch consistently and preserves event-list length === note count
runTest('6. Transposition shifts pitches consistently and preserves event-list length', function () {
  var text = textById['creator-of-the-stars-of-night'];
  var pairs = [
    { text: textById['hark-a-herald-voice'], tune: tuneById['merton'], shift: 2 },
    { text: textById['hark-a-herald-voice'], tune: tuneById['stuttgart'], shift: -2 },
    { text: text, tune: tuneById['old-hundredth'], shift: -2 },
    { text: text, tune: tuneById['conditor-alme-siderum'], shift: 3 }
  ];
  pairs.forEach(function (p) {
    var origEvents = HymnPlayer.buildEventList(p.text, p.tune, { stanzaIndices: [0], semitones: 0 });
    var transTune = HymnAbc.transposeTune(p.tune, p.shift);
    var transEvents = HymnPlayer.buildEventList(p.text, p.tune, { stanzaIndices: [0], semitones: p.shift });

    var rawNoteCount = 0;
    p.tune.lines.forEach(function (l) {
      l.events.forEach(function (ev) {
        if (ev.type === 'slot') { rawNoteCount += ev.notes.length; }
      });
    });

    assert.strictEqual(origEvents.events.length, rawNoteCount, 'Original event count matches note count');
    assert.strictEqual(transEvents.events.length, rawNoteCount, 'Transposed event count matches note count');
    assert.notStrictEqual(transTune.defaultKey, p.tune.defaultKey, 'Transposed key changed');

    for (var i = 0; i < origEvents.events.length; i++) {
      assert.strictEqual(
        transEvents.events[i].midi - origEvents.events[i].midi,
        p.shift,
        'Note ' + i + ' in ' + p.tune.id + ' shifted by ' + p.shift + ' semitones'
      );
    }
  });
});

// Test 7 (structural check in Node; full abcjs parser check is in test.html)
runTest('7a. Generated ABC headers and w: lines for all 4 valid pairings are well-formed', function () {
  var validPairs = [
    ['hark-a-herald-voice', 'merton'],
    ['hark-a-herald-voice', 'stuttgart'],
    ['creator-of-the-stars-of-night', 'conditor-alme-siderum'],
    ['creator-of-the-stars-of-night', 'old-hundredth']
  ];
  validPairs.forEach(function (pair) {
    var text = textById[pair[0]];
    var tune = tuneById[pair[1]];
    var stanzaIndices = text.stanzas.map(function (_, idx) { return idx; });
    var res = HymnAbc.buildAbc(text, tune, { stanzaIndices: stanzaIndices, semitones: 0 });
    assert.ok(res.abc.indexOf('X:1\n') === 0);
    assert.ok(res.abc.indexOf('K:' + tune.defaultKey) !== -1);
    assert.ok(res.abc.indexOf('w: ') !== -1);
    if (tune.kind === 'chant') {
      assert.ok(res.abc.indexOf('M:none') !== -1);
    }
  });
});

// Test 8: Build fails (non-zero exit) on a deliberately broken sample fixture
runTest('8. Build fails with non-zero exit and clear message on broken fixture', function () {
  var tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'hymn-broken-'));
  try {
    fs.mkdirSync(path.join(tmpDir, 'texts'));
    fs.mkdirSync(path.join(tmpDir, 'tunes'));
    fs.copyFileSync(
      path.join(ROOT, 'data/tunes/merton.json'),
      path.join(tmpDir, 'tunes/merton.json')
    );

    var brokenText = loadJson('data/texts/hark-a-herald-voice.json');
    brokenText.id = 'X';
    // Break stanza 3, line 2 (index 2, line index 1) to have 7 slots when metre expects 8?
    // Wait: hark stanza 3 line 2 expects 7; let's set metre [8,8,8,7] or break line 1 (expects 8 -> 7)
    // Better: set metre [8,8,8,7] and check stanza 3 line 2: 7 slots, metre expects 8!
    brokenText.metre = [8, 7, 8, 7];
    // Make stanza 3 line 2 (which is 7 slots) fail? Actually line 2 expects 7; let's make stanza 3 line 1 (expects 8) have 7, OR test exact message:
    // Let's set metre [8, 8, 8, 7] -> stanza 1..5 line 2 has 7 slots, metre expects 8, including stanza 3, line 2!
    brokenText.metre = [8, 8, 8, 7];
    fs.writeFileSync(
      path.join(tmpDir, 'texts/broken.json'),
      JSON.stringify(brokenText, null, 2),
      'utf8'
    );

    var proc = childProcess.spawnSync(
      process.execPath,
      [path.join(ROOT, 'tools/build-index.js'), '--data-dir', tmpDir],
      { encoding: 'utf8' }
    );
    assert.notStrictEqual(proc.status, 0, 'Build should exit non-zero on broken fixture');
    assert.ok(
      proc.stderr.indexOf('hymn X, stanza 3, line 2: 7 slots, metre expects 8') !== -1,
      'Expected exact error message in stderr, got:\n' + proc.stderr
    );
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

// Phase 2 test: experimental adaptation on hark x old-hundredth
runTest('Phase 2 (experimental): adapts hark-a-herald-voice x old-hundredth when allowAdaptation=true', function () {
  var adapted = HymnAlign.align(
    textById['hark-a-herald-voice'],
    tuneById['old-hundredth'],
    0,
    { allowAdaptation: true }
  );
  assert.strictEqual(adapted.adapted, true);
  assert.strictEqual(adapted.lines[0].adapted, false);
  assert.strictEqual(adapted.lines[1].adapted, true);
  assert.strictEqual(adapted.lines[2].adapted, false);
  assert.strictEqual(adapted.lines[3].adapted, true);
  assert.deepStrictEqual(
    adapted.lines.map(function (l) { return l.slots.length; }),
    [8, 7, 8, 7]
  );
});

console.log('\nSummary: ' + passed + ' passed, ' + failed + ' failed.');
console.log('Note: Run test.html in a browser (npm run dev -> /test.html) for Test 7 (abcjs zero-warning DOM parser check).');
if (failed > 0) {
  process.exit(1);
}
