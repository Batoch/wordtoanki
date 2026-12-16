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
const I18n = require('../i18n.js');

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
        for (const lang of Object.keys(I18n.LANGS)) {
            assert.ok(I18n.STRINGS[lang][`opt.${option}`], `label of ${option} in ${lang}`);
            assert.ok(I18n.STRINGS[lang][`opt.${option}.text`], `pop-up text of ${option} in ${lang}`);
        }
        assert.match(sw, new RegExp(`'${option}'`), `${option}.png in the offline cache`);
    }
});

test('asset versions in index.html match the offline cache', () => {
    const versions = [...html.matchAll(/(?:href|src)="([\w./-]+)\?v=(\d+)"/g)];
    assert.deepEqual(versions.map(v => v[1]).sort(), ['app.js', 'cardtype.js', 'cleaner.js', 'i18n.js', 'style.css'],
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

test('every language has every text, with the same {placeholders}', () => {
    const en = I18n.STRINGS.en;
    const vars = text => [...text.matchAll(/\{(\w+)\}/g)].map(m => m[1]).sort().join(',');
    for (const [lang, table] of Object.entries(I18n.STRINGS)) {
        assert.deepEqual(Object.keys(table).sort(), Object.keys(en).sort(), `same keys in ${lang}`);
        for (const key of Object.keys(en)) assert.equal(vars(table[key]), vars(en[key]), `{…} in ${lang} ${key}`);
    }
});

test('every text key used by the page exists', () => {
    const keys = new Set();
    for (const el of doc.querySelectorAll('[data-i18n]')) keys.add(el.dataset.i18n);
    for (const el of doc.querySelectorAll('[data-i18n-rich]')) keys.add(el.dataset.i18nRich);
    for (const el of doc.querySelectorAll('[data-i18n-attr]')) {
        for (const pair of el.dataset.i18nAttr.split(',')) keys.add(pair.split(':')[1]);
    }
    for (const m of app.matchAll(/\bt\('([\w.]+)'/g)) keys.add(m[1]);
    const missing = [...keys].filter(key => !(key in I18n.STRINGS.en));
    assert.deepEqual(missing, []);
    assert.ok(keys.size > 80);
});

test('language detection', () => {
    assert.equal(I18n.detect(['fr-FR', 'en-US']), 'fr');
    assert.equal(I18n.detect(['ko']), 'ko');
    assert.equal(I18n.detect(['de-DE', 'ko-KR']), 'ko');
    assert.equal(I18n.detect(['de-DE']), 'en');
    assert.equal(I18n.translator('fr')('input.placeholder', { keys: 'Ctrl+V' }), 'Cliquez ici et collez (Ctrl+V)…');
});

test('the Content-Security-Policy allows the inline theme script by its hash', () => {
    const crypto = require('node:crypto');
    const inline = [...doc.querySelectorAll('script:not([src])')];
    assert.equal(inline.length, 1);
    const hash = crypto.createHash('sha256').update(inline[0].textContent).digest('base64');
    const csp = doc.querySelector('meta[http-equiv="Content-Security-Policy"]').content;
    assert.ok(csp.includes(`'sha256-${hash}'`), `update the CSP in index.html with 'sha256-${hash}'`);
    assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/);
    assert.match(html, /<script src="i18n\.js\?v=\d+"><\/script>\s*<script src="app\.js/, 'i18n.js loads before app.js');
});
