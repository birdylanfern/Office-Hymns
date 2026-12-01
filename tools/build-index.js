#!/usr/bin/env node
'use strict';

var fs = require('fs');
var path = require('path');
var HymnAlign = require('../js/align.js');

function parseArgs(argv) {
  var opts = {
    dataDir: path.resolve(__dirname, '..', 'data'),
    outFile: null
  };
  for (var i = 2; i < argv.length; i++) {
    if (argv[i] === '--data-dir' && argv[i + 1]) {
      opts.dataDir = path.resolve(argv[++i]);
    } else if (argv[i] === '--out' && argv[i + 1]) {
      opts.outFile = path.resolve(argv[++i]);
    }
  }
  if (!opts.outFile) {
    opts.outFile = path.join(opts.dataDir, 'index.json');
  }
  return opts;
}

function readJsonDir(dirPath) {
  if (!fs.existsSync(dirPath)) {
    return [];
  }
  var files = fs.readdirSync(dirPath).filter(function (f) {
    return f.endsWith('.json');
  }).sort();
  var items = [];
  for (var i = 0; i < files.length; i++) {
    var full = path.join(dirPath, files[i]);
    var raw = fs.readFileSync(full, 'utf8');
    try {
      items.push(JSON.parse(raw));
    } catch (err) {
      throw new Error('Invalid JSON in ' + full + ': ' + err.message);
    }
  }
  return items;
}

function buildIndex(opts) {
  var textsDir = path.join(opts.dataDir, 'texts');
  var tunesDir = path.join(opts.dataDir, 'tunes');

  var texts = readJsonDir(textsDir);
  var tunes = readJsonDir(tunesDir);
  var errors = [];

  if (texts.length === 0) {
    errors.push('No text files found in ' + textsDir);
  }
  if (tunes.length === 0) {
    errors.push('No tune files found in ' + tunesDir);
  }

  var tuneMap = {};
  for (var t = 0; t < tunes.length; t++) {
    var tune = tunes[t];
    var tuneErrs = HymnAlign.validateTune(tune);
    for (var te = 0; te < tuneErrs.length; te++) {
      errors.push(tuneErrs[te]);
    }
    if (tune.id) {
      if (tuneMap[tune.id]) {
        errors.push('Duplicate tune id: ' + tune.id);
      }
      tuneMap[tune.id] = tune;
    }
  }

  var textMap = {};
  for (var h = 0; h < texts.length; h++) {
    var text = texts[h];
    var textErrs = HymnAlign.validateText(text);
    for (var he = 0; he < textErrs.length; he++) {
      errors.push(textErrs[he]);
    }
    if (text.id) {
      if (textMap[text.id]) {
        errors.push('Duplicate text id: ' + text.id);
      }
      textMap[text.id] = text;
    }
    if (text.defaultTune) {
      var defTune = tuneMap[text.defaultTune];
      if (!defTune) {
        errors.push('hymn ' + text.id + ': defaultTune "' + text.defaultTune + '" not found');
      } else if (!HymnAlign.metresEqual(text.metre, defTune.metre)) {
        errors.push(
          'hymn ' + text.id + ': defaultTune "' + text.defaultTune + '" metre [' +
          defTune.metre.join(',') + '] does not match text metre [' + text.metre.join(',') + ']'
        );
      }
    }
  }

  if (errors.length > 0) {
    for (var e = 0; e < errors.length; e++) {
      console.error('ERROR: ' + errors[e]);
    }
    return { ok: false, errors: errors };
  }

  texts.sort(function (a, b) {
    var an = typeof a.bookNumber === 'number' ? a.bookNumber : 9999;
    var bn = typeof b.bookNumber === 'number' ? b.bookNumber : 9999;
    if (an !== bn) { return an - bn; }
    return String(a.id).localeCompare(String(b.id));
  });

  tunes.sort(function (a, b) {
    return String(a.name || a.id).localeCompare(String(b.name || b.id));
  });

  var indexData = {
    texts: texts,
    tunes: tunes
  };

  fs.writeFileSync(opts.outFile, JSON.stringify(indexData, null, 2) + '\n', 'utf8');
  return {
    ok: true,
    outFile: opts.outFile,
    textCount: texts.length,
    tuneCount: tunes.length
  };
}

if (require.main === module) {
  try {
    var opts = parseArgs(process.argv);
    var res = buildIndex(opts);
    if (!res.ok) {
      process.exit(1);
    }
    console.log(
      'Built ' + path.relative(process.cwd(), res.outFile) +
      ' (' + res.textCount + ' texts, ' + res.tuneCount + ' tunes).'
    );
  } catch (err) {
    console.error('FATAL: ' + (err && err.message ? err.message : String(err)));
    process.exit(1);
  }
}

module.exports = { buildIndex: buildIndex };
