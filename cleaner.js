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
        keepHighlights: true,        // background / highlight / cell shading
        keepBold: true,
        keepItalic: true,
        keepUnderline: true,
        keepParagraphSpacing: false, // Word's space after paragraphs (8pt by default)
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

    /** Handle Word's <![if !supportLists]> … <![endif]> fake bullets and similar blocks. */
    function processConditionalBlocks(body) {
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
                const marker = raw.replace(/[\s ]+/g, ' ').trim().split(' ')[0] || '';
                const label = BULLET_MAP[marker] || marker;
                between.forEach(n => parent.removeChild(n));
                if (label) parent.insertBefore(body.ownerDocument.createTextNode(label + ' '), end);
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
            const marker = el.textContent.replace(/[\s ]+/g, ' ').trim().split(' ')[0] || '';
            const label = BULLET_MAP[marker] || marker;
            // Also replace wrappers that only hold the marker (they carry the Symbol font).
            let target = el;
            while (target.parentNode && tagOf(target.parentNode) === 'span' &&
                   target.parentNode.textContent.trim() === el.textContent.trim()) {
                target = target.parentNode;
            }
            target.parentNode.replaceChild(body.ownerDocument.createTextNode(label ? label + ' ' : ''), target);
        }
    }

    function cleanStyle(el, opts) {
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
            return true;
        }).map(([p, v]) => [p, v.replace(/\bwindowtext\b/gi, 'currentColor')]);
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
     * @returns {{ html: string, localImages: number }}
     */
    function cleanWordHtml(html, options) {
        const opts = Object.assign({}, DEFAULT_OPTIONS, options || {});
        const doc = parse(html);
        const body = doc.body;

        inlineClassStyles(doc);   // no-op when the HTML was already prepared
        sanitizeTree(body);
        processConditionalBlocks(body);

        for (const el of elements(body)) {
            if (!el.parentNode) continue;
            const tag = tagOf(el);

            // Office namespaced tags: <o:p>, <v:shape>, <st1:place>…
            if (tag.includes(':') || tag === 'font') { unwrap(el); continue; }
            if (tag === 'a' && !el.getAttribute('href')) { unwrap(el); continue; }
            if ((tag === 'b' || tag === 'strong') && !opts.keepBold) { unwrap(el); continue; }
            if ((tag === 'i' || tag === 'em') && !opts.keepItalic) { unwrap(el); continue; }
            if (tag === 'u' && !opts.keepUnderline) { unwrap(el); continue; }

            cleanStyle(el, opts);
            cleanAttributes(el);
        }

        normalizeWhitespace(body);
        removeEmptyInline(body);

        let localImages = 0;
        for (const img of Array.from(body.querySelectorAll('img'))) {
            const src = (img.getAttribute('src') || '').trim().toLowerCase();
            if (!/^(https?:|data:image\/)/.test(src)) localImages++;
        }

        return { html: formatOutput(body.innerHTML), localImages };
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
