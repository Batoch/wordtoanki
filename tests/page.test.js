'use strict';

// Consistency checks between the page files, so a release can't ship an
// app.js that expects elements index.html no longer has (or the reverse),
// or asset versions that disagree with the offline cache.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

const root = path.join(__dirname, '..');
const read = file => fs.readFileSync(path.join(root, file), 'utf8');

const html = read('index.html');
const app = read('app.js');
const sw = read('sw.js');
const doc = new JSDOM(html).window.document;

test('every element app.js looks up by id exists in index.html', () => {
    const ids = [...app.matchAll(/\$\('([\w-]+)'\)/g)].map(m => m[1]);
    assert.ok(ids.length > 10);
    const missing = ids.filter(id => !doc.getElementById(id));
    assert.deepEqual(missing, [], `missing in index.html: ${missing.join(', ')}`);
});

test('every cleaning option in the page exists in the cleaner and has a pop-up picture', () => {
    globalThis.DOMParser = new JSDOM('').window.DOMParser;
    const { DEFAULT_OPTIONS } = require('../cleaner.js');
    const pageOptions = [...doc.querySelectorAll('[data-option]')].map(el => el.dataset.option);
    assert.deepEqual([...pageOptions].sort(), Object.keys(DEFAULT_OPTIONS).sort());
    for (const option of pageOptions) {
        assert.ok(fs.existsSync(path.join(root, 'img', 'options', `${option}.png`)), `img/options/${option}.png`);
        assert.match(app, new RegExp(`\\b${option}: \\{`), `pop-up text for ${option} in app.js`);
        assert.match(sw, new RegExp(`'${option}'`), `${option}.png in the offline cache`);
    }
});

test('asset versions in index.html match the offline cache', () => {
    const versions = [...html.matchAll(/(?:href|src)="([\w./-]+)\?v=(\d+)"/g)];
    assert.deepEqual(versions.map(v => v[1]).sort(), ['app.js', 'cardtype.js', 'cleaner.js', 'style.css'],
        'every local stylesheet and script is versioned');
    const version = versions[0][2];
    for (const [, file, v] of versions) {
        assert.equal(v, version, `${file} has the same version`);
        assert.ok(sw.includes(`'${file}?v=${version}'`), `${file}?v=${version} is precached in sw.js`);
    }
    assert.ok(sw.includes(`const CACHE = 'wordtoanki-v${version}'`), 'sw.js CACHE uses the same version');
});

test('every file precached by the service worker exists', () => {
    const list = sw.slice(sw.indexOf('const ASSETS'), sw.indexOf('];'));
    const files = [...list.matchAll(/'([\w./-]+)(?:\?v=\d+)?'/g)].map(m => m[1]).filter(f => f.includes('.'));
    for (const file of files) assert.ok(fs.existsSync(path.join(root, file)), file);
});
