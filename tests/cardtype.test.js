'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const { DEFAULT_CARD_TYPE, fieldNames, renderCard, normalizeCardType, isDefault } = require('../cardtype.js');

const HTML = '<p>Heart</p>';

describe('default card type', () => {
    test('shows only the converted HTML, like before', () => {
        assert.equal(renderCard(DEFAULT_CARD_TYPE, HTML), HTML);
        assert.equal(renderCard(DEFAULT_CARD_TYPE, ''), '');
    });

    test('is recognized as default', () => {
        assert.ok(isDefault(DEFAULT_CARD_TYPE));
        assert.ok(!isDefault({ ...DEFAULT_CARD_TYPE, css: '.card {}' }));
    });

    test('back side: front, answer line, then the Back field placeholder', () => {
        const out = renderCard({ ...DEFAULT_CARD_TYPE, side: 'back' }, HTML);
        assert.match(out, /^<p>Heart<\/p>\s*<hr id=answer>\s*<span[^>]*>\(Back\)<\/span>$/);
    });
});

describe('templates', () => {
    const type = {
        front: '<div class="q">{{Question}}</div>{{#Hint}}<i>{{hint:Hint}}</i>{{/Hint}}',
        back: '{{FrontSide}}<hr id=answer><div class="a">{{Answer}}</div>{{^Extra}}<p>no extra</p>{{/Extra}}',
        css: '.card { color: red }',
        field: 'Answer',
        side: 'back'
    };

    test('field names in order, without special names', () => {
        assert.deepEqual(fieldNames({ ...type, back: type.back + '{{Tags}}{{Deck}}' }), ['Question', 'Hint', 'Answer', 'Extra']);
    });

    test('the converted HTML goes in the chosen field, other fields are placeholders', () => {
        const out = renderCard(type, HTML);
        assert.match(out, /<div class="q"><span[^>]*>\(Question\)<\/span><\/div>/);
        assert.match(out, /<div class="a"><p>Heart<\/p><\/div>/);
        assert.match(out, /<a class="hint" href="#">Show Hint<\/a>/);
    });

    test('{{^Field}} sections show only for an empty field', () => {
        assert.doesNotMatch(renderCard(type, HTML), /no extra/);
        assert.match(renderCard({ ...type, field: 'Extra' }, ''), /no extra/);
    });

    test('{{#Field}} sections hide when the chosen field is empty', () => {
        const t = { front: 'A{{#Answer}}[{{Answer}}]{{/Answer}}B', field: 'Answer', side: 'front' };
        assert.equal(renderCard(t, ''), 'AB');
        assert.equal(renderCard(t, 'x'), 'A[x]B');
    });

    test('nested sections', () => {
        const t = { front: '{{#A}}a{{#Answer}}b{{/Answer}}{{^Answer}}c{{/Answer}}{{/A}}', field: 'Answer', side: 'front' };
        assert.equal(renderCard(t, 'x'), 'ab');
        assert.equal(renderCard(t, ''), 'ac');
    });

    test('front side never shows {{FrontSide}}', () => {
        assert.equal(renderCard({ front: '{{FrontSide}}{{Answer}}', field: 'Answer', side: 'front' }, 'x'), 'x');
    });

    test('empty template: just the content', () => {
        assert.equal(renderCard({ front: '  ', field: 'X', side: 'front' }, HTML), HTML);
    });

    test('special characters in the HTML are inserted as is', () => {
        assert.equal(renderCard({ front: '{{F}}', field: 'F' }, 'cost: $& $1'), 'cost: $& $1');
    });
});

describe('filters', () => {
    test('cloze: card 1 hidden on the front, shown on the back', () => {
        const t = { front: '{{cloze:Text}}', back: '{{cloze:Text}}', field: 'Text' };
        const html = 'The {{c1::heart::organ}} pumps {{c2::blood}}';
        assert.equal(renderCard({ ...t, side: 'front' }, html), 'The <span class="cloze">[organ]</span> pumps blood');
        assert.equal(renderCard({ ...t, side: 'back' }, html), 'The <span class="cloze">heart</span> pumps blood');
    });

    test('text: strips the HTML', () => {
        assert.equal(renderCard({ front: '{{text:F}}', field: 'F' }, '<b>a</b> &lt; b &amp; c'), 'a &lt; b &amp; c');
    });

    test('type: an answer box on the front', () => {
        assert.match(renderCard({ front: '{{type:F}}', field: 'F' }, 'x'), /<input type="text" id="typeans"/);
    });

    test('tts is not rendered', () => {
        assert.equal(renderCard({ front: '{{tts en_US:F}}{{F}}', field: 'F' }, 'x'), 'x');
    });
});

describe('normalizeCardType', () => {
    test('fills missing keys with the defaults', () => {
        const ct = normalizeCardType({ css: '.card{}' });
        assert.equal(ct.front, DEFAULT_CARD_TYPE.front);
        assert.equal(ct.css, '.card{}');
        assert.equal(ct.side, 'front');
    });

    test('rejects what is not a card type', () => {
        assert.throws(() => normalizeCardType(null));
        assert.throws(() => normalizeCardType([]));
        assert.throws(() => normalizeCardType({ front: 42 }));
        assert.throws(() => normalizeCardType({ css: 'x'.repeat(200001) }));
    });

    test('trims the name and only accepts front/back sides', () => {
        const ct = normalizeCardType({ name: '  My type  ', side: 'other' });
        assert.equal(ct.name, 'My type');
        assert.equal(ct.side, 'front');
    });
});
