(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.HymnAlign = factory();
  }
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  var PITCH_RE = /^[A-G](?:#|b)?[0-9]$/;

  function cloneDeep(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  function parseLine(lineStr) {
    if (typeof lineStr !== 'string') {
      return [];
    }
    var trimmed = lineStr.trim();
    if (!trimmed) {
      return [];
    }
    var words = trimmed.split(/\s+/);
    var tokens = [];
    var w, p, parts, part;
    for (w = 0; w < words.length; w++) {
      parts = words[w].split('-');
      for (p = 0; p < parts.length; p++) {
        part = parts[p];
        if (part === '') {
          continue;
        }
        tokens.push({
          text: part,
          continues: p < parts.length - 1
        });
      }
    }
    return tokens;
  }

  function parseText(input) {
    if (typeof input === 'string') {
      return parseLine(input);
    }
    if (Array.isArray(input)) {
      var lines = [];
      for (var i = 0; i < input.length; i++) {
        lines.push(parseLine(input[i]));
      }
      return lines;
    }
    if (input && Array.isArray(input.stanzas)) {
      var stanzas = [];
      for (var s = 0; s < input.stanzas.length; s++) {
        stanzas.push(parseText(input.stanzas[s]));
      }
      return {
        id: input.id,
        title: input.title,
        metre: input.metre ? input.metre.slice() : [],
        stanzas: stanzas
      };
    }
    return [];
  }

  function metresEqual(a, b) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) {
      return false;
    }
    for (var i = 0; i < a.length; i++) {
      if (a[i] !== b[i]) {
        return false;
      }
    }
    return true;
  }

  function validateText(text) {
    var errors = [];
    if (!text || typeof text !== 'object') {
      return ['Text object is missing'];
    }
    var id = text.id || '(unknown)';
    if (!text.id) { errors.push('text missing id'); }
    if (!text.title) { errors.push('hymn ' + id + ': missing title'); }
    if (!Array.isArray(text.metre) || text.metre.length === 0) {
      errors.push('hymn ' + id + ': missing or empty metre array');
      return errors;
    }
    if (!Array.isArray(text.stanzas) || text.stanzas.length === 0) {
      errors.push('hymn ' + id + ': missing stanzas');
      return errors;
    }
    for (var s = 0; s < text.stanzas.length; s++) {
      var stanza = text.stanzas[s];
      if (!Array.isArray(stanza)) {
        errors.push('hymn ' + id + ', stanza ' + (s + 1) + ': stanza must be an array of lines');
        continue;
      }
      if (stanza.length !== text.metre.length) {
        errors.push(
          'hymn ' + id + ', stanza ' + (s + 1) + ': ' + stanza.length +
          ' lines, metre expects ' + text.metre.length
        );
        continue;
      }
      for (var l = 0; l < stanza.length; l++) {
        var tokens = parseLine(stanza[l]);
        var expected = text.metre[l];
        if (tokens.length !== expected) {
          errors.push(
            'hymn ' + id + ', stanza ' + (s + 1) + ', line ' + (l + 1) + ': ' +
            tokens.length + ' slots, metre expects ' + expected
          );
        }
      }
    }
    return errors;
  }

  function countLineSlots(tuneLine) {
    if (!tuneLine || !Array.isArray(tuneLine.events)) {
      return 0;
    }
    var count = 0;
    for (var i = 0; i < tuneLine.events.length; i++) {
      if (tuneLine.events[i].type === 'slot') {
        count++;
      }
    }
    return count;
  }

  function validateTune(tune) {
    var errors = [];
    if (!tune || typeof tune !== 'object') {
      return ['Tune object is missing'];
    }
    var id = tune.id || '(unknown)';
    if (!tune.id) { errors.push('tune missing id'); }
    if (!tune.name) { errors.push('tune ' + id + ': missing name'); }
    if (!Array.isArray(tune.metre) || tune.metre.length === 0) {
      errors.push('tune ' + id + ': missing or empty metre array');
      return errors;
    }
    if (!Array.isArray(tune.lines) || tune.lines.length !== tune.metre.length) {
      errors.push(
        'tune ' + id + ': has ' + (Array.isArray(tune.lines) ? tune.lines.length : 0) +
        ' lines, metre expects ' + tune.metre.length
      );
      return errors;
    }
    for (var l = 0; l < tune.lines.length; l++) {
      var line = tune.lines[l];
      var slotCount = countLineSlots(line);
      if (slotCount !== tune.metre[l]) {
        errors.push(
          'tune ' + id + ', line ' + (l + 1) + ': ' + slotCount +
          ' slots, metre expects ' + tune.metre[l]
        );
      }
      if (Array.isArray(line.events)) {
        for (var e = 0; e < line.events.length; e++) {
          var ev = line.events[e];
          if (ev.type === 'slot') {
            if (!Array.isArray(ev.notes) || ev.notes.length === 0) {
              errors.push('tune ' + id + ', line ' + (l + 1) + ', event ' + (e + 1) + ': slot must have >= 1 note');
            } else {
              for (var n = 0; n < ev.notes.length; n++) {
                var note = ev.notes[n];
                if (!note.pitch || !PITCH_RE.test(note.pitch)) {
                  errors.push('tune ' + id + ', line ' + (l + 1) + ': invalid pitch "' + note.pitch + '"');
                }
                if (typeof note.duration !== 'number' || note.duration <= 0) {
                  errors.push('tune ' + id + ', line ' + (l + 1) + ': invalid note duration');
                }
              }
            }
          }
        }
      }
    }
    return errors;
  }

  function footRank(textFoot, tuneFoot) {
    if (tuneFoot === textFoot) {
      return 0;
    }
    if (tuneFoot === 'free') {
      return 1;
    }
    return 2;
  }

  function canAdaptLineCount(textLineCount, tuneLine) {
    var slotEvents = [];
    for (var i = 0; i < tuneLine.events.length; i++) {
      if (tuneLine.events[i].type === 'slot') {
        slotEvents.push(tuneLine.events[i]);
      }
    }
    if (textLineCount === slotEvents.length) {
      return true;
    }
    if (textLineCount < slotEvents.length) {
      var cloned = cloneDeep(tuneLine.events);
      return !!tryMergeEvents(cloned, slotEvents.length - textLineCount);
    }
    var clonedSplit = cloneDeep(tuneLine.events);
    return !!trySplitEvents(clonedSplit, textLineCount - slotEvents.length);
  }

  function canAdaptTuneToText(text, tune) {
    if (!Array.isArray(text.metre) || !Array.isArray(tune.lines)) {
      return false;
    }
    if (text.metre.length !== tune.lines.length) {
      return false;
    }
    for (var l = 0; l < text.metre.length; l++) {
      if (!canAdaptLineCount(text.metre[l], tune.lines[l])) {
        return false;
      }
    }
    return true;
  }

  function compatibleTunes(text, tunes, options) {
    options = options || {};
    var includeAdaptable = !!options.includeAdaptable;
    if (!text || !Array.isArray(tunes)) {
      return [];
    }
    var list = [];
    for (var i = 0; i < tunes.length; i++) {
      var tune = tunes[i];
      var exact = metresEqual(text.metre, tune.metre);
      if (exact) {
        list.push(tune);
      } else if (includeAdaptable && canAdaptTuneToText(text, tune)) {
        list.push(tune);
      }
    }
    list.sort(function (a, b) {
      var aDef = a.id === text.defaultTune ? 0 : 1;
      var bDef = b.id === text.defaultTune ? 0 : 1;
      if (aDef !== bDef) {
        return aDef - bDef;
      }
      var aExact = metresEqual(text.metre, a.metre) ? 0 : 1;
      var bExact = metresEqual(text.metre, b.metre) ? 0 : 1;
      if (aExact !== bExact) {
        return aExact - bExact;
      }
      var aFoot = footRank(text.foot, a.foot);
      var bFoot = footRank(text.foot, b.foot);
      if (aFoot !== bFoot) {
        return aFoot - bFoot;
      }
      var aName = (a.name || a.id || '').toLowerCase();
      var bName = (b.name || b.id || '').toLowerCase();
      if (aName < bName) { return -1; }
      if (aName > bName) { return 1; }
      return 0;
    });
    return list;
  }

  function tryMergeEvents(events, mergesNeeded) {
    var remaining = mergesNeeded;
    var pass;
    for (pass = 0; pass < 2 && remaining > 0; pass++) {
      var i = 0;
      while (i < events.length && remaining > 0) {
        if (events[i].type !== 'slot') {
          i++;
          continue;
        }
        // Find next slot event (skip non-bar, or allow merging within same measure/adjacent slots)
        var nextIdx = -1;
        var hasBarBetween = false;
        for (var j = i + 1; j < events.length; j++) {
          if (events[j].type === 'bar') {
            hasBarBetween = true;
            break;
          }
          if (events[j].type === 'slot') {
            nextIdx = j;
            break;
          }
        }
        if (nextIdx !== -1 && !hasBarBetween) {
          var s1 = events[i];
          var s2 = events[nextIdx];
          var bothMarked = !!(s1.mergeable && s2.mergeable);
          var oneMarked = !!(s1.mergeable || s2.mergeable);
          if ((pass === 0 && bothMarked) || (pass === 1 && oneMarked)) {
            s1.notes = s1.notes.concat(s2.notes);
            s1.merged = true;
            events.splice(nextIdx, 1);
            remaining--;
            continue;
          }
        }
        i++;
      }
    }
    return remaining === 0 ? events : null;
  }

  function trySplitEvents(events, splitsNeeded) {
    var remaining = splitsNeeded;
    var i = 0;
    while (i < events.length && remaining > 0) {
      var ev = events[i];
      if (ev.type === 'slot' && ev.splittable) {
        if (ev.notes.length > 1) {
          var secondNotes = ev.notes.splice(1);
          var newSlotA = {
            type: 'slot',
            notes: secondNotes,
            split: true
          };
          ev.split = true;
          events.splice(i + 1, 0, newSlotA);
          remaining--;
          continue;
        } else if (ev.notes.length === 1 && ev.notes[0].duration >= 2) {
          var origNote = ev.notes[0];
          var halfDur = origNote.duration / 2;
          var note1 = cloneDeep(origNote);
          var note2 = cloneDeep(origNote);
          note1.duration = halfDur;
          delete note1.fermata;
          note2.duration = halfDur;
          ev.notes = [note1];
          ev.split = true;
          events.splice(i + 1, 0, {
            type: 'slot',
            notes: [note2],
            split: true
          });
          remaining--;
          continue;
        }
      }
      i++;
    }
    return remaining === 0 ? events : null;
  }

  function align(text, tune, stanzaIndex, options) {
    options = options || {};
    var allowAdaptation = !!options.allowAdaptation;

    if (!text || !Array.isArray(text.stanzas)) {
      throw new Error('Invalid text object');
    }
    if (!tune || !Array.isArray(tune.lines)) {
      throw new Error('Invalid tune object');
    }
    if (stanzaIndex < 0 || stanzaIndex >= text.stanzas.length) {
      throw new Error('Stanza index out of range: ' + stanzaIndex);
    }

    var stanza = text.stanzas[stanzaIndex];
    if (stanza.length !== tune.lines.length) {
      throw new Error(
        'Line count mismatch for ' + text.id + ' × ' + tune.id +
        ': text has ' + stanza.length + ' lines, tune has ' + tune.lines.length + ' lines'
      );
    }

    var alignedLines = [];
    var anyAdapted = false;

    for (var l = 0; l < stanza.length; l++) {
      var syllables = parseLine(stanza[l]);
      var tuneLine = tune.lines[l];
      var events = cloneDeep(tuneLine.events || []);
      var slotCount = 0;
      for (var e = 0; e < events.length; e++) {
        if (events[e].type === 'slot') {
          slotCount++;
        }
      }

      var lineAdapted = false;
      var adaptationNote = null;

      if (syllables.length !== slotCount) {
        if (!allowAdaptation) {
          throw new Error(
            'Alignment mismatch for ' + text.id + ' × ' + tune.id +
            ', stanza ' + (stanzaIndex + 1) + ', line ' + (l + 1) + ': ' +
            syllables.length + ' slots in text, tune expects ' + slotCount
          );
        }
        if (syllables.length < slotCount) {
          var diffMerge = slotCount - syllables.length;
          var merged = tryMergeEvents(events, diffMerge);
          if (!merged) {
            throw new Error(
              'Adaptation failed for ' + text.id + ' × ' + tune.id +
              ', stanza ' + (stanzaIndex + 1) + ', line ' + (l + 1) + ': ' +
              'cannot merge ' + diffMerge + ' slot(s) (' + syllables.length + ' vs ' + slotCount + ')'
            );
          }
          events = merged;
          lineAdapted = true;
          anyAdapted = true;
          adaptationNote = 'Merged ' + diffMerge + ' slot(s) into melisma';
        } else {
          var diffSplit = syllables.length - slotCount;
          var splitRes = trySplitEvents(events, diffSplit);
          if (!splitRes) {
            throw new Error(
              'Adaptation failed for ' + text.id + ' × ' + tune.id +
              ', stanza ' + (stanzaIndex + 1) + ', line ' + (l + 1) + ': ' +
              'cannot split ' + diffSplit + ' slot(s) (' + syllables.length + ' vs ' + slotCount + ')'
            );
          }
          events = splitRes;
          lineAdapted = true;
          anyAdapted = true;
          adaptationNote = 'Split ' + diffSplit + ' long note(s)';
        }
      }

      var alignedSlots = [];
      var slotIdx = 0;
      for (var evIdx = 0; evIdx < events.length; evIdx++) {
        var ev = events[evIdx];
        if (ev.type === 'slot') {
          var syl = syllables[slotIdx];
          ev.slotId = 's' + stanzaIndex + '-l' + l + '-k' + slotIdx;
          ev.stanzaIndex = stanzaIndex;
          ev.lineIndex = l;
          ev.slotIndex = slotIdx;
          ev.syllable = syl;
          alignedSlots.push(ev);
          slotIdx++;
        }
      }

      alignedLines.push({
        lineIndex: l,
        adapted: lineAdapted,
        adaptationNote: adaptationNote,
        ritard: !!tuneLine.ritard,
        fermata: !!tuneLine.fermata,
        syllableCount: syllables.length,
        slotCount: alignedSlots.length,
        events: events,
        slots: alignedSlots
      });
    }

    return {
      textId: text.id,
      tuneId: tune.id,
      stanzaIndex: stanzaIndex,
      adapted: anyAdapted,
      lines: alignedLines
    };
  }

  function tryAlign(text, tune, stanzaIndex, options) {
    try {
      return {
        ok: true,
        aligned: align(text, tune, stanzaIndex, options)
      };
    } catch (err) {
      return {
        ok: false,
        error: err && err.message ? err.message : String(err)
      };
    }
  }

  return {
    parseLine: parseLine,
    parseText: parseText,
    metresEqual: metresEqual,
    validateText: validateText,
    validateTune: validateTune,
    compatibleTunes: compatibleTunes,
    align: align,
    tryAlign: tryAlign
  };
}));
