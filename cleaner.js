/*
 * Word → Anki HTML cleaning engine.
 *
 * Pure DOM logic, no UI: works in the browser (window.WordCleaner) and in
 * Node (module.exports) as long as a DOMParser is available on globalThis
 * (the tests provide one from jsdom).
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.WordCleaner = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const ELEMENT = 1;
    const TEXT = 3;
    const COMMENT = 8;

    // Every option says what to keep from Word (true = keep it as in Word).
    const DEFAULT_OPTIONS = Object.freeze({
        keepFonts: false,            // font-family (and the `font` shorthand)
        keepFontSizes: false,        // font-size (and the `font` shorthand)
        keepColors: true,            // text color
        keepBlackText: false,        // false: black text/borders follow the card color (readable in night mode)
        keepHighlights: true,        // background / highlight / cell shading
        keepBold: true,
        keepItalic: true,
        keepUnderline: true,
        keepParagraphSpacing: false, // Word's space after paragraphs (8pt by default)
        keepListLayout: false,       // false: Word's typed bullets/numbers become real <ul>/<ol> lists
        keepTableStyle: false        // false: collapse + outer border + full width on every table
    });

    // Elements dropped together with their content.
    const DROP_TAGS = new Set([
        'script', 'style', 'meta', 'link', 'title', 'base', 'xml', 'iframe', 'frame',
        'frameset', 'object', 'embed', 'applet', 'form', 'input', 'button', 'select',
        'textarea', 'svg', 'math', 'noscript', 'template', 'audio', 'video', 'source', 'head'
    ]);

    // Attributes kept by the cleaner (everything else is removed).
    const KEEP_ATTRS = {
        '*': ['style'],
        td: ['colspan', 'rowspan'],
        th: ['colspan', 'rowspan'],
        img: ['src', 'alt', 'width', 'height'],
        a: ['href'],
        ol: ['start', 'type']
    };

    const ALIGN_TAGS = new Set(['p', 'div', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'td', 'th']);
    const INLINE_FORMAT_TAGS = new Set(['span', 'font', 'b', 'strong', 'i', 'em', 'u', 'a']);
    const BLOCK_CONTAINERS = new Set(['table', 'thead', 'tbody', 'tfoot', 'tr', 'ul', 'ol', 'body']);
    const BLOCK_TAGS = new Set(['p', 'div', 'table', 'ul', 'ol', 'li', 'td', 'th', 'tr', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'blockquote']);

    // Word-only CSS properties that mean nothing outside Word.
    const JUNK_PROP = /^(mso-|-ms-|tab-stops$|text-autospace$|layout-grid|punctuation-|text-underline$|page-break-|break-(before|after)$|orphans$|widows$|font-variant-ligatures$|text-justify-trim$)/;

    // Word fakes bullets with symbol-font characters.
    const BULLET_MAP = { '·': '•', '§': '▪', 'o': '◦', 'Ø': '➢', 'ü': '✓', 'v': '❖', 'q': '❑', 'ð': '➔' };

    // ---------------------------------------------------------------- helpers

    function parse(html) {
        if (typeof DOMParser === 'undefined') {
            throw new Error('WordCleaner needs a DOMParser (browser or jsdom).');
        }
        return new DOMParser().parseFromString(html || '', 'text/html');
    }

    function tagOf(el) {
        return el.nodeName.toLowerCase();
    }

    function unwrap(el) {
        const parent = el.parentNode;
        if (!parent) return;
        while (el.firstChild) parent.insertBefore(el.firstChild, el);
        parent.removeChild(el);
    }

    function elements(rootNode) {
        return Array.from(rootNode.querySelectorAll('*'));
    }

    function comments(rootNode) {
        const out = [];
        (function walk(node) {
            for (const child of Array.from(node.childNodes)) {
                if (child.nodeType === COMMENT) out.push(child);
                else if (child.nodeType === ELEMENT) walk(child);
            }
        })(rootNode);
        return out;
    }

    function textNodes(rootNode) {
        const out = [];
        (function walk(node) {
            for (const child of Array.from(node.childNodes)) {
                if (child.nodeType === TEXT) out.push(child);
                else if (child.nodeType === ELEMENT) walk(child);
            }
        })(rootNode);
        return out;
    }

    /** Split a style attribute into [prop, value] pairs, respecting quotes and parentheses. */
    function parseStyle(styleText) {
        const decls = [];
        let buf = '';
        let quote = null;
        let depth = 0;
        const flush = () => {
            const i = buf.indexOf(':');
            if (i > 0) {
                const prop = buf.slice(0, i).trim().toLowerCase();
                const value = buf.slice(i + 1).trim();
                if (prop && value) decls.push([prop, value]);
            }
            buf = '';
        };
        for (const ch of String(styleText || '')) {
            if (quote) {
                if (ch === quote) quote = null;
            } else if (ch === '"' || ch === "'") {
                quote = ch;
            } else if (ch === '(') {
                depth++;
            } else if (ch === ')') {
                depth = Math.max(0, depth - 1);
            } else if (ch === ';' && depth === 0) {
                flush();
                continue;
            }
            buf += ch;
        }
        flush();
        return decls;
    }

    function serializeStyle(decls) {
        return decls.map(([p, v]) => `${p}: ${v}`).join('; ');
    }

    /** Replace a property (or add it at the end). */
    function setDecl(decls, prop, value) {
        const out = decls.filter(([p]) => p !== prop);
        out.push([prop, value]);
        return out;
    }

    function isSafeUrl(url, { allowDataImage = false } = {}) {
        const u = String(url || '').trim().replace(/[\u0000-\u001f\s]+/g, '').toLowerCase();
        if (u.startsWith('javascript:') || u.startsWith('vbscript:')) return false;
        if (u.startsWith('data:')) return allowDataImage && /^data:image\/(png|jpe?g|gif|webp|bmp)[;,]/.test(u);
        return true;
    }

    function escapeHtml(text) {
        return String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    const styleOf = el => parseStyle(el.getAttribute('style'));

    /** The value of `prop` in the element's own style attribute (lowercase), or ''. */
    function ownValue(el, prop) {
        let value = '';
        for (const [p, v] of styleOf(el)) if (p === prop) value = v.trim().toLowerCase();
        return value;
    }

    /** Does an ancestor of `el` (inside the body) pass `test`? */
    function inherited(el, test) {
        for (let a = el.parentElement; a && tagOf(a) !== 'body' && tagOf(a) !== 'html'; a = a.parentElement) {
            if (test(a)) return true;
        }
        return false;
    }

    const isBoldEl = a => {
        const w = ownValue(a, 'font-weight');
        if (w) return /bold/.test(w) || parseInt(w, 10) >= 600;
        return /^(b|strong|th|h[1-6])$/.test(tagOf(a));
    };
    const isItalicEl = a => {
        const s = ownValue(a, 'font-style');
        if (s) return s !== 'normal';
        return /^(i|em|cite|var|dfn|address)$/.test(tagOf(a));
    };
    const isDecoratedEl = a => {
        const d = ownValue(a, 'text-decoration') || ownValue(a, 'text-decoration-line');
        if (d) return d !== 'none';
        return /^(u|ins|s|strike|del)$/.test(tagOf(a)) || (tagOf(a) === 'a' && a.hasAttribute('href'));
    };
    const isRaisedEl = a => {
        const v = ownValue(a, 'vertical-align');
        if (v) return v !== 'baseline';
        return /^(sub|sup)$/.test(tagOf(a));
    };

    /**
     * Declarations that only restate the default (Google Docs writes them on
     * every run of text: font-weight:400, font-style:normal…). They are
     * removed unless an ancestor changes that default, so Word's
     * "font-weight:normal inside a bold heading" keeps working.
     */
    function isRedundant(el, tag, prop, value) {
        const v = value.trim().toLowerCase();
        if (prop === 'background-color' || prop === 'background') return v === 'transparent' || v === 'none';
        if (prop === 'font-weight') return (v === 'normal' || v === '400') && !inherited(el, isBoldEl);
        if (prop === 'font-style') return v === 'normal' && !inherited(el, isItalicEl);
        if (prop === 'text-decoration' || prop === 'text-decoration-line') return v === 'none' && !inherited(el, isDecoratedEl);
        if (prop === 'vertical-align') return v === 'baseline' && INLINE_FORMAT_TAGS.has(tag) && !inherited(el, isRaisedEl);
        if (/^font-variant/.test(prop)) {
            return v === 'normal' && !inherited(el, a => styleOf(a).some(([p, w]) => /^font-variant/.test(p) && w.trim().toLowerCase() !== 'normal'));
        }
        if (prop === 'white-space') {
            if (el.closest('pre')) return false;
            // The cleaner collapses spaces anyway; "normal" only matters under a nowrap ancestor.
            return /^(pre|pre-wrap|pre-line|break-spaces)$/.test(v) || (v === 'normal' && !inherited(el, a => !!ownValue(a, 'white-space')));
        }
        return false;
    }

    // Black, written in any of the ways Word and Google Docs use.
    const BLACK = /^(black|#000|#000000|#000000ff|rgba?\(\s*0\s*,\s*0\s*,\s*0\s*(,\s*(1|1\.0+|100%)\s*)?\))$/i;
    const BLACK_IN_VALUE = /(^|[\s,])(black|#000000|#000|rgb\(\s*0\s*,\s*0\s*,\s*0\s*\))(?=$|[\s,;])/gi;

    // ------------------------------------------------------------- sanitizing

    /** Remove anything that could run code or load active content. */
    function sanitizeTree(rootNode) {
        for (const el of elements(rootNode)) {
            if (!el.parentNode) continue;
            if (DROP_TAGS.has(tagOf(el))) {
                el.parentNode.removeChild(el);
                continue;
            }
            for (const attr of Array.from(el.attributes)) {
                const name = attr.name.toLowerCase();
                if (name.startsWith('on') || name === 'srcset' || name === 'formaction' ||
                    name === 'xlink:href' || name === 'action' || name === 'srcdoc') {
                    el.removeAttribute(attr.name);
                } else if (name === 'href' && !isSafeUrl(attr.value)) {
                    el.removeAttribute(attr.name);
                } else if (name === 'src' && !isSafeUrl(attr.value, { allowDataImage: true })) {
                    el.removeAttribute(attr.name);
                } else if (name === 'style' && /expression\s*\(|javascript:|behavior\s*:|-moz-binding/i.test(attr.value)) {
                    el.removeAttribute(attr.name);
                }
            }
        }
    }

    // ----------------------------------------------------- Word class styles

    /**
     * Read Word's <style> block and return simple class rules:
     * [{ tag: 'p' | null, cls: 'msonormal', decls: [[prop, value], ...] }]
     * Only `.Class` and `tag.Class` selectors are supported (that is what Word emits).
     */
    function extractClassRules(doc) {
        const rules = [];
        for (const styleEl of Array.from(doc.querySelectorAll('style'))) {
            const css = (styleEl.textContent || '')
                .replace(/\/\*[\s\S]*?\*\//g, '')
                .replace(/<!--|-->/g, '');
            const re = /([^{}]+)\{([^{}]*)\}/g;
            let m;
            while ((m = re.exec(css))) {
                const selectors = m[1].trim();
                if (!selectors || selectors.startsWith('@')) continue;
                const decls = parseStyle(m[2]);
                if (!decls.length) continue;
                for (const sel of selectors.split(',')) {
                    const s = sel.trim().match(/^([a-z][a-z0-9]*)?\.([\w-]+)$/i);
                    if (s) rules.push({ tag: s[1] ? s[1].toLowerCase() : null, cls: s[2].toLowerCase(), decls });
                }
            }
        }
        return rules;
    }

    /** Copy class-based styles into inline style attributes (inline styles win). */
    function inlineClassStyles(doc) {
        const rules = extractClassRules(doc);
        if (!rules.length) return;
        for (const el of elements(doc.body)) {
            const classes = (el.getAttribute('class') || '').toLowerCase().split(/\s+/).filter(Boolean);
            if (!classes.length) continue;
            const tag = tagOf(el);
            let fromClasses = [];
            for (const rule of rules) {
                if (classes.includes(rule.cls) && (!rule.tag || rule.tag === tag)) {
                    for (const [p, v] of rule.decls) fromClasses = setDecl(fromClasses, p, v);
                }
            }
            if (!fromClasses.length) continue;
            let merged = fromClasses;
            for (const [p, v] of parseStyle(el.getAttribute('style'))) merged = setDecl(merged, p, v);
            el.setAttribute('style', serializeStyle(merged));
        }
    }

    // ------------------------------------------------------------ public API

    /**
     * Prepare freshly pasted clipboard HTML for display in the input area:
     * keeps only the body, inlines Word's class styles (so they survive the
     * cleaning later) and removes anything dangerous.
     */
    function prepareClipboardHtml(html) {
        const doc = parse(html);
        inlineClassStyles(doc);
        sanitizeTree(doc.body);
        return doc.body.innerHTML.trim();
    }

    /** Remove dangerous markup only (no Word cleanup). */
    function sanitizeHtml(html) {
        const doc = parse(html);
        sanitizeTree(doc.body);
        return doc.body.innerHTML.trim();
    }

    /** Plain text → HTML that keeps line breaks and shows `<`, `&`… literally. */
    function textToHtml(text) {
        return String(text || '')
            .replace(/\r\n?/g, '\n')
            .split('\n')
            .map(escapeHtml)
            .join('<br>');
    }

    /**
     * Word list paragraph that holds `node`: a <p> whose style says which list
     * and level it belongs to (`mso-list: l0 level2 lfo1`). Headings stay as
     * they are: numbered headings are titles, not lists.
     */
    function listParagraph(node) {
        const p = node.parentElement && node.parentElement.closest('p');
        if (!p || !/\blevel\d+/i.test(ownValue(p, 'mso-list'))) return null;
        return p;
    }

    /** Word's typed marker → a text label (old behaviour) or a list item marker. */
    function placeMarker(body, opts, node, marker, insertText) {
        const p = !opts.keepListLayout && marker ? listParagraph(node) : null;
        if (p) {
            if (!p.hasAttribute('data-w2a-marker')) p.setAttribute('data-w2a-marker', marker);
            return;
        }
        const label = BULLET_MAP[marker] || marker;
        insertText(body.ownerDocument.createTextNode(label ? label + '\u00a0' : ''));
    }

    /** Handle Word's <![if !supportLists]> … <![endif]> fake bullets and similar blocks. */
    function processConditionalBlocks(body, opts) {
        for (const start of comments(body)) {
            if (!start.parentNode) continue;
            const kind = (start.data || '').trim().match(/^\[if !(\w+)\]$/i);
            if (!kind) continue;

            const between = [];
            let end = null;
            for (let n = start.nextSibling; n; n = n.nextSibling) {
                if (n.nodeType === COMMENT && /^\[endif\]$/i.test((n.data || '').trim())) { end = n; break; }
                between.push(n);
            }
            if (!end) continue;

            const type = kind[1].toLowerCase();
            const parent = start.parentNode;
            if (type === 'supportlists') {
                const raw = between.map(n => n.textContent).join('');
                const marker = raw.replace(/[\s\u00a0]+/g, ' ').trim().split(' ')[0] || '';
                between.forEach(n => parent.removeChild(n));
                placeMarker(body, opts, end, marker, text => { if (text.data) parent.insertBefore(text, end); });
            } else if (type === 'supportlinebreaknewline') {
                // Word duplicates the final line break of a paragraph here.
                between.forEach(n => parent.removeChild(n));
            }
            // Other blocks (!vml, !supportEmptyParas…) keep their fallback content.
        }
        comments(body).forEach(c => c.parentNode.removeChild(c));

        // Same fake bullets without the conditional comments (e.g. Word for Mac).
        for (const el of Array.from(body.querySelectorAll('[style*="mso-list"]'))) {
            if (!el.parentNode) continue;
            const ignore = parseStyle(el.getAttribute('style'))
                .some(([p, v]) => p === 'mso-list' && /^ignore$/i.test(v));
            if (!ignore) continue;
            const marker = el.textContent.replace(/[\s\u00a0]+/g, ' ').trim().split(' ')[0] || '';
            // Also replace wrappers that only hold the marker (they carry the Symbol font).
            let target = el;
            while (target.parentNode && tagOf(target.parentNode) === 'span' &&
                   target.parentNode.textContent.trim() === el.textContent.trim()) {
                target = target.parentNode;
            }
            const parent = target.parentNode;
            placeMarker(body, opts, target, marker, text => parent.insertBefore(text, target));
            parent.removeChild(target);
        }
    }

    const ROMAN = { i: 1, v: 5, x: 10 };
    function romanValue(s) {
        let total = 0;
        const chars = s.toLowerCase().split('');
        chars.forEach((c, i) => {
            const v = ROMAN[c];
            total += v < (ROMAN[chars[i + 1]] || 0) ? -v : v;
        });
        return total;
    }

    /** "3." → numbered from 3, "b)" → letters from b, "·" → bullet… */
    function parseMarker(marker) {
        let m;
        if ((m = marker.match(/^\(?(\d+(?:\.\d+)*)[.)]?$/))) {
            return { ordered: true, type: '1', start: parseInt(m[1].split('.').pop(), 10) };
        }
        if ((m = marker.match(/^\(?([ivx]+)[.)]$/i))) {
            return { ordered: true, type: m[1] === m[1].toLowerCase() ? 'i' : 'I', start: romanValue(m[1]) };
        }
        if ((m = marker.match(/^\(?([a-z])[.)]$/i))) {
            const lower = m[1] === m[1].toLowerCase();
            return { ordered: true, type: lower ? 'a' : 'A', start: m[1].toLowerCase().charCodeAt(0) - 96 };
        }
        const bullet = BULLET_MAP[marker] || marker;
        return { ordered: false, type: bullet, start: 1 };
    }

    const DEFAULT_BULLETS = ['disc', 'circle', 'square'];
    const BULLET_STYLES = { '•': 'disc', '◦': 'circle', '▪': 'square', '■': 'square', '-': '"- "', '–': '"– "' };

    /**
     * Turn runs of marked Word list paragraphs into real nested <ul>/<ol>
     * lists. Levels come from `mso-list: lN levelM`; a new list starts when
     * the Word list, the kind (bullets / numbers) or the numbering changes.
     */
    function buildLists(body) {
        const doc = body.ownerDocument;
        const done = new Set();
        for (const first of Array.from(body.querySelectorAll('p[data-w2a-marker]'))) {
            if (done.has(first)) continue;
            const run = [];
            for (let n = first; n; n = n.nextSibling) {
                if (n.nodeType === TEXT && !n.data.trim()) continue;
                if (n.nodeType === ELEMENT && tagOf(n) === 'p' && n.hasAttribute('data-w2a-marker')) {
                    run.push(n);
                    done.add(n);
                    continue;
                }
                break;
            }
            const parent = first.parentNode;
            const anchor = doc.createTextNode('');
            parent.insertBefore(anchor, first);
            const stack = [];
            for (const p of run) {
                const info = parseMarker(p.getAttribute('data-w2a-marker'));
                const mso = ownValue(p, 'mso-list');
                const level = parseInt((mso.match(/level(\d+)/) || [0, 1])[1], 10);
                const id = (mso.match(/^\s*(l\d+)/) || [0, ''])[1];
                while (stack.length && stack[stack.length - 1].level > level) stack.pop();
                let top = stack[stack.length - 1];
                if (top && top.level === level &&
                    (top.ordered !== info.ordered || top.type !== info.type || (top.id !== id && stack.length === 1))) {
                    stack.pop(); // same level, different list: a new list next to it
                    top = stack[stack.length - 1];
                }
                if (!top || top.level < level) {
                    const list = doc.createElement(info.ordered ? 'ol' : 'ul');
                    const depth = stack.length; // 0 = outermost
                    if (info.ordered) {
                        if (info.type !== '1') list.setAttribute('type', info.type);
                        if (info.start !== 1) list.setAttribute('start', String(info.start));
                    } else {
                        const style = BULLET_STYLES[info.type] || `"${info.type.replace(/["\\]/g, '')} "`;
                        if (style !== DEFAULT_BULLETS[Math.min(depth, 2)]) list.setAttribute('style', `list-style-type: ${style}`);
                    }
                    if (top && top.lastLi) {
                        top.lastLi.appendChild(list);
                    } else {
                        // Anki centers cards by default: align the items left, as in Word
                        // (bullets would otherwise stay far left of centered text).
                        const style = list.getAttribute('style');
                        list.setAttribute('style', (style ? style + '; ' : '') + 'text-align: left');
                        parent.insertBefore(list, anchor);
                    }
                    top = { list, level, id, ordered: info.ordered, type: info.type, lastLi: null };
                    stack.push(top);
                }
                const li = doc.createElement('li');
                // The paragraph's look (color, alignment…) without Word's hanging indent.
                const decls = styleOf(p).filter(([prop]) => !/^(margin|padding|text-indent|mso-list)/.test(prop));
                if (decls.length) li.setAttribute('style', serializeStyle(decls));
                while (p.firstChild) li.appendChild(p.firstChild);
                top.list.appendChild(li);
                top.lastLi = li;
                parent.removeChild(p);
            }
            parent.removeChild(anchor);
        }
    }

    /**
     * Real lists from Google Docs / Word online wrap each item in a <p>:
     * unwrap it (its margins would space the items out in Anki) and drop
     * bullet styles that only restate the default.
     */
    function tidyListItems(body) {
        for (const li of Array.from(body.querySelectorAll('li'))) {
            const paragraphs = Array.from(li.children).filter(c => tagOf(c) === 'p');
            if (paragraphs.length === 1 && li.firstElementChild === paragraphs[0]) {
                const p = paragraphs[0];
                let decls = styleOf(li);
                for (const [prop, value] of styleOf(p)) {
                    if (!/^(margin|padding)/.test(prop)) decls = setDecl(decls, prop, value);
                }
                if (decls.length) li.setAttribute('style', serializeStyle(decls));
                unwrap(p);
            }
            const list = li.parentElement;
            const kind = ownValue(li, 'list-style-type');
            if (kind && list) {
                let depth = 0;
                for (let a = list.parentElement; a; a = a.parentElement) if (/^(ul|ol)$/.test(tagOf(a))) depth++;
                const usual = tagOf(list) === 'ol' ? 'decimal' : DEFAULT_BULLETS[Math.min(depth, 2)];
                if (kind === usual) {
                    const rest = styleOf(li).filter(([prop]) => prop !== 'list-style-type');
                    if (rest.length) li.setAttribute('style', serializeStyle(rest));
                    else li.removeAttribute('style');
                }
            }
        }
    }

    /** <b style="font-weight:normal"> (Google Docs wraps everything in one) is not bold. */
    function unboldFakeBold(body) {
        for (const el of Array.from(body.querySelectorAll('b, strong'))) {
            const w = ownValue(el, 'font-weight');
            if (w !== 'normal' && w !== '400') continue;
            const span = body.ownerDocument.createElement('span');
            const style = el.getAttribute('style');
            if (style) span.setAttribute('style', style);
            while (el.firstChild) span.appendChild(el.firstChild);
            el.parentNode.replaceChild(span, el);
        }
    }

    function cleanStyle(el, opts, counts) {
        const tag = tagOf(el);
        let decls = parseStyle(el.getAttribute('style'));

        const align = el.getAttribute('align');
        if (align && ALIGN_TAGS.has(tag) && !decls.some(([p]) => p === 'text-align')) {
            decls.push(['text-align', align.toLowerCase()]);
        }

        decls = decls.filter(([p, v]) => {
            if (JUNK_PROP.test(p)) return false;
            if (p === 'font' && (!opts.keepFonts || !opts.keepFontSizes)) return false;
            if (p === 'font-family' && !opts.keepFonts) return false;
            if (p === 'font-size' && !opts.keepFontSizes) return false;
            if (p === 'color' && !opts.keepColors) return false;
            if ((p === 'background' || p === 'background-color') && !opts.keepHighlights) return false;
            if (p === 'font-weight' && !opts.keepBold) return false;
            if (p === 'font-style' && !opts.keepItalic) return false;
            if ((p === 'text-decoration' || p === 'text-decoration-line') && !opts.keepUnderline && /underline/i.test(v)) return false;
            if (isRedundant(el, tag, p, v)) return false;
            if (p === 'color' && BLACK.test(v.replace(/\s*!important$/i, '').trim())) {
                if (!opts.keepBlackText) return false; // black = the card's own text color
                counts.black++;
            }
            return true;
        }).map(([p, v]) => {
            v = v.replace(/\bwindowtext\b/gi, 'currentColor');
            if (/^border/.test(p) && BLACK_IN_VALUE.test(v)) {
                BLACK_IN_VALUE.lastIndex = 0;
                if (opts.keepBlackText) counts.black++;
                else v = v.replace(BLACK_IN_VALUE, '$1currentColor');
            }
            BLACK_IN_VALUE.lastIndex = 0;
            return [p, v];
        });
        const compact = tag === 'p' && !opts.keepParagraphSpacing;
        decls = normalizeBox(decls, 'margin', compact ? { bottom: '0' } : null);
        decls = normalizeBox(decls, 'padding', null);

        if (tag === 'table' && !opts.keepTableStyle) {
            decls = setDecl(decls, 'border-collapse', 'collapse');
            decls = setDecl(decls, 'width', '100%');
            decls = setDecl(decls, 'border', '1px solid currentColor');
        }

        if (decls.length) el.setAttribute('style', serializeStyle(decls));
        else el.removeAttribute('style');
    }

    function cleanAttributes(el) {
        const keep = new Set([...KEEP_ATTRS['*'], ...(KEEP_ATTRS[tagOf(el)] || [])]);
        for (const attr of Array.from(el.attributes)) {
            if (!keep.has(attr.name.toLowerCase())) el.removeAttribute(attr.name);
        }
    }

    function isBlock(node) {
        return !!node && node.nodeType === ELEMENT && BLOCK_TAGS.has(tagOf(node));
    }

    function normalizeWhitespace(body) {
        for (const t of textNodes(body)) {
            if (t.parentNode.closest && t.parentNode.closest('pre')) continue;
            // HTML collapses ordinary whitespace anyway; Word wraps its source at ~80 chars.
            let s = t.data.replace(/[ \t\r\n]+/g, ' ');
            if (/^[ \u00a0]*$/.test(s)) {
                const parent = t.parentNode;
                const nearBlock = isBlock(t.previousSibling) || isBlock(t.nextSibling) ||
                    ((!t.previousSibling || !t.nextSibling) && BLOCK_TAGS.has(tagOf(parent)) && !s.includes('\u00a0'));
                if (BLOCK_CONTAINERS.has(tagOf(parent)) || (nearBlock && !s.includes('\u00a0'))) {
                    parent.removeChild(t);
                    continue;
                }
                s = s.includes('\u00a0') ? '\u00a0' : ' '; // keeps empty Word paragraphs visible
            } else {
                // Runs of non-breaking spaces used as padding → one space.
                s = s.replace(/[ \u00a0]*\u00a0[ \u00a0]*/g, m => (m.length > 1 ? ' ' : m));
            }
            t.data = s;
        }
    }

    function shortBox(t, r, b, l) {
        if (t === b && r === l) return t === r ? t : `${t} ${r}`;
        return r === l ? `${t} ${r} ${b}` : `${t} ${r} ${b} ${l}`;
    }

    const ZERO = /^[-+]?(0+\.?0*|\.0+)([a-z]+|%)?$/i;
    const SIDES = ['top', 'right', 'bottom', 'left'];

    /**
     * Merge margin/padding declarations into one short declaration
     * (`margin-top…left` → `margin: 0 0 8pt`), optionally overriding sides.
     */
    function normalizeBox(decls, box, override) {
        const longhand = new RegExp(`^${box}-(top|right|bottom|left)$`);
        const first = decls.findIndex(([p]) => p === box || longhand.test(p));
        if (first < 0 && !override) return decls;

        const sides = {};
        for (const [p, v] of decls) {
            if (p === box) {
                const parts = v.trim().split(/\s+/);
                if (parts.length > 4 || /!important|var\(|calc\(/i.test(v)) {
                    // Too complex to rewrite safely: only apply the override.
                    let out = decls;
                    for (const side of Object.keys(override || {})) out = setDecl(out, `${box}-${side}`, override[side]);
                    return out;
                }
                const [t, r = t, b = t, l = r] = parts;
                Object.assign(sides, { top: t, right: r, bottom: b, left: l });
            } else if (longhand.test(p)) {
                sides[p.slice(box.length + 1)] = v;
            }
        }
        Object.assign(sides, override || {});

        const zero = v => (ZERO.test(v) ? '0' : v);
        const rest = decls.filter(([p]) => p !== box && !longhand.test(p));
        const insert = SIDES.every(side => sides[side] !== undefined)
            ? [[box, shortBox(...SIDES.map(side => zero(sides[side])))]]
            : SIDES.filter(side => sides[side] !== undefined).map(side => [`${box}-${side}`, zero(sides[side])]);
        rest.splice(first < 0 ? rest.length : first, 0, ...insert);
        return rest;
    }

    function removeEmptyInline(body) {
        let changed = true;
        while (changed) {
            changed = false;
            for (const el of elements(body)) {
                const tag = tagOf(el);
                if (!INLINE_FORMAT_TAGS.has(tag)) continue;
                if (!el.firstChild) {
                    el.parentNode.removeChild(el);
                    changed = true;
                } else if ((tag === 'span' || tag === 'font') && el.attributes.length === 0) {
                    unwrap(el);
                    changed = true;
                }
            }
        }
    }

    function formatOutput(html) {
        return html
            .replace(/(<\/(?:p|div|tr|table|ul|ol|li|h[1-6])>)(?!\n)/g, '$1\n')
            .replace(/(<(?:table|tbody|thead|tfoot|tr)\b[^>]*>)(?!\n)/g, '$1\n')
            .trim();
    }

    /**
     * Clean Word HTML for Anki.
     * @returns {{ html: string, localImages: number, blackText: number }}
     *   blackText: black colors left in the output (only with keepBlackText),
     *   unreadable in Anki's night mode.
     */
    function cleanWordHtml(html, options) {
        const opts = Object.assign({}, DEFAULT_OPTIONS, options || {});
        const doc = parse(html);
        const body = doc.body;

        inlineClassStyles(doc);   // no-op when the HTML was already prepared
        sanitizeTree(body);
        processConditionalBlocks(body, opts);
        buildLists(body);
        unboldFakeBold(body);

        const counts = { black: 0 };
        for (const el of elements(body)) {
            if (!el.parentNode) continue;
            const tag = tagOf(el);

            // Office namespaced tags: <o:p>, <v:shape>, <st1:place>…
            if (tag.includes(':') || tag === 'font') { unwrap(el); continue; }
            if (tag === 'a' && !el.getAttribute('href')) { unwrap(el); continue; }
            if ((tag === 'b' || tag === 'strong') && !opts.keepBold) { unwrap(el); continue; }
            if ((tag === 'i' || tag === 'em') && !opts.keepItalic) { unwrap(el); continue; }
            if (tag === 'u' && !opts.keepUnderline) { unwrap(el); continue; }

            cleanStyle(el, opts, counts);
            cleanAttributes(el);
        }

        tidyListItems(body);
        normalizeWhitespace(body);
        removeEmptyInline(body);

        let localImages = 0;
        for (const img of Array.from(body.querySelectorAll('img'))) {
            const src = (img.getAttribute('src') || '').trim().toLowerCase();
            if (!/^(https?:|data:image\/)/.test(src)) localImages++;
        }

        return { html: formatOutput(body.innerHTML), localImages, blackText: counts.black };
    }

    return {
        DEFAULT_OPTIONS,
        cleanWordHtml,
        prepareClipboardHtml,
        sanitizeHtml,
        textToHtml,
        parseStyle,
        serializeStyle
    };
});
