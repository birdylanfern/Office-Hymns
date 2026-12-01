(function () {
  'use strict';

  var appEl = document.getElementById('app');
  var themeToggleBtn = document.getElementById('theme-toggle');

  var catalog = {
    loaded: false,
    error: null,
    texts: [],
    tunes: [],
    textMap: {},
    tuneMap: {}
  };

  var viewState = {
    search: '',
    metreFilter: 'all',
    textId: null,
    tuneId: null,
    semitones: 0,
    verseMode: 'all',     // 'all' | 'single'
    activeVerse: 0,       // 0-based index when verseMode === 'single'
    playScope: 'all',     // 'all' | 'this'
    voice: 'organ',
    tempo: null,          // null means use tune.tempo
    volume: 0.75,
    linePause: true,
    allowAdaptation: false
  };

  var currentRender = {
    visualObj: null,
    noteElements: [],
    abcText: '',
    alignedStanzas: [],
    activeTune: null,
    timeline: null
  };

  var player = window.HymnPlayer.createPlayer({
    onEvent: handlePlayerEvent,
    onStateChange: handlePlayerStateChange
  });

  function escHtml(str) {
    return String(str == null ? '' : str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function formatMetre(metreArr) {
    return Array.isArray(metreArr) ? metreArr.join('.') : '';
  }

  function capitalize(s) {
    if (!s) { return ''; }
    return s.charAt(0).toUpperCase() + s.slice(1);
  }

  function updateThemeButton() {
    var isDark = document.documentElement.classList.contains('dark');
    themeToggleBtn.textContent = isDark ? 'Light mode' : 'Dark mode';
    themeToggleBtn.setAttribute('aria-pressed', isDark ? 'true' : 'false');
  }

  themeToggleBtn.addEventListener('click', function () {
    var isDark = document.documentElement.classList.toggle('dark');
    try {
      localStorage.setItem('hymn-theme', isDark ? 'dark' : 'light');
    } catch (e) {}
    updateThemeButton();
  });
  updateThemeButton();

  function parseRoute() {
    var raw = window.location.hash || '#texts';
    var cleaned = raw.replace(/^#/, '');
    var qIdx = cleaned.indexOf('?');
    var pathPart = qIdx === -1 ? cleaned : cleaned.slice(0, qIdx);
    var queryPart = qIdx === -1 ? '' : cleaned.slice(qIdx + 1);
    var segments = pathPart.split('/').filter(Boolean);

    var params = {};
    if (queryPart) {
      var pairs = queryPart.split('&');
      for (var i = 0; i < pairs.length; i++) {
        var kv = pairs[i].split('=');
        if (kv[0]) {
          params[decodeURIComponent(kv[0])] = decodeURIComponent(kv[1] || '');
        }
      }
    }

    if (segments[0] === 'tunes') {
      return { page: 'tunes', params: params };
    }
    if (segments[0] === 'hymn') {
      return {
        page: 'hymn',
        textId: segments[1] || null,
        tuneId: segments[2] || null,
        params: params
      };
    }
    return { page: 'texts', params: params };
  }

  function buildHymnHash(textId, tuneId, keyStr, verseParam) {
    var q = [];
    if (keyStr) {
      q.push('key=' + encodeURIComponent(keyStr));
    }
    if (verseParam) {
      q.push('verse=' + encodeURIComponent(verseParam));
    }
    return '#hymn/' + encodeURIComponent(textId) + '/' + encodeURIComponent(tuneId) +
      (q.length ? '?' + q.join('&') : '');
  }

  function updateActiveNav(page) {
    var links = document.querySelectorAll('.nav-link');
    for (var i = 0; i < links.length; i++) {
      var r = links[i].getAttribute('data-route');
      if (r === page) {
        links[i].classList.add('is-active');
      } else {
        links[i].classList.remove('is-active');
      }
    }
  }

  function findSemitonesForKey(defaultKeyStr, targetKeyParam) {
    if (!targetKeyParam) { return 0; }
    var normTarget = window.HymnAbc.parseKey(targetKeyParam).abcKey.toLowerCase();
    var keys = window.HymnAbc.getAvailableKeys(defaultKeyStr, -5, 6);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i].abcKey.toLowerCase() === normTarget) {
        return keys[i].semitones;
      }
    }
    return 0;
  }

  function getFirstLineText(text) {
    if (!text.stanzas || !text.stanzas[0] || !text.stanzas[0][0]) {
      return '';
    }
    return text.stanzas[0][0].replace(/-/g, '');
  }

  function renderTextsPage() {
    updateActiveNav('texts');
    var allMetres = [];
    var metreSeen = {};
    catalog.texts.forEach(function (t) {
      var mStr = formatMetre(t.metre);
      if (!metreSeen[mStr]) {
        metreSeen[mStr] = true;
        allMetres.push(mStr);
      }
    });

    var q = viewState.search.trim().toLowerCase();
    var filtered = catalog.texts.filter(function (t) {
      var mStr = formatMetre(t.metre);
      if (viewState.metreFilter !== 'all' && mStr !== viewState.metreFilter) {
        return false;
      }
      if (!q) { return true; }
      var hay = [
        t.title,
        t.author,
        t.latin || '',
        getFirstLineText(t),
        (t.seasons || []).join(' '),
        (t.hours || []).join(' '),
        'no ' + t.bookNumber
      ].join(' ').toLowerCase();
      return hay.indexOf(q) !== -1;
    });

    var html = [];
    html.push('<section class="page-header">');
    html.push('<h1 class="page-title">English Hymn Texts</h1>');
    html.push('<p class="page-subtitle">Public-domain texts indexed to the 1974 Divine Office, pre-syllabified by singable slot for compatible melody pairing.</p>');
    html.push('</section>');

    html.push('<div class="filter-bar">');
    html.push('<div class="search-wrap">');
    html.push('<input type="search" id="text-search" class="search-input" placeholder="Search by title, first line, author, or Latin…" aria-label="Search hymn texts" value="' + escHtml(viewState.search) + '" />');
    html.push('</div>');
    html.push('<div class="segmented" role="group" aria-label="Filter by metre">');
    html.push('<button type="button" class="seg-btn' + (viewState.metreFilter === 'all' ? ' is-active' : '') + '" data-metre="all">All metres</button>');
    allMetres.forEach(function (m) {
      html.push('<button type="button" class="seg-btn' + (viewState.metreFilter === m ? ' is-active' : '') + '" data-metre="' + escHtml(m) + '">' + escHtml(m) + '</button>');
    });
    html.push('</div>');
    html.push('</div>');

    if (filtered.length === 0) {
      html.push('<div class="empty-state">No hymn texts match that search or metre filter.</div>');
    } else {
      html.push('<div class="catalog-list">');
      filtered.forEach(function (t) {
        var defTune = catalog.tuneMap[t.defaultTune];
        var defTuneName = defTune ? defTune.name : t.defaultTune;
        var href = buildHymnHash(t.id, t.defaultTune, defTune ? defTune.defaultKey : '', 'all');
        html.push('<article class="catalog-card">');
        html.push('<div class="catalog-main">');
        html.push('<div class="catalog-kicker">1974 Divine Office No. ' + escHtml(t.bookNumber) + ' · ' + escHtml(t.stanzas.length) + ' stanzas</div>');
        html.push('<h2 class="catalog-title"><a href="' + escHtml(href) + '">' + escHtml(t.title) + '</a></h2>');
        html.push('<p class="catalog-firstline">“' + escHtml(getFirstLineText(t)) + '”</p>');
        html.push('<div class="meta-line">');
        html.push('<span>' + escHtml(t.author) + ' (' + escHtml(t.year) + ')</span>');
        html.push('<span class="meta-sep" aria-hidden="true">·</span>');
        html.push('<span>Metre ' + escHtml(t.metreName || formatMetre(t.metre)) + '</span>');
        html.push('<span class="meta-sep" aria-hidden="true">·</span>');
        html.push('<span>' + escHtml(capitalize(t.foot)) + '</span>');
        html.push('<span class="meta-sep" aria-hidden="true">·</span>');
        html.push('<span>' + escHtml((t.seasons || []).join(', ')) + ' (' + escHtml((t.hours || []).join(', ')) + ')</span>');
        html.push('<span class="meta-sep" aria-hidden="true">·</span>');
        html.push('<span>Default tune: ' + escHtml(defTuneName) + '</span>');
        html.push('</div>');
        if (t.bookVersion === 'unverified' && t.bookVersionNote) {
          html.push('<p class="notice-subtle">' + escHtml(t.bookVersionNote) + '</p>');
        }
        html.push('</div>');
        html.push('<div class="catalog-actions">');
        html.push('<a href="' + escHtml(href) + '" class="btn-primary">Sing &amp; View Score</a>');
        html.push('</div>');
        html.push('</article>');
      });
      html.push('</div>');
    }

    appEl.innerHTML = html.join('\n');

    var searchInput = document.getElementById('text-search');
    if (searchInput) {
      searchInput.addEventListener('input', function (e) {
        viewState.search = e.target.value;
        var selStart = e.target.selectionStart;
        renderTextsPage();
        var reInput = document.getElementById('text-search');
        if (reInput) {
          reInput.focus();
          if (typeof selStart === 'number') {
            reInput.setSelectionRange(selStart, selStart);
          }
        }
      });
    }

    var segBtns = appEl.querySelectorAll('.seg-btn[data-metre]');
    for (var i = 0; i < segBtns.length; i++) {
      segBtns[i].addEventListener('click', function (e) {
        viewState.metreFilter = e.currentTarget.getAttribute('data-metre');
        renderTextsPage();
      });
    }
  }

  function renderTunesPage() {
    updateActiveNav('tunes');
    var html = [];
    html.push('<section class="page-header">');
    html.push('<h1 class="page-title">Melody Library</h1>');
    html.push('<p class="page-subtitle">Public-domain hymn tunes and plainsong melodies stored with explicit syllable slots. Pair any tune with any text of matching metre.</p>');
    html.push('</section>');

    html.push('<div class="catalog-list">');
    catalog.tunes.forEach(function (tune) {
      var fittingTexts = catalog.texts.filter(function (txt) {
        return window.HymnAlign.metresEqual(txt.metre, tune.metre);
      });
      var keyInfo = window.HymnAbc.parseKey(tune.defaultKey);

      html.push('<article class="catalog-card">');
      html.push('<div class="catalog-main">');
      html.push('<div class="catalog-kicker">' + escHtml(capitalize(tune.kind)) + ' · Metre ' + escHtml(formatMetre(tune.metre)) + '</div>');
      html.push('<h2 class="catalog-title">' + escHtml(tune.name) + '</h2>');
      html.push('<div class="meta-line">');
      html.push('<span>' + escHtml(tune.composer || 'Traditional') + (tune.year ? ' (' + escHtml(tune.year) + ')' : '') + '</span>');
      html.push('<span class="meta-sep" aria-hidden="true">·</span>');
      html.push('<span>Foot: ' + escHtml(capitalize(tune.foot)) + '</span>');
      html.push('<span class="meta-sep" aria-hidden="true">·</span>');
      html.push('<span>Default key: ' + escHtml(keyInfo.label) + '</span>');
      html.push('<span class="meta-sep" aria-hidden="true">·</span>');
      html.push('<span>' + escHtml(tune.rights) + '</span>');
      html.push('</div>');

      if (tune.variantNote) {
        html.push('<p class="notice-subtle">' + escHtml(tune.variantNote) + '</p>');
      }
      if (!tune.verified) {
        html.push('<div class="notice-unverified">Unverified melody: Melody not yet verified against a public-domain source.</div>');
      }

      html.push('<div class="tune-pairings">');
      html.push('<span class="tune-pairings-label">Compatible texts:</span>');
      if (fittingTexts.length === 0) {
        html.push('<span>None in catalog</span>');
      } else {
        fittingTexts.forEach(function (txt) {
          var href = buildHymnHash(txt.id, tune.id, tune.defaultKey, 'all');
          html.push('<a href="' + escHtml(href) + '" class="btn-secondary">No. ' + escHtml(txt.bookNumber) + ' · ' + escHtml(txt.title) + '</a>');
        });
      }
      html.push('</div>');

      html.push('</div>');
      html.push('</article>');
    });
    html.push('</div>');

    appEl.innerHTML = html.join('\n');
  }

  function handlePlayerEvent(ev) {
    // Clear previous active highlights
    var prevNotes = appEl.querySelectorAll('.abcjs-note.is-active');
    for (var i = 0; i < prevNotes.length; i++) {
      prevNotes[i].classList.remove('is-active');
    }
    var prevSyls = appEl.querySelectorAll('.syl-btn.is-active');
    for (var j = 0; j < prevSyls.length; j++) {
      prevSyls[j].classList.remove('is-active');
    }

    if (!ev) { return; }

    var sylEls = appEl.querySelectorAll('.syl-btn[data-slot-id="' + ev.slotId + '"]');
    for (var k = 0; k < sylEls.length; k++) {
      sylEls[k].classList.add('is-active');
    }

    if (currentRender.noteElements && currentRender.noteElements[ev.noteGlobalIndex]) {
      currentRender.noteElements[ev.noteGlobalIndex].classList.add('is-active');
    }
  }

  function handlePlayerStateChange(status) {
    var playBtn = document.getElementById('btn-play-pause');
    var stopBtn = document.getElementById('btn-stop');
    if (playBtn) {
      if (status === 'playing') {
        playBtn.textContent = 'Pause';
      } else if (status === 'paused') {
        playBtn.textContent = 'Resume';
      } else {
        playBtn.textContent = 'Play';
      }
    }
    if (stopBtn) {
      stopBtn.disabled = status === 'stopped';
    }
  }

  function buildActiveTimeline(text, tune) {
    var stanzaIndices;
    if (viewState.playScope === 'this') {
      var targetIdx = viewState.verseMode === 'single' ? viewState.activeVerse : 0;
      stanzaIndices = [targetIdx];
    } else {
      stanzaIndices = [];
      for (var i = 0; i < text.stanzas.length; i++) {
        stanzaIndices.push(i);
      }
    }
    var tempoVal = viewState.tempo || tune.tempo || 96;
    return window.HymnPlayer.buildEventList(text, tune, {
      semitones: viewState.semitones,
      stanzaIndices: stanzaIndices,
      tempo: tempoVal,
      linePauseSec: viewState.linePause ? 0.35 : 0,
      versePauseSec: 0.7,
      allowAdaptation: viewState.allowAdaptation
    });
  }

  function renderHymnPage(route) {
    updateActiveNav('texts');

    var text = catalog.textMap[route.textId] || catalog.texts[0];
    if (!text) {
      appEl.innerHTML = '<div class="empty-state">No hymn texts available.</div>';
      return;
    }

    var compatList = window.HymnAlign.compatibleTunes(text, catalog.tunes, {
      includeAdaptable: viewState.allowAdaptation
    });

    var tune = catalog.tuneMap[route.tuneId];
    if (!tune || compatList.every(function (c) { return c.id !== tune.id; })) {
      tune = catalog.tuneMap[text.defaultTune] || compatList[0] || catalog.tunes[0];
    }

    viewState.textId = text.id;
    viewState.tuneId = tune.id;

    if (route.params && route.params.key) {
      viewState.semitones = findSemitonesForKey(tune.defaultKey, route.params.key);
    } else {
      viewState.semitones = 0;
    }

    if (route.params && route.params.verse) {
      if (route.params.verse === 'all') {
        viewState.verseMode = 'all';
      } else {
        var vNum = parseInt(route.params.verse, 10);
        if (!isNaN(vNum) && vNum >= 1 && vNum <= text.stanzas.length) {
          viewState.verseMode = 'single';
          viewState.activeVerse = vNum - 1;
        }
      }
    } else {
      viewState.verseMode = 'all';
    }

    if (viewState.activeVerse >= text.stanzas.length) {
      viewState.activeVerse = 0;
    }

    var effectiveTempo = viewState.tempo || tune.tempo || 96;
    var availKeys = window.HymnAbc.getAvailableKeys(tune.defaultKey, -5, 6);
    var transposedTune = window.HymnAbc.transposeTune(tune, viewState.semitones);
    var activeKeyInfo = window.HymnAbc.parseKey(transposedTune.defaultKey);

    var stanzaIndicesToRender = [];
    if (viewState.verseMode === 'single') {
      stanzaIndicesToRender = [viewState.activeVerse];
    } else {
      for (var s = 0; s < text.stanzas.length; s++) {
        stanzaIndicesToRender.push(s);
      }
    }

    var abcError = null;
    var abcResult = null;
    try {
      abcResult = window.HymnAbc.buildAbc(text, tune, {
        semitones: viewState.semitones,
        stanzaIndices: stanzaIndicesToRender,
        showVerseNumbers: true,
        allowAdaptation: viewState.allowAdaptation
      });
      currentRender.abcText = abcResult.abc;
      currentRender.alignedStanzas = abcResult.alignedStanzas;
      currentRender.activeTune = abcResult.tune;
    } catch (err) {
      abcError = err && err.message ? err.message : String(err);
    }

    // Also build aligned stanzas for ALL verses for the full readable stanzas section
    var allAligned = [];
    if (!abcError) {
      for (var sa = 0; sa < text.stanzas.length; sa++) {
        allAligned.push(
          window.HymnAlign.align(text, transposedTune, sa, { allowAdaptation: viewState.allowAdaptation })
        );
      }
    }

    var html = [];

    // Header
    html.push('<section class="hymn-header">');
    html.push('<div class="catalog-kicker">1974 Divine Office No. ' + escHtml(text.bookNumber) + ' · Metre ' + escHtml(text.metreName || formatMetre(text.metre)) + ' · ' + escHtml(capitalize(text.foot)) + '</div>');
    html.push('<div class="hymn-title-row">');
    html.push('<div>');
    html.push('<h1 class="hymn-title">' + escHtml(text.title) + '</h1>');
    if (text.latin) {
      html.push('<p class="hymn-latin">Latin original: ' + escHtml(text.latin) + '</p>');
    }
    html.push('</div>');
    html.push('<button type="button" id="btn-print" class="btn-secondary no-print">Print Hymn Sheet</button>');
    html.push('</div>');
    html.push('</section>');

    // Print header
    html.push('<div class="print-only-header">');
    html.push('<strong>' + escHtml(text.title) + '</strong> — Tune: ' + escHtml(tune.name) + ' (' + escHtml(activeKeyInfo.label) + ')');
    html.push('</div>');

    // Controls Panel
    html.push('<section class="controls-panel no-print" aria-label="Hymn configuration and playback controls">');
    html.push('<div class="picker-row">');

    // Text picker
    html.push('<div class="field-group">');
    html.push('<label for="pick-text" class="field-label">Hymn Text</label>');
    html.push('<select id="pick-text" class="field-select">');
    catalog.texts.forEach(function (t) {
      html.push('<option value="' + escHtml(t.id) + '"' + (t.id === text.id ? ' selected' : '') + '>No. ' + escHtml(t.bookNumber) + ' — ' + escHtml(t.title) + ' (' + escHtml(formatMetre(t.metre)) + ')</option>');
    });
    html.push('</select>');
    html.push('</div>');

    // Tune picker
    html.push('<div class="field-group">');
    html.push('<label for="pick-tune" class="field-label">Compatible Tune</label>');
    html.push('<select id="pick-tune" class="field-select">');
    compatList.forEach(function (c) {
      var isDef = c.id === text.defaultTune;
      var exact = window.HymnAlign.metresEqual(text.metre, c.metre);
      var suffix = isDef ? ' (default)' : (!exact ? ' [needs adaptation]' : '');
      html.push('<option value="' + escHtml(c.id) + '"' + (c.id === tune.id ? ' selected' : '') + '>' + escHtml(c.name) + escHtml(suffix) + ' — ' + escHtml(capitalize(c.kind)) + '</option>');
    });
    html.push('</select>');
    html.push('</div>');

    // Key selector
    html.push('<div class="field-group">');
    html.push('<label for="pick-key" class="field-label">Key &amp; Transposition</label>');
    html.push('<div class="key-control">');
    html.push('<button type="button" id="btn-key-down" class="key-step-btn" aria-label="Transpose down one semitone">−</button>');
    html.push('<select id="pick-key" class="field-select" aria-label="Select musical key">');
    availKeys.forEach(function (k) {
      var lbl = k.label + (k.isDefault ? ' (default)' : (k.semitones > 0 ? ' (+' + k.semitones + ')' : ' (' + k.semitones + ')'));
      html.push('<option value="' + escHtml(k.semitones) + '"' + (k.semitones === viewState.semitones ? ' selected' : '') + '>' + escHtml(lbl) + '</option>');
    });
    html.push('</select>');
    html.push('<button type="button" id="btn-key-up" class="key-step-btn" aria-label="Transpose up one semitone">+</button>');
    html.push('</div>');
    html.push('</div>');

    html.push('</div>'); // picker-row

    // Display options row
    html.push('<div class="options-row">');
    html.push('<div class="segmented" role="group" aria-label="Staff lyric display">');
    html.push('<button type="button" class="seg-btn' + (viewState.verseMode === 'all' ? ' is-active' : '') + '" data-vmode="all">All verses under staff</button>');
    html.push('<button type="button" class="seg-btn' + (viewState.verseMode === 'single' ? ' is-active' : '') + '" data-vmode="single">One verse</button>');
    html.push('</div>');

    if (viewState.verseMode === 'single') {
      html.push('<div class="field-group" style="min-width: 130px;">');
      html.push('<select id="pick-verse" class="field-select" aria-label="Select verse number">');
      for (var v = 0; v < text.stanzas.length; v++) {
        html.push('<option value="' + v + '"' + (v === viewState.activeVerse ? ' selected' : '') + '>Verse ' + (v + 1) + ' of ' + text.stanzas.length + '</option>');
      }
      html.push('</select>');
      html.push('</div>');
    }

    html.push('<label class="checkbox-label">');
    html.push('<input type="checkbox" id="chk-adapt"' + (viewState.allowAdaptation ? ' checked' : '') + ' />');
    html.push('<span>Allow experimental adaptation (Phase 2)</span>');
    html.push('</label>');
    html.push('</div>'); // options-row

    // Player bar
    html.push('<div class="player-bar">');
    html.push('<div class="player-transport">');
    html.push('<button type="button" id="btn-play-pause" class="btn-primary">Play</button>');
    html.push('<button type="button" id="btn-stop" class="btn-secondary" disabled>Stop</button>');
    html.push('</div>');

    html.push('<div class="player-sliders">');
    html.push('<label class="slider-group"><span>Voice</span><select id="pick-voice" class="field-select" style="min-height:36px;padding:0.25rem 0.5rem;">');
    ['organ', 'flute', 'sine'].forEach(function (vc) {
      html.push('<option value="' + vc + '"' + (viewState.voice === vc ? ' selected' : '') + '>' + capitalize(vc) + '</option>');
    });
    html.push('</select></label>');

    html.push('<label class="slider-group"><span>Tempo</span><input type="range" id="rng-tempo" min="56" max="156" step="2" value="' + escHtml(effectiveTempo) + '" aria-label="Tempo in beats per minute" /><span id="lbl-tempo" class="tabular">' + escHtml(effectiveTempo) + ' BPM</span></label>');

    html.push('<label class="slider-group"><span>Volume</span><input type="range" id="rng-volume" min="0" max="1" step="0.05" value="' + escHtml(viewState.volume) + '" aria-label="Playback volume" /></label>');

    html.push('<label class="slider-group"><span>Play</span><select id="pick-scope" class="field-select" style="min-height:36px;padding:0.25rem 0.5rem;">');
    html.push('<option value="all"' + (viewState.playScope === 'all' ? ' selected' : '') + '>All verses</option>');
    html.push('<option value="this"' + (viewState.playScope === 'this' ? ' selected' : '') + '>This verse</option>');
    html.push('</select></label>');

    html.push('<label class="checkbox-label"><input type="checkbox" id="chk-line-pause"' + (viewState.linePause ? ' checked' : '') + ' /><span>Line pause</span></label>');
    html.push('</div>');
    html.push('</div>'); // player-bar
    html.push('</section>');

    // Score & Syllables Panel
    html.push('<section class="score-panel">');
    html.push('<div class="score-toolbar">');
    html.push('<div class="score-meta">');
    html.push('<strong>' + escHtml(tune.name) + '</strong> · ' + escHtml(activeKeyInfo.label) + ' · ' + (tune.kind === 'chant' ? 'Unmetered chant' : ('Time ' + escHtml(tune.timeSignature))));
    html.push('</div>');
    if (!tune.verified) {
      html.push('<div class="score-meta" style="color:var(--warn-ink);">Melody not yet verified against a public-domain source</div>');
    }
    html.push('</div>');

    if (abcError) {
      html.push('<div class="notice-unverified">' + escHtml(abcError) + '</div>');
    } else {
      if (abcResult && abcResult.alignedStanzas[0] && abcResult.alignedStanzas[0].adapted) {
        var adaptedMsgs = [];
        abcResult.alignedStanzas[0].lines.forEach(function (ln) {
          if (ln.adapted) {
            adaptedMsgs.push('Line ' + (ln.lineIndex + 1) + ': ' + ln.adaptationNote);
          }
        });
        html.push('<div class="notice-unverified"><strong>Needs adaptation (experimental):</strong> ' + escHtml(adaptedMsgs.join(' · ')) + '</div>');
      }

      html.push('<div id="notation-target" class="notation-wrap" aria-label="Musical notation score"></div>');

      // Interactive syllable view
      html.push('<div class="syllable-strip-section">');
      html.push('<h2 class="section-heading">Aligned Stanzas</h2>');
      html.push('<p class="section-hint">Tap any syllable to begin playback from that note.</p>');
      html.push('<div class="stanzas-interactive">');

      allAligned.forEach(function (stanzaAligned, sIdx) {
        html.push('<div class="stanza-block">');
        html.push('<div class="stanza-header"><span class="stanza-num">Verse ' + (sIdx + 1) + '</span></div>');
        html.push('<div class="stanza-lines">');
        stanzaAligned.lines.forEach(function (lineObj) {
          html.push('<div class="syl-line">');
          lineObj.slots.forEach(function (slot, idx) {
            var gapClass = slot.syllable.continues ? '' : ' syl-word-gap';
            var labelText = slot.syllable.text + (slot.syllable.continues ? '-' : '');
            html.push(
              '<button type="button" class="syl-btn' + gapClass + '" data-slot-id="' + escHtml(slot.slotId) + '">' +
              escHtml(labelText) + '</button>'
            );
            if (idx === lineObj.slots.length - 1 && lineObj.adapted) {
              html.push('<span class="line-adapted-tag">Adapted</span>');
            }
          });
          html.push('</div>');
        });
        html.push('</div>');
        html.push('</div>');
      });

      html.push('</div>');
      html.push('</div>');

      html.push('<details class="raw-abc-details no-print">');
      html.push('<summary>Generated ABC source</summary>');
      html.push('<pre>' + escHtml(abcResult.abc) + '</pre>');
      html.push('</details>');
    }
    html.push('</section>');

    // Rights & Source Panel
    html.push('<section class="rights-panel" aria-label="Rights and sources">');
    html.push('<div class="rights-grid">');

    html.push('<div class="rights-col">');
    html.push('<h3>Text Provenance &amp; Rights</h3>');
    html.push('<dl class="rights-dl">');
    html.push('<dt>Author</dt><dd>' + escHtml(text.author) + ' (' + escHtml(text.year) + ')</dd>');
    html.push('<dt>Translating</dt><dd>' + escHtml(text.translating || text.latin || '—') + '</dd>');
    html.push('<dt>1974 Index</dt><dd>Divine Office No. ' + escHtml(text.bookNumber) + ' · ' + escHtml((text.seasons || []).join(', ')) + ' (' + escHtml((text.hours || []).join(', ')) + ')</dd>');
    html.push('<dt>Rights</dt><dd>' + escHtml(text.rights) + '</dd>');
    html.push('<dt>Source</dt><dd>' + escHtml(text.source) + '</dd>');
    html.push('</dl>');
    if (text.bookVersion === 'unverified' && text.bookVersionNote) {
      html.push('<div class="notice-unverified">' + escHtml(text.bookVersionNote) + '</div>');
    }
    html.push('</div>');

    html.push('<div class="rights-col">');
    html.push('<h3>Tune Provenance &amp; Rights</h3>');
    html.push('<dl class="rights-dl">');
    html.push('<dt>Tune</dt><dd>' + escHtml(tune.name) + ' (' + escHtml(capitalize(tune.kind)) + ')</dd>');
    html.push('<dt>Composer</dt><dd>' + escHtml(tune.composer || 'Traditional') + (tune.year ? ' (' + escHtml(tune.year) + ')' : '') + '</dd>');
    html.push('<dt>Source</dt><dd>' + escHtml(tune.source) + '</dd>');
    if (tune.variantNote) {
      html.push('<dt>Variant</dt><dd>' + escHtml(tune.variantNote) + '</dd>');
    }
    html.push('<dt>Rights</dt><dd>' + escHtml(tune.rights) + '</dd>');
    if (tune.sourceHint) {
      html.push('<dt>Reference</dt><dd><a href="' + escHtml(tune.sourceHint) + '" target="_blank" rel="noopener noreferrer">' + escHtml(tune.sourceHint) + '</a></dd>');
    }
    html.push('</dl>');
    if (!tune.verified) {
      html.push('<div class="notice-unverified">Melody not yet verified against a public-domain source.</div>');
    }
    html.push('</div>');

    html.push('</div>');
    html.push('</section>');

    appEl.innerHTML = html.join('\n');

    // Render ABCJS notation
    currentRender.noteElements = [];
    currentRender.visualObj = null;

    if (!abcError && abcResult) {
      var notationTarget = document.getElementById('notation-target');
      if (window.ABCJS && typeof window.ABCJS.renderAbc === 'function') {
        var visualArr = window.ABCJS.renderAbc(notationTarget, abcResult.abc, {
          responsive: 'resize',
          add_classes: true,
          staffwidth: 760,
          paddingtop: 8,
          paddingbottom: 10,
          clickListener: function (abcElem) {
            if (!abcElem) { return; }
            var allNotes = notationTarget.querySelectorAll('.abcjs-note');
            var clickedIdx = -1;
            if (abcElem.abselem && abcElem.abselem.elemset) {
              for (var n = 0; n < allNotes.length; n++) {
                if (abcElem.abselem.elemset.indexOf(allNotes[n]) !== -1) {
                  clickedIdx = n;
                  break;
                }
              }
            }
            if (clickedIdx !== -1) {
              var tl = buildActiveTimeline(text, tune);
              var matching = tl.events.filter(function (ev) { return ev.noteGlobalIndex === clickedIdx; });
              if (matching.length > 0) {
                currentRender.timeline = tl;
                player.play(tl, matching[0].slotId);
              }
            }
          }
        });
        currentRender.visualObj = visualArr[0] || null;
        currentRender.noteElements = Array.prototype.slice.call(
          notationTarget.querySelectorAll('.abcjs-note')
        );
      } else {
        notationTarget.innerHTML =
          '<div class="notice-unverified" style="margin:0;">ABC notation library (abcjs) could not be loaded (offline or blocked). WebAudio playback and aligned stanzas below remain active; see README.md to vendor abcjs locally.</div>';
      }
    }

    // Wire Hymn page controls
    function navigateWithState(nextTextId, nextTuneId, nextSemitones, nextVerseMode, nextActiveVerse) {
      player.stop();
      var targetTune = catalog.tuneMap[nextTuneId] || tune;
      var keysList = window.HymnAbc.getAvailableKeys(targetTune.defaultKey, -5, 6);
      var keyObj = keysList.filter(function (k) { return k.semitones === nextSemitones; })[0];
      var keyStr = keyObj ? keyObj.abcKey : targetTune.defaultKey;
      var verseParam = nextVerseMode === 'single' ? String(nextActiveVerse + 1) : 'all';
      window.location.hash = buildHymnHash(nextTextId, nextTuneId, keyStr, verseParam);
    }

    document.getElementById('pick-text').addEventListener('change', function (e) {
      var newText = catalog.textMap[e.target.value];
      viewState.tempo = null;
      navigateWithState(newText.id, newText.defaultTune, 0, 'all', 0);
    });

    document.getElementById('pick-tune').addEventListener('change', function (e) {
      viewState.tempo = null;
      navigateWithState(text.id, e.target.value, 0, viewState.verseMode, viewState.activeVerse);
    });

    document.getElementById('pick-key').addEventListener('change', function (e) {
      var s = parseInt(e.target.value, 10) || 0;
      navigateWithState(text.id, tune.id, s, viewState.verseMode, viewState.activeVerse);
    });

    document.getElementById('btn-key-down').addEventListener('click', function () {
      var nextS = Math.max(-5, viewState.semitones - 1);
      navigateWithState(text.id, tune.id, nextS, viewState.verseMode, viewState.activeVerse);
    });

    document.getElementById('btn-key-up').addEventListener('click', function () {
      var nextS = Math.min(6, viewState.semitones + 1);
      navigateWithState(text.id, tune.id, nextS, viewState.verseMode, viewState.activeVerse);
    });

    var vModeBtns = appEl.querySelectorAll('.seg-btn[data-vmode]');
    for (var vm = 0; vm < vModeBtns.length; vm++) {
      vModeBtns[vm].addEventListener('click', function (e) {
        var mode = e.currentTarget.getAttribute('data-vmode');
        navigateWithState(text.id, tune.id, viewState.semitones, mode, viewState.activeVerse);
      });
    }

    var pickVerse = document.getElementById('pick-verse');
    if (pickVerse) {
      pickVerse.addEventListener('change', function (e) {
        var vIdx = parseInt(e.target.value, 10) || 0;
        navigateWithState(text.id, tune.id, viewState.semitones, 'single', vIdx);
      });
    }

    document.getElementById('chk-adapt').addEventListener('change', function (e) {
      viewState.allowAdaptation = !!e.target.checked;
      player.stop();
      renderHymnPage(parseRoute());
    });

    document.getElementById('btn-print').addEventListener('click', function () {
      window.print();
    });

    document.getElementById('btn-play-pause').addEventListener('click', function () {
      var st = player.getStatus();
      if (st === 'playing') {
        player.pause();
      } else if (st === 'paused') {
        player.play();
      } else {
        var tl = buildActiveTimeline(text, tune);
        currentRender.timeline = tl;
        player.play(tl);
      }
    });

    document.getElementById('btn-stop').addEventListener('click', function () {
      player.stop();
    });

    document.getElementById('pick-voice').addEventListener('change', function (e) {
      viewState.voice = e.target.value;
      player.setVoice(viewState.voice);
    });

    document.getElementById('rng-tempo').addEventListener('input', function (e) {
      viewState.tempo = parseInt(e.target.value, 10) || tune.tempo;
      var lbl = document.getElementById('lbl-tempo');
      if (lbl) { lbl.textContent = viewState.tempo + ' BPM'; }
      if (player.getStatus() === 'playing') {
        var resumeSlot = player.getCurrentSlotId();
        var tl = buildActiveTimeline(text, tune);
        currentRender.timeline = tl;
        player.play(tl, resumeSlot);
      }
    });

    document.getElementById('rng-volume').addEventListener('input', function (e) {
      viewState.volume = parseFloat(e.target.value);
      player.setVolume(viewState.volume);
    });

    document.getElementById('pick-scope').addEventListener('change', function (e) {
      viewState.playScope = e.target.value;
      if (player.getStatus() !== 'stopped') {
        player.stop();
      }
    });

    document.getElementById('chk-line-pause').addEventListener('change', function (e) {
      viewState.linePause = !!e.target.checked;
      if (player.getStatus() === 'playing') {
        var resumeSlot = player.getCurrentSlotId();
        var tl = buildActiveTimeline(text, tune);
        currentRender.timeline = tl;
        player.play(tl, resumeSlot);
      }
    });

    // Click any syllable to play from there
    var sylBtns = appEl.querySelectorAll('.syl-btn[data-slot-id]');
    for (var sb = 0; sb < sylBtns.length; sb++) {
      sylBtns[sb].addEventListener('click', function (e) {
        var slotId = e.currentTarget.getAttribute('data-slot-id');
        // If playing single-verse and user tapped a different stanza, switch scope to 'all'
        var sMatch = /^s(\d+)-/.exec(slotId);
        if (sMatch && viewState.playScope === 'this') {
          var tappedStanza = parseInt(sMatch[1], 10);
          var currentStanza = viewState.verseMode === 'single' ? viewState.activeVerse : 0;
          if (tappedStanza !== currentStanza) {
            viewState.playScope = 'all';
            var scopeSel = document.getElementById('pick-scope');
            if (scopeSel) { scopeSel.value = 'all'; }
          }
        }
        var tl = buildActiveTimeline(text, tune);
        currentRender.timeline = tl;
        player.play(tl, slotId);
      });
    }
  }

  function renderCurrentRoute() {
    if (!catalog.loaded) {
      if (catalog.error) {
        appEl.innerHTML = '<div class="notice-unverified">Failed to load catalog: ' + escHtml(catalog.error) + '</div>';
      }
      return;
    }
    var route = parseRoute();
    if (route.page === 'tunes') {
      player.stop();
      renderTunesPage();
    } else if (route.page === 'hymn') {
      renderHymnPage(route);
    } else {
      player.stop();
      renderTextsPage();
    }
  }

  window.addEventListener('hashchange', function () {
    renderCurrentRoute();
  });

  fetch('data/index.json')
    .then(function (resp) {
      if (!resp.ok) {
        throw new Error('HTTP ' + resp.status + ' loading data/index.json');
      }
      return resp.json();
    })
    .then(function (data) {
      catalog.texts = data.texts || [];
      catalog.tunes = data.tunes || [];
      catalog.texts.forEach(function (t) { catalog.textMap[t.id] = t; });
      catalog.tunes.forEach(function (t) { catalog.tuneMap[t.id] = t; });
      catalog.loaded = true;
      renderCurrentRoute();
    })
    .catch(function (err) {
      catalog.error = err && err.message ? err.message : String(err);
      renderCurrentRoute();
    });
})();
