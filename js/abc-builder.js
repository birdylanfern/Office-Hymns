(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./align.js'));
  } else {
    root.HymnAbc = factory(root.HymnAlign);
  }
}(typeof self !== 'undefined' ? self : this, function (HymnAlign) {
  'use strict';

  var LETTERS = ['C', 'D', 'E', 'F', 'G', 'A', 'B'];
  var NATURAL_SEMI = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  var LETTER_FIFTHS = { F: -1, C: 0, G: 1, D: 2, A: 3, E: 4, B: 5 };
  var SHARP_ORDER = ['F', 'C', 'G', 'D', 'A', 'E', 'B'];
  var FLAT_ORDER = ['B', 'E', 'A', 'D', 'G', 'C', 'F'];

  var MODE_FIFTH_OFFSET = {
    maj: 0,
    min: -3,
    phr: -4,
    dor: -2,
    mix: -1
  };

  var MODE_LABELS = {
    maj: 'major',
    min: 'minor',
    phr: 'Phrygian',
    dor: 'Dorian',
    mix: 'Mixolydian'
  };

  // Canonical key spellings per pitch class (0..11) for practical hymnody
  var CHROMATIC_MAJOR_TONICS = [
    { letter: 'C', acc: 0 },
    { letter: 'D', acc: -1 },
    { letter: 'D', acc: 0 },
    { letter: 'E', acc: -1 },
    { letter: 'E', acc: 0 },
    { letter: 'F', acc: 0 },
    { letter: 'F', acc: 1 },
    { letter: 'G', acc: 0 },
    { letter: 'A', acc: -1 },
    { letter: 'A', acc: 0 },
    { letter: 'B', acc: -1 },
    { letter: 'B', acc: 0 }
  ];

  function cloneDeep(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function mod(n, m) {
    return ((n % m) + m) % m;
  }

  function parsePitch(pitchStr) {
    var m = /^([A-G])(#|b|##|bb)?([0-9])$/.exec(String(pitchStr).trim());
    if (!m) {
      throw new Error('Invalid pitch string: ' + pitchStr);
    }
    var letter = m[1];
    var accStr = m[2] || '';
    var octave = parseInt(m[3], 10);
    var acc = 0;
    if (accStr === '#') { acc = 1; }
    else if (accStr === '##') { acc = 2; }
    else if (accStr === 'b') { acc = -1; }
    else if (accStr === 'bb') { acc = -2; }
    var letterIndex = LETTERS.indexOf(letter);
    var midi = (octave + 1) * 12 + NATURAL_SEMI[letter] + acc;
    return {
      letter: letter,
      letterIndex: letterIndex,
      acc: acc,
      octave: octave,
      midi: midi
    };
  }

  function formatPitch(letter, acc, octave) {
    var accStr = '';
    if (acc === 1) { accStr = '#'; }
    else if (acc === 2) { accStr = '##'; }
    else if (acc === -1) { accStr = 'b'; }
    else if (acc === -2) { accStr = 'bb'; }
    return letter + accStr + String(octave);
  }

  function parseKey(keyStr) {
    var raw = String(keyStr || 'C').trim();
    var m = /^([A-G])(#|b)?\s*(maj|major|min|minor|m|phr|phrygian|dor|dorian|mix|mixolydian)?$/i.exec(raw);
    if (!m) {
      return parseKey('C');
    }
    var letter = m[1].toUpperCase();
    var accStr = m[2] || '';
    var modeRaw = (m[3] || '').toLowerCase();
    var mode = 'maj';
    if (modeRaw === 'm' || modeRaw === 'min' || modeRaw === 'minor') { mode = 'min'; }
    else if (modeRaw === 'phr' || modeRaw === 'phrygian') { mode = 'phr'; }
    else if (modeRaw === 'dor' || modeRaw === 'dorian') { mode = 'dor'; }
    else if (modeRaw === 'mix' || modeRaw === 'mixolydian') { mode = 'mix'; }

    var acc = accStr === '#' ? 1 : (accStr === 'b' ? -1 : 0);
    var tonicPc = mod(NATURAL_SEMI[letter] + acc, 12);
    var abcKey = letter + accStr + (mode === 'maj' ? '' : mode);
    var label = letter + (acc === 1 ? '♯' : (acc === -1 ? '♭' : '')) + ' ' + MODE_LABELS[mode];
    return {
      tonicLetter: letter,
      tonicLetterIndex: LETTERS.indexOf(letter),
      tonicAcc: acc,
      tonicPc: tonicPc,
      mode: mode,
      abcKey: abcKey,
      label: label
    };
  }

  function chooseTargetKey(parsedSrcKey, semitones) {
    var targetPc = mod(parsedSrcKey.tonicPc + semitones, 12);
    var mode = parsedSrcKey.mode;
    var modeOffset = MODE_FIFTH_OFFSET[mode] || 0;

    // Candidate spellings for targetPc
    var base = CHROMATIC_MAJOR_TONICS[targetPc];
    var candidates = [base];
    // For F#/Gb or C#/Db or G#/Ab, check enharmonic spelling to minimize key-sig accidentals
    if (base.acc === 1) {
      var nextLetter = LETTERS[mod(LETTERS.indexOf(base.letter) + 1, 7)];
      if (mod(NATURAL_SEMI[nextLetter] - 1, 12) === targetPc) {
        candidates.push({ letter: nextLetter, acc: -1 });
      }
    } else if (base.acc === -1) {
      var prevLetter = LETTERS[mod(LETTERS.indexOf(base.letter) - 1, 7)];
      if (mod(NATURAL_SEMI[prevLetter] + 1, 12) === targetPc) {
        candidates.push({ letter: prevLetter, acc: 1 });
      }
    }

    var best = candidates[0];
    var bestScore = 99;
    for (var i = 0; i < candidates.length; i++) {
      var c = candidates[i];
      var tonicFifths = LETTER_FIFTHS[c.letter] + c.acc * 7;
      var sigFifths = tonicFifths + modeOffset;
      var score = Math.abs(sigFifths);
      if (score < bestScore) {
        bestScore = score;
        best = c;
      }
    }

    var accStr = best.acc === 1 ? '#' : (best.acc === -1 ? 'b' : '');
    return parseKey(best.letter + accStr + (mode === 'maj' ? '' : mode));
  }

  function getKeySignatureAccidentals(parsedKey) {
    var map = { C: 0, D: 0, E: 0, F: 0, G: 0, A: 0, B: 0 };
    var tonicFifths = LETTER_FIFTHS[parsedKey.tonicLetter] + parsedKey.tonicAcc * 7;
    var fifths = tonicFifths + (MODE_FIFTH_OFFSET[parsedKey.mode] || 0);
    var i;
    if (fifths > 0) {
      for (i = 0; i < fifths && i < 7; i++) {
        map[SHARP_ORDER[i]] = 1;
      }
    } else if (fifths < 0) {
      for (i = 0; i < -fifths && i < 7; i++) {
        map[FLAT_ORDER[i]] = -1;
      }
    }
    return map;
  }

  function computeDiatonicStepShift(srcKey, dstKey, semitones) {
    // Anchor srcTonic at octave 4 and choose dstTonic octave closest to srcTonicMidi + semitones
    var srcMidi = 5 * 12 + srcKey.tonicPc;
    var targetMidi = srcMidi + semitones;
    var bestOctave = 4;
    var bestDiff = 999;
    for (var oct = 3; oct <= 6; oct++) {
      var candMidi = (oct + 1) * 12 + NATURAL_SEMI[dstKey.tonicLetter] + dstKey.tonicAcc;
      var diff = Math.abs(candMidi - targetMidi);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestOctave = oct;
      }
    }
    var srcTotalStep = 4 * 7 + srcKey.tonicLetterIndex;
    var dstTotalStep = bestOctave * 7 + dstKey.tonicLetterIndex;
    return dstTotalStep - srcTotalStep;
  }

  function transposeTune(tune, semitones) {
    var shift = parseInt(semitones || 0, 10) || 0;
    var cloned = cloneDeep(tune);
    var srcKey = parseKey(tune.defaultKey || 'C');
    var dstKey = shift === 0 ? srcKey : chooseTargetKey(srcKey, shift);
    var stepShift = shift === 0 ? 0 : computeDiatonicStepShift(srcKey, dstKey, shift);

    cloned.defaultKey = dstKey.abcKey;
    cloned.keyLabel = dstKey.label;
    cloned.transpositionSemitones = shift;

    for (var l = 0; l < cloned.lines.length; l++) {
      var events = cloned.lines[l].events || [];
      for (var e = 0; e < events.length; e++) {
        var ev = events[e];
        if (ev.type !== 'slot') { continue; }
        for (var n = 0; n < ev.notes.length; n++) {
          var note = ev.notes[n];
          var p = parsePitch(note.pitch);
          if (shift === 0) {
            note.midi = p.midi;
          } else {
            var newMidi = p.midi + shift;
            var totalStep = p.octave * 7 + p.letterIndex + stepShift;
            var newOctave = Math.floor(totalStep / 7);
            var newLetterIndex = mod(totalStep, 7);
            var newLetter = LETTERS[newLetterIndex];
            var naturalMidi = (newOctave + 1) * 12 + NATURAL_SEMI[newLetter];
            var newAcc = newMidi - naturalMidi;
            note.pitch = formatPitch(newLetter, newAcc, newOctave);
            note.midi = newMidi;
          }
        }
      }
    }
    return cloned;
  }

  function getAvailableKeys(defaultKeyStr, minSemi, maxSemi) {
    var low = typeof minSemi === 'number' ? minSemi : -5;
    var high = typeof maxSemi === 'number' ? maxSemi : 6;
    var srcKey = parseKey(defaultKeyStr || 'C');
    var items = [];
    for (var s = low; s <= high; s++) {
      var k = s === 0 ? srcKey : chooseTargetKey(srcKey, s);
      items.push({
        semitones: s,
        abcKey: k.abcKey,
        label: k.label,
        isDefault: s === 0
      });
    }
    return items;
  }

  function noteToAbcPitch(pitchStr, measureState, keySigAcc) {
    var p = parsePitch(pitchStr);
    var expectedAcc = measureState[p.letter] !== undefined ? measureState[p.letter] : keySigAcc[p.letter];
    var prefix = '';
    if (p.acc !== expectedAcc) {
      if (p.acc === 1) { prefix = '^'; }
      else if (p.acc === 2) { prefix = '^^'; }
      else if (p.acc === -1) { prefix = '_'; }
      else if (p.acc === -2) { prefix = '__'; }
      else if (p.acc === 0) { prefix = '='; }
      measureState[p.letter] = p.acc;
    }

    var base;
    if (p.octave <= 4) {
      base = p.letter;
      for (var d = p.octave; d < 4; d++) {
        base += ',';
      }
    } else {
      base = p.letter.toLowerCase();
      for (var u = 5; u < p.octave; u++) {
        base += "'";
      }
    }
    return prefix + base;
  }

  function durationToAbc(duration) {
    if (duration === 1) { return ''; }
    if (duration === 2) { return '2'; }
    if (duration === 3) { return '3'; }
    if (duration === 4) { return '4'; }
    if (duration === 0.5) { return '/2'; }
    if (duration === 1.5) { return '3/2'; }
    if (duration === 0.25) { return '/4'; }
    // General rational approximation in 1/4ths
    var num = Math.round(duration * 4);
    var den = 4;
    while (num % 2 === 0 && den % 2 === 0) {
      num /= 2;
      den /= 2;
    }
    if (den === 1) { return num === 1 ? '' : String(num); }
    return (num === 1 ? '' : String(num)) + '/' + String(den);
  }

  function buildAbc(text, tune, options) {
    options = options || {};
    var semitones = parseInt(options.semitones || 0, 10) || 0;
    var allowAdaptation = !!options.allowAdaptation;
    var showVerseNumbers = options.showVerseNumbers !== false;

    var activeTune = transposeTune(tune, semitones);
    var parsedKey = parseKey(activeTune.defaultKey || 'C');
    var keySigAcc = getKeySignatureAccidentals(parsedKey);

    var stanzaIndices = Array.isArray(options.stanzaIndices) && options.stanzaIndices.length > 0
      ? options.stanzaIndices
      : [0];

    var alignedStanzas = [];
    for (var s = 0; s < stanzaIndices.length; s++) {
      alignedStanzas.push(
        HymnAlign.align(text, activeTune, stanzaIndices[s], { allowAdaptation: allowAdaptation })
      );
    }

    var abcLines = [];
    abcLines.push('X:1');
    abcLines.push('T:' + (text.title || activeTune.name));
    abcLines.push('C:' + (activeTune.name + (activeTune.composer ? ' — ' + activeTune.composer : '')));
    abcLines.push('M:' + (activeTune.timeSignature || 'none'));
    abcLines.push('L:' + (activeTune.unitNoteLength || '1/4'));
    abcLines.push('K:' + parsedKey.abcKey);

    var lineCount = alignedStanzas[0].lines.length;
    var measureState = {};
    var noteCounter = 0;

    for (var l = 0; l < lineCount; l++) {
      var refLine = alignedStanzas[0].lines[l];
      var musicTokens = [];

      for (var e = 0; e < refLine.events.length; e++) {
        var ev = refLine.events[e];
        if (ev.type === 'bar') {
          musicTokens.push(ev.style || '|');
          measureState = {};
        } else if (ev.type === 'rest') {
          musicTokens.push('z' + durationToAbc(ev.duration));
        } else if (ev.type === 'slot') {
          var notes = ev.notes;
          if (notes.length > 1) {
            var neumeStr = '(';
            for (var n = 0; n < notes.length; n++) {
              var nObj = notes[n];
              var fPrefix = nObj.fermata ? '!fermata!' : '';
              neumeStr += fPrefix + noteToAbcPitch(nObj.pitch, measureState, keySigAcc) + durationToAbc(nObj.duration);
              noteCounter++;
            }
            neumeStr += ')';
            musicTokens.push(neumeStr);
          } else {
            var single = notes[0];
            var singleFermata = single.fermata ? '!fermata!' : '';
            musicTokens.push(
              singleFermata + noteToAbcPitch(single.pitch, measureState, keySigAcc) + durationToAbc(single.duration)
            );
            noteCounter++;
          }
        }
      }

      abcLines.push(musicTokens.join(' '));

      for (var st = 0; st < alignedStanzas.length; st++) {
        var sIdx = stanzaIndices[st];
        var alignedLine = alignedStanzas[st].lines[l];
        var lyricTokens = [];
        for (var k = 0; k < alignedLine.slots.length; k++) {
          var slot = alignedLine.slots[k];
          var syl = slot.syllable;
          var tokenText = syl.text;
          if (showVerseNumbers && l === 0 && k === 0) {
            tokenText = (sIdx + 1) + '.~' + tokenText;
          }
          if (syl.continues) {
            tokenText = tokenText + '-';
          }
          lyricTokens.push(tokenText);
          for (var extra = 1; extra < slot.notes.length; extra++) {
            lyricTokens.push('_');
          }
        }
        abcLines.push('w: ' + lyricTokens.join(' '));
      }
    }

    return {
      abc: abcLines.join('\n'),
      key: parsedKey,
      tune: activeTune,
      noteCount: noteCounter,
      alignedStanzas: alignedStanzas
    };
  }

  return {
    parsePitch: parsePitch,
    parseKey: parseKey,
    transposeTune: transposeTune,
    getAvailableKeys: getAvailableKeys,
    getKeySignatureAccidentals: getKeySignatureAccidentals,
    buildAbc: buildAbc
  };
}));
