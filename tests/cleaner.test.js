'use strict';

const { test, describe } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { JSDOM } = require('jsdom');

globalThis.DOMParser = new JSDOM('').window.DOMParser;

const {
    cleanWordHtml, prepareClipboardHtml, sanitizeHtml, textToHtml, parseStyle, DEFAULT_OPTIONS
} = require('../cleaner.js');

const fixture = fs.readFileSync(path.join(__dirname, 'fixtures', 'word-clipboard.html'), 'utf8');

/** Run the same pipeline as the page: paste → prepare → clean. */
function convert(html, options) {
    return cleanWordHtml(prepareClipboardHtml(html), options);
}

function dom(html) {
    return new JSDOM(`<body>${html}</body>`).window.document;
}

describe('full Word clipboard sample', () => {
    const { html, localImages } = convert(fixture);
    const doc = dom(html);

    test('removes Word-only markup', () => {
        assert.doesNotMatch(html, /mso-/i);
        assert.doesNotMatch(html, /class=/i);
        assert.doesNotMatch(html, /lang=/i);
        assert.doesNotMatch(html, /valign=/i);
        assert.doesNotMatch(html, /cellspacing|cellpadding|border=/i);
        assert.doesNotMatch(html, /<o:p|<\/o:p>|<v:|<!--|<!\[/i);
        assert.doesNotMatch(html, /<a\b/i, 'bookmark anchors are unwrapped');
        assert.doesNotMatch(html, /windowtext/i);
        assert.doesNotMatch(html, /StartFragment/);
    });

    test('bug 1: every table gets the border style', () => {
        const tables = doc.querySelectorAll('table');
        assert.equal(tables.length, 2);
        for (const table of tables) {
            const style = table.getAttribute('style');
            assert.match(style, /border-collapse: collapse/);
            assert.match(style, /width: 100%/);
            assert.match(style, /border: 1px solid currentColor/);
            assert.doesNotMatch(style, /border: none/);
        }
    });

    test('bug 4: styles defined by Word classes are kept inline', () => {
        const title = doc.querySelector('p');
        assert.equal(title.textContent.trim(), 'Heart anatomy');
        assert.match(title.getAttribute('style'), /color: #C00000/);
        assert.match(title.getAttribute('style'), /font-weight: bold/);
    });

    test('inline styles win over class styles', () => {
        const cellP = doc.querySelector('td p');
        // class: margin-bottom 8pt, inline: margin-bottom 0 → all four sides are 0
        assert.match(cellP.getAttribute('style'), /^margin: 0;/);
        assert.doesNotMatch(cellP.getAttribute('style'), /8\.0pt/);
    });

    test('bug 3: runs of &nbsp; are collapsed, empty paragraphs are kept', () => {
        assert.match(doc.body.textContent, /Role in the circulaton/);
        const empty = Array.from(doc.querySelectorAll('p')).find(p => p.textContent === ' ');
        assert.ok(empty, 'the blank Word paragraph keeps a single &nbsp;');
    });

    test('bug 3: span without attributes are unwrapped', () => {
        assert.doesNotMatch(html, /<span>/);
        assert.doesNotMatch(html, /<span[^>]*><\/span>/);
    });

    test('fake Word bullets and numbers become clean text', () => {
        const texts = Array.from(doc.querySelectorAll('p')).map(p => p.textContent);
        assert.ok(texts.includes('• Right atrium'), texts.join(' | '));
        assert.ok(texts.includes('2. Second step'), texts.join(' | '));
        assert.doesNotMatch(html, /Symbol/);
        assert.doesNotMatch(html, /Times New Roman/);
    });

    test('duplicated line break of !supportLineBreakNewLine is removed', () => {
        const p = Array.from(doc.querySelectorAll('p')).find(el => el.textContent.startsWith('Line one'));
        assert.equal(p.querySelectorAll('br').length, 1);
    });

    test('alignment attribute becomes text-align', () => {
        const centered = Array.from(doc.querySelectorAll('p')).find(p => p.textContent.startsWith('Role'));
        assert.match(centered.getAttribute('style'), /text-align: center/);
        assert.equal(centered.getAttribute('align'), null);
    });

    test('images: local file images are reported, size attributes kept', () => {
        assert.equal(localImages, 1);
        const img = doc.querySelector('img');
        assert.equal(img.getAttribute('width'), '133');
        assert.equal(img.getAttribute('height'), '67');
        assert.equal(img.getAttribute('v:shapes'), null);
    });

    test('default options remove fonts and font sizes but keep colors and highlights', () => {
        assert.doesNotMatch(html, /font-family|font-size|Calibri/);
        assert.match(html, /color: #2F5496/);
        assert.match(html, /background: yellow/);
        assert.match(html, /<b>Chamber<\/b>/);
        assert.match(html, /<i>Left ventricle<\/i>/);
    });

    test('output has one block per line', () => {
        assert.match(html, /<\/p>\n/);
        assert.match(html, /<\/tr>\n/);
    });
});

describe('cleaning options', () => {
    const sample = '<p style="font-family:Arial;font-size:14pt;color:red;background:yellow;font-weight:bold;font-style:italic;text-decoration:underline">' +
        '<b>B</b> <strong>S</strong> <i>I</i> <em>E</em> <u>U</u></p>';

    test('keep fonts and sizes when asked', () => {
        const { html } = cleanWordHtml(sample, { keepFonts: true, keepFontSizes: true });
        assert.match(html, /font-family: Arial/);
        assert.match(html, /font-size: 14pt/);
    });

    test('drop text colors', () => {
        const { html } = cleanWordHtml(sample, { keepColors: false });
        assert.doesNotMatch(html, /color: red/);
        assert.match(html, /background: yellow/);
    });

    test('drop highlights and backgrounds', () => {
        const { html } = cleanWordHtml(sample, { keepHighlights: false });
        assert.doesNotMatch(html, /background/);
        assert.match(html, /color: red/);
    });

    test('drop bold, italic and underline', () => {
        const { html } = cleanWordHtml(sample, { keepBold: false, keepItalic: false, keepUnderline: false });
        assert.doesNotMatch(html, /<(b|strong|i|em|u)>/);
        assert.doesNotMatch(html, /font-weight|font-style|text-decoration/);
        assert.match(html, /B S I E U/);
    });

    test('keep bold, italic and underline by default', () => {
        const { html } = cleanWordHtml(sample);
        assert.match(html, /<b>B<\/b> <strong>S<\/strong> <i>I<\/i> <em>E<\/em> <u>U<\/u>/);
    });

    test('keep the Word table style', () => {
        const { html } = cleanWordHtml('<table style="border:none"><tr><td>x</td></tr></table>', { keepTableStyle: true });
        assert.doesNotMatch(html, /border-collapse|100%/);
        assert.match(html, /border: none/);
    });

    test('space after paragraphs is removed by default and merged into the margin', () => {
        const { html } = cleanWordHtml('<p style="margin:0cm 0cm 8.0pt 0cm;line-height:107%">a</p><p>b</p><p style="margin-top:6pt">c</p>');
        const ps = dom(html).querySelectorAll('p');
        assert.equal(ps[0].getAttribute('style'), 'margin: 0; line-height: 107%');
        assert.equal(ps[1].getAttribute('style'), 'margin-bottom: 0');
        assert.equal(ps[2].getAttribute('style'), 'margin-top: 6pt; margin-bottom: 0');
    });

    test('keep the space after paragraphs', () => {
        const { html } = cleanWordHtml('<p style="margin:0cm 0cm 8.0pt 0cm">a</p><p>b</p>', { keepParagraphSpacing: true });
        const ps = dom(html).querySelectorAll('p');
        assert.equal(ps[0].getAttribute('style'), 'margin: 0 0 8.0pt');
        assert.equal(ps[1].getAttribute('style'), null);
    });

    test('removing paragraph spacing only touches paragraphs', () => {
        const { html } = cleanWordHtml('<div style="margin:0 0 8pt">a</div>');
        assert.match(html, /margin: 0 0 8pt/);
    });

    test('default options are frozen and all named keep…', () => {
        assert.ok(Object.isFrozen(DEFAULT_OPTIONS));
        for (const key of Object.keys(DEFAULT_OPTIONS)) assert.match(key, /^keep[A-Z]/);
    });
});

describe('security', () => {
    const evil = '<p onclick="alert(1)">x</p><img src="x" onerror="alert(1)"><script>alert(1)</script>' +
        '<a href="javascript:alert(1)">link</a><a href="https://ankiweb.net">ok</a>' +
        '<iframe src="https://example.com"></iframe><svg onload="alert(1)"></svg>' +
        '<p style="width: expression(alert(1))">y</p><img src="data:text/html;base64,PHNjcmlwdD4=">';

    for (const [name, fn] of [['sanitizeHtml', sanitizeHtml], ['prepareClipboardHtml', prepareClipboardHtml],
        ['cleanWordHtml', h => cleanWordHtml(h).html]]) {
        test(`${name} removes scripts, handlers and dangerous URLs`, () => {
            const html = fn(evil);
            assert.doesNotMatch(html, /onclick|onerror|onload|<script|<iframe|<svg|javascript:|expression|data:text/i);
            assert.match(html, /href="https:\/\/ankiweb\.net"/);
        });
    }

    test('data: images are allowed', () => {
        const html = sanitizeHtml('<img src="data:image/png;base64,AAAA">');
        assert.match(html, /src="data:image\/png;base64,AAAA"/);
    });
});

describe('plain text', () => {
    test('bug 5: keeps line breaks and escapes HTML characters', () => {
        assert.equal(textToHtml('a < b & c\r\nline 2\nline 3'), 'a &lt; b &amp; c<br>line 2<br>line 3');
    });

    test('plain text survives the cleaner', () => {
        const { html } = cleanWordHtml(textToHtml('<b>not bold</b>\nnext'));
        assert.equal(html, '&lt;b&gt;not bold&lt;/b&gt;<br>next');
    });
});

describe('style shortening', () => {
    test('margin longhands are merged, 4-value shorthands reduced', () => {
        const { html } = cleanWordHtml('<div style="margin-top:0;margin-right:1pt;margin-bottom:0;margin-left:1pt;padding:0cm 5.4pt 0cm 5.4pt">x</div>');
        assert.match(html, /style="margin: 0 1pt; padding: 0 5\.4pt"/);
    });

    test('incomplete longhands are left alone', () => {
        const { html } = cleanWordHtml('<div style="margin-top:0;margin-bottom:4pt">x</div>');
        assert.match(html, /margin-top: 0; margin-bottom: 4pt/);
    });
});

describe('style parser', () => {
    test('handles quotes and parentheses containing semicolons', () => {
        assert.deepEqual(
            parseStyle('font-family:"A;B",serif; background:url(data:image/png;base64,xx);COLOR:Red'),
            [['font-family', '"A;B",serif'], ['background', 'url(data:image/png;base64,xx)'], ['color', 'Red']]
        );
    });
});
