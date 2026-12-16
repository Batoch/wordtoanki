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

    test('fake Word bullets and numbers become real lists', () => {
        const items = Array.from(doc.querySelectorAll('li')).map(li => `${li.parentElement.tagName}:${li.textContent}`);
        assert.deepEqual(items, ['UL:Right atrium', 'OL:Second step']);
        assert.match(html, /<ul style="text-align: left">/);
        assert.equal(doc.querySelector('ol').getAttribute('start'), '2');
        assert.doesNotMatch(html, /Symbol/);
        assert.doesNotMatch(html, /Times New Roman/);
        assert.doesNotMatch(html, /data-w2a|text-indent/);
    });

    test('keepListLayout: fake Word bullets and numbers stay clean text, as before', () => {
        const old = dom(convert(fixture, { keepListLayout: true }).html);
        const texts = Array.from(old.querySelectorAll('p')).map(p => p.textContent);
        assert.ok(texts.includes('• Right atrium'), texts.join(' | '));
        assert.ok(texts.includes('2. Second step'), texts.join(' | '));
        assert.equal(old.querySelectorAll('ul, ol, li').length, 0);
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

// What Word puts on the clipboard for nested lists (Windows: conditional
// comments; Word for Mac: only the mso-list:Ignore spans).
const MARK = (font, marker) => `<![if !supportLists]><span style='font-family:${font}'><span style='mso-list:Ignore'>${marker}` +
    `<span style='font:7.0pt "Times New Roman"'>&nbsp;&nbsp;&nbsp;&nbsp; </span></span></span><![endif]>`;
const ITEM = (list, level, marker, text, font = 'Symbol') =>
    `<p class=MsoListParagraphCxSpMiddle style='margin-left:${18 + 36 * level}.0pt;text-indent:-18.0pt;mso-list:${list} level${level} lfo1'>` +
    `${MARK(font, marker)}${text}<o:p></o:p></p>\n`;
const WORD_LISTS =
    ITEM('l0', 1, '·', 'Heart') +
    ITEM('l0', 2, 'o', 'Atria', '"Courier New"') +
    ITEM('l0', 2, 'o', 'Ventricles', '"Courier New"') +
    ITEM('l0', 1, '·', '<b>Lungs</b>') +
    `<p class=MsoNormal>Between</p>\n` +
    ITEM('l1', 1, '1.', 'First', 'Calibri') +
    ITEM('l1', 2, 'a.', 'Sub', 'Calibri') +
    ITEM('l1', 1, '2.', 'Second', 'Calibri') +
    ITEM('l2', 1, 'iii.', 'Roman', 'Calibri');

const TOP = 'text-align: left';

describe('Word lists', () => {
    test('nested bullets and numbers become nested <ul>/<ol>', () => {
        const { html } = convert(WORD_LISTS);
        const compact = html.replace(/\n/g, '');
        assert.equal(compact,
            `<ul style="${TOP}"><li>Heart<ul><li>Atria</li><li>Ventricles</li></ul></li><li><b>Lungs</b></li></ul>` +
            '<p style="margin-bottom: 0">Between</p>' +
            `<ol style="${TOP}"><li>First<ol type="a"><li>Sub</li></ol></li><li>Second</li></ol>` +
            `<ol type="i" start="3" style="${TOP}"><li>Roman</li></ol>`);
    });

    test('Word for Mac (no conditional comments) gives the same lists', () => {
        const mac = WORD_LISTS.replace(/<!\[if !supportLists\]>|<!\[endif\]>/g, '');
        assert.equal(convert(mac).html, convert(WORD_LISTS).html);
    });

    test('keepListLayout keeps the typed markers in indented paragraphs', () => {
        const { html } = convert(WORD_LISTS, { keepListLayout: true });
        assert.doesNotMatch(html, /<(ul|ol|li)\b/);
        assert.match(html, /<p style="margin-bottom: 0; margin-left: 54\.0pt; text-indent: -18\.0pt">•&nbsp;Heart<\/p>/);
        assert.match(html, />◦&nbsp;Atria</);
        assert.match(html, />a\.&nbsp;Sub</);
    });

    test('numbered headings stay headings', () => {
        const { html } = convert(`<h1 style='mso-list:l0 level1 lfo1'>${MARK('Calibri', '1.')}Introduction</h1>`);
        assert.match(html, /^<h1>1\.&nbsp;Introduction<\/h1>$/);
    });

    test('other bullets keep their symbol', () => {
        const { html } = convert(ITEM('l0', 1, 'Ø', 'Arrow', 'Wingdings'));
        assert.match(html, /<ul style="list-style-type: &quot;➢ &quot;; text-align: left"><li>Arrow<\/li>/);
    });
});

// What Google Docs puts on the clipboard.
const GDOCS = '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1234">' +
    '<p dir="ltr" style="line-height:1.38;margin-top:0pt;margin-bottom:0pt;"><span style="font-size:11pt;font-family:Arial,sans-serif;' +
    'color:#000000;background-color:transparent;font-weight:400;font-style:normal;font-variant:normal;text-decoration:none;' +
    'vertical-align:baseline;white-space:pre;white-space:pre-wrap;">Plain </span><span style="font-size:11pt;color:#000000;' +
    'background-color:transparent;font-weight:700;font-style:normal;">bold</span><span style="color:#ff0000;font-weight:400;' +
    'font-style:italic;">red</span></p>' +
    '<ul style="margin-top:0;margin-bottom:0;padding-inline-start:48px;"><li dir="ltr" style="list-style-type:disc;font-size:11pt;' +
    'color:#000000;background-color:transparent;font-weight:400;" aria-level="1"><p dir="ltr" role="presentation" ' +
    'style="line-height:1.38;margin-top:0pt;margin-bottom:0pt;"><span style="color:#000000;font-weight:400;">Item</span></p></li></ul>' +
    '<div dir="ltr" style="margin-left:0pt;"><table style="border:none;border-collapse:collapse;"><tbody><tr>' +
    '<td style="border-left:solid #000000 1pt;border-right:solid #000000 1pt;vertical-align:top;padding:5pt;">' +
    '<p dir="ltr" style="line-height:1.2;margin-top:0pt;margin-bottom:0pt;"><span style="color:#000000;">Cell</span></p></td></tr></tbody></table></div></b>';

describe('Google Docs', () => {
    const { html, blackText } = convert(GDOCS);

    test('the fake <b style="font-weight:normal"> wrapper is gone', () => {
        assert.doesNotMatch(html, /<b\b[^>]*font-weight: normal|<b style/);
        assert.match(html, /^<p/);
    });

    test('declarations that restate the default are dropped', () => {
        assert.doesNotMatch(html, /font-weight: 400|font-style: normal|font-variant|text-decoration: none|vertical-align: baseline|white-space|transparent/);
        assert.match(html, /<span style="font-weight: 700">bold<\/span>/);
        assert.match(html, /<span style="color: #ff0000; font-style: italic">red<\/span>/);
    });

    test('list items are not wrapped in paragraphs', () => {
        assert.match(html, /<li style="line-height: 1\.38">Item<\/li>/);
    });

    test('black text and borders follow the card color', () => {
        assert.doesNotMatch(html, /#000000/);
        assert.match(html, /border-left: solid currentColor 1pt/);
        assert.equal(blackText, 0);
    });
});

describe('black text', () => {
    const sample = '<p style="color:black">a</p><p style="color:#000000">b</p><p style="color:rgb(0, 0, 0)">c</p>' +
        '<p style="color:#2F5496">blue</p><table><tr><td style="border:solid black 1.0pt">d</td></tr></table>';

    test('is automatic by default (readable in night mode)', () => {
        const { html, blackText } = cleanWordHtml(sample);
        assert.doesNotMatch(html, /black|#000000|rgb\(0/);
        assert.match(html, /color: #2F5496/);
        assert.match(html, /border: solid currentColor 1\.0pt/);
        assert.equal(blackText, 0);
    });

    test('keepBlackText keeps it and reports it', () => {
        const { html, blackText } = cleanWordHtml(sample, { keepBlackText: true });
        assert.match(html, /color: black/);
        assert.match(html, /color: #000000/);
        assert.match(html, /border: solid black 1\.0pt/);
        assert.equal(blackText, 4);
    });

    test('nothing to report when colors are not kept', () => {
        const { blackText } = cleanWordHtml('<p style="color:black">a</p>', { keepBlackText: true, keepColors: false });
        assert.equal(blackText, 0);
    });
});

describe('Word compatibility of the default-value cleanup', () => {
    test('"normal" that undoes an inherited style is kept', () => {
        const { html } = cleanWordHtml(
            '<h1><span style="font-weight:normal">light title</span></h1>' +
            '<p style="font-weight:bold">B <span style="font-weight:normal">n</span></p>' +
            '<p><i>I <span style="font-style:normal">n</span></i></p>' +
            '<p><a href="https://x.org"><span style="text-decoration:none">link</span></a></p>' +
            '<p><sup>2<span style="vertical-align:baseline">n</span></sup></p>');
        assert.match(html, /<h1><span style="font-weight: normal">light title<\/span><\/h1>/);
        assert.match(html, /B <span style="font-weight: normal">n<\/span>/);
        assert.match(html, /<span style="font-style: normal">n<\/span>/);
        assert.match(html, /<span style="text-decoration: none">link<\/span>/);
        assert.match(html, /<span style="vertical-align: baseline">n<\/span>/);
    });

    test('table cell alignment and real bold are untouched', () => {
        const { html } = cleanWordHtml('<table><tr><td style="vertical-align:baseline"><b>x</b></td></tr></table>');
        assert.match(html, /<td style="vertical-align: baseline"><b>x<\/b><\/td>/);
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
