(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory(require('./align.js'), require('./abc-builder.js'));
  } else {
    root.HymnPlayer = factory(root.HymnAlign, root.HymnAbc);
  }
}(typeof self !== 'undefined' ? self : this, function (HymnAlign, HymnAbc) {
  'use strict';

  function midiToFreq(midi) {
    return 440 * Math.pow(2, (midi - 69) / 12);
  }

  function buildEventList(text, tune, options) {
    options = options || {};
    var semitones = parseInt(options.semitones || 0, 10) || 0;
    var allowAdaptation = !!options.allowAdaptation;
    var activeTune = HymnAbc.transposeTune(tune, semitones);
    var tempo = Number(options.tempo) || activeTune.tempo || 96;
    var secPerUnit = 60 / tempo;
    var linePauseSec = typeof options.linePauseSec === 'number' ? options.linePauseSec : 0.35;
    var versePauseSec = typeof options.versePauseSec === 'number' ? options.versePauseSec : 0.7;

    var stanzaIndices = Array.isArray(options.stanzaIndices) && options.stanzaIndices.length > 0
      ? options.stanzaIndices
      : [0];

    var events = [];
    var currentTime = 0;

    for (var s = 0; s < stanzaIndices.length; s++) {
      var sIdx = stanzaIndices[s];
      var aligned = HymnAlign.align(text, activeTune, sIdx, { allowAdaptation: allowAdaptation });
      var noteGlobalIndex = 0;

      for (var l = 0; l < aligned.lines.length; l++) {
        var line = aligned.lines[l];
        var lastSlotIdx = line.slots.length - 1;

        for (var e = 0; e < line.events.length; e++) {
          var ev = line.events[e];
          if (ev.type === 'rest') {
            currentTime += ev.duration * secPerUnit;
          } else if (ev.type === 'slot') {
            for (var n = 0; n < ev.notes.length; n++) {
              var note = ev.notes[n];
              var dur = note.duration * secPerUnit;

              // Subtle broadening at chant line ends and on fermatas
              if (activeTune.kind === 'chant' && line.ritard) {
                if (ev.slotIndex === lastSlotIdx && n === ev.notes.length - 1) {
                  dur *= 1.35;
                } else if (ev.slotIndex === lastSlotIdx - 1) {
                  dur *= 1.12;
                }
              }
              if (note.fermata || (line.fermata && ev.slotIndex === lastSlotIdx && n === ev.notes.length - 1)) {
                dur *= 1.45;
              }

              events.push({
                type: 'note',
                stanzaIndex: sIdx,
                lineIndex: l,
                slotIndex: ev.slotIndex,
                noteInSlotIndex: n,
                noteGlobalIndex: noteGlobalIndex++,
                slotId: ev.slotId,
                syllableText: ev.syllable.text,
                pitch: note.pitch,
                midi: note.midi,
                freq: midiToFreq(note.midi),
                start: currentTime,
                duration: dur
              });
              currentTime += dur;
            }
          }
        }

        if (l < aligned.lines.length - 1 && linePauseSec > 0) {
          currentTime += linePauseSec;
        }
      }

      if (s < stanzaIndices.length - 1 && versePauseSec > 0) {
        currentTime += versePauseSec;
      }
    }

    return {
      events: events,
      totalDuration: currentTime,
      tempo: tempo,
      tune: activeTune
    };
  }

  function createPlayer(callbacks) {
    callbacks = callbacks || {};
    var ctx = null;
    var masterGain = null;
    var activeNodes = [];
    var rafId = null;
    var scheduleTimer = null;

    var state = {
      status: 'stopped', // 'stopped' | 'playing' | 'paused'
      events: [],
      totalDuration: 0,
      startOffset: 0,      // offset in event timeline (seconds)
      ctxStartTime: 0,     // AudioContext.currentTime corresponding to startOffset = 0
      nextScheduleIdx: 0,
      lastHighlightKey: '',
      voice: 'organ',      // 'organ' | 'flute' | 'sine'
      volume: 0.75
    };

    function ensureAudioContext() {
      if (!ctx) {
        var AudioCtx = (typeof window !== 'undefined') && (window.AudioContext || window.webkitAudioContext);
        if (!AudioCtx) {
          throw new Error('WebAudio API is not supported in this browser.');
        }
        ctx = new AudioCtx();
        masterGain = ctx.createGain();
        masterGain.gain.setValueAtTime(state.volume, ctx.currentTime);
        masterGain.connect(ctx.destination);
      }
      if (ctx.state === 'suspended') {
        ctx.resume();
      }
      return ctx;
    }

    function clearScheduledNodes() {
      for (var i = 0; i < activeNodes.length; i++) {
        try {
          activeNodes[i].stop();
        } catch (err) {
          // ignore already stopped
        }
        try {
          activeNodes[i].disconnect();
        } catch (err2) {
          // ignore
        }
      }
      activeNodes = [];
    }

    function scheduleVoiceNote(freq, startTime, duration) {
      if (!ctx || !masterGain) { return; }
      var voice = state.voice;
      var attack = 0.025;
      var release = Math.min(0.08, duration * 0.25);
      var sustainEnd = Math.max(startTime + attack, startTime + duration - release);
      var stopTime = startTime + duration + 0.02;

      var noteGain = ctx.createGain();
      noteGain.gain.setValueAtTime(0.0001, startTime);
      noteGain.gain.exponentialRampToValueAtTime(0.32, startTime + attack);
      noteGain.gain.setValueAtTime(0.28, sustainEnd);
      noteGain.gain.exponentialRampToValueAtTime(0.0001, stopTime);

      if (voice === 'organ') {
        var filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(2100, startTime);
        filter.Q.setValueAtTime(0.7, startTime);
        noteGain.connect(filter);
        filter.connect(masterGain);

        // Fundamental (8') + slight chorusing + 4' soft octave + 2 2/3' subtle twelfth
        var specs = [
          { type: 'sine', mult: 1, detune: -3, amp: 0.55 },
          { type: 'sine', mult: 1, detune: 3, amp: 0.55 },
          { type: 'triangle', mult: 2, detune: 0, amp: 0.22 },
          { type: 'sine', mult: 3, detune: 0, amp: 0.08 }
        ];
        for (var i = 0; i < specs.length; i++) {
          var osc = ctx.createOscillator();
          var g = ctx.createGain();
          osc.type = specs[i].type;
          osc.frequency.setValueAtTime(freq * specs[i].mult, startTime);
          osc.detune.setValueAtTime(specs[i].detune, startTime);
          g.gain.setValueAtTime(specs[i].amp, startTime);
          osc.connect(g);
          g.connect(noteGain);
          osc.start(startTime);
          osc.stop(stopTime + 0.02);
          activeNodes.push(osc);
        }
      } else if (voice === 'flute') {
        var fluteFilter = ctx.createBiquadFilter();
        fluteFilter.type = 'lowpass';
        fluteFilter.frequency.setValueAtTime(1800, startTime);
        noteGain.connect(fluteFilter);
        fluteFilter.connect(masterGain);

        var oscF1 = ctx.createOscillator();
        var gF1 = ctx.createGain();
        oscF1.type = 'sine';
        oscF1.frequency.setValueAtTime(freq, startTime);
        gF1.gain.setValueAtTime(0.82, startTime);
        oscF1.connect(gF1);
        gF1.connect(noteGain);
        oscF1.start(startTime);
        oscF1.stop(stopTime + 0.02);
        activeNodes.push(oscF1);

        var oscF2 = ctx.createOscillator();
        var gF2 = ctx.createGain();
        oscF2.type = 'triangle';
        oscF2.frequency.setValueAtTime(freq * 2, startTime);
        gF2.gain.setValueAtTime(0.12, startTime);
        oscF2.connect(gF2);
        gF2.connect(noteGain);
        oscF2.start(startTime);
        oscF2.stop(stopTime + 0.02);
        activeNodes.push(oscF2);
      } else {
        noteGain.connect(masterGain);
        var oscS = ctx.createOscillator();
        oscS.type = 'sine';
        oscS.frequency.setValueAtTime(freq, startTime);
        oscS.connect(noteGain);
        oscS.start(startTime);
        oscS.stop(stopTime + 0.02);
        activeNodes.push(oscS);
      }
    }

    function schedulerTick() {
      if (state.status !== 'playing' || !ctx) { return; }
      var lookahead = 0.25;
      var elapsed = ctx.currentTime - state.ctxStartTime;
      while (state.nextScheduleIdx < state.events.length) {
        var ev = state.events[state.nextScheduleIdx];
        if (ev.start > elapsed + lookahead) {
          break;
        }
        var audioStart = state.ctxStartTime + ev.start;
        if (audioStart >= ctx.currentTime - 0.03) {
          scheduleVoiceNote(ev.freq, Math.max(ctx.currentTime, audioStart), ev.duration);
        }
        state.nextScheduleIdx++;
      }
    }

    function visualLoop() {
      if (state.status !== 'playing' || !ctx) { return; }
      var elapsed = ctx.currentTime - state.ctxStartTime;
      if (elapsed >= state.totalDuration + 0.05) {
        stop();
        return;
      }

      var activeEv = null;
      for (var i = 0; i < state.events.length; i++) {
        var ev = state.events[i];
        if (elapsed >= ev.start && elapsed < ev.start + ev.duration) {
          activeEv = ev;
          break;
        }
      }

      var key = activeEv ? (activeEv.slotId + ':' + activeEv.noteGlobalIndex) : 'none';
      if (key !== state.lastHighlightKey) {
        state.lastHighlightKey = key;
        if (typeof callbacks.onEvent === 'function') {
          callbacks.onEvent(activeEv);
        }
      }

      rafId = requestAnimationFrame(visualLoop);
    }

    function emitState() {
      if (typeof callbacks.onStateChange === 'function') {
        callbacks.onStateChange(state.status);
      }
    }

    function load(timeline) {
      state.events = timeline.events || [];
      state.totalDuration = timeline.totalDuration || 0;
    }

    function startAtOffset(offsetSec) {
      ensureAudioContext();
      clearScheduledNodes();
      if (scheduleTimer) { clearInterval(scheduleTimer); scheduleTimer = null; }
      if (rafId) { cancelAnimationFrame(rafId); rafId = null; }

      state.startOffset = Math.max(0, offsetSec || 0);
      state.ctxStartTime = ctx.currentTime - state.startOffset;
      state.nextScheduleIdx = 0;
      while (
        state.nextScheduleIdx < state.events.length &&
        state.events[state.nextScheduleIdx].start < state.startOffset - 0.02
      ) {
        state.nextScheduleIdx++;
      }
      state.lastHighlightKey = '';
      state.status = 'playing';
      emitState();
      schedulerTick();
      scheduleTimer = setInterval(schedulerTick, 60);
      rafId = requestAnimationFrame(visualLoop);
    }

    function play(timeline, fromSlotId) {
      if (timeline) {
        load(timeline);
      }
      if (fromSlotId) {
        for (var i = 0; i < state.events.length; i++) {
          if (state.events[i].slotId === fromSlotId) {
            startAtOffset(state.events[i].start);
            return;
          }
        }
      }
      if (state.status === 'paused') {
        startAtOffset(state.startOffset);
      } else {
        startAtOffset(0);
      }
    }

    function pause() {
      if (state.status !== 'playing' || !ctx) { return; }
      state.startOffset = Math.max(0, ctx.currentTime - state.ctxStartTime);
      clearScheduledNodes();
      if (scheduleTimer) { clearInterval(scheduleTimer); scheduleTimer = null; }
      if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
      state.status = 'paused';
      emitState();
    }

    function stop() {
      clearScheduledNodes();
      if (scheduleTimer) { clearInterval(scheduleTimer); scheduleTimer = null; }
      if (rafId) { cancelAnimationFrame(rafId); rafId = null; }
      state.startOffset = 0;
      state.nextScheduleIdx = 0;
      state.lastHighlightKey = '';
      state.status = 'stopped';
      if (typeof callbacks.onEvent === 'function') {
        callbacks.onEvent(null);
      }
      emitState();
    }

    function setVoice(voice) {
      state.voice = voice || 'organ';
    }

    function setVolume(vol) {
      var v = Math.max(0, Math.min(1, Number(vol)));
      state.volume = isNaN(v) ? 0.75 : v;
      if (masterGain && ctx) {
        masterGain.gain.setTargetAtTime(state.volume, ctx.currentTime, 0.02);
      }
    }

    function getStatus() {
      return state.status;
    }

    function getCurrentSlotId() {
      if (state.status === 'stopped' || !ctx) { return null; }
      var elapsed = state.status === 'playing'
        ? (ctx.currentTime - state.ctxStartTime)
        : state.startOffset;
      for (var i = 0; i < state.events.length; i++) {
        var ev = state.events[i];
        if (elapsed >= ev.start && elapsed < ev.start + ev.duration) {
          return ev.slotId;
        }
      }
      return null;
    }

    return {
      load: load,
      play: play,
      pause: pause,
      stop: stop,
      setVoice: setVoice,
      setVolume: setVolume,
      getStatus: getStatus,
      getCurrentSlotId: getCurrentSlotId
    };
  }

  return {
    midiToFreq: midiToFreq,
    buildEventList: buildEventList,
    createPlayer: createPlayer
  };
}));
