/*
 * Anki card type (note type) rendering for the preview.
 *
 * A card type is what Anki shows in Tools → Manage Note Types → Cards…:
 * a front template, a back template and the styling (CSS). The converted
 * HTML goes into one field; the other fields show as placeholders.
 * Supports the template syntax that matters for a preview: {{Field}},
 * {{FrontSide}}, {{#Field}}…{{/Field}}, {{^Field}}…{{/Field}} and the
 * text:, cloze:, type:, hint: and tts filters.
 *
 * Pure string logic: works in the browser (window.CardType) and in Node.
 */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.CardType = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // Anki's "Basic" note type.
    const DEFAULT_CARD_TYPE = Object.freeze({
        name: '',
        front: '{{Front}}',
        back: '{{FrontSide}}\n\n<hr id=answer>\n\n{{Back}}',
        css: '.card {\n    font-family: arial;\n    font-size: 20px;\n    text-align: center;\n    color: black;\n    background-color: white;\n}\n',
        field: 'Front',
        side: 'front'
    });

    // Names Anki fills itself: not fields the user can choose.
    const SPECIAL_NAMES = new Set(['FrontSide', 'Tags', 'Type', 'Deck', 'Subdeck', 'Card', 'CardFlag', 'CardID']);

    const MAX_LENGTH = 200000; // per template / stylesheet

    function escapeHtml(text) {
        return String(text)
            .replace(/&/g, '&amp;')
            .replace(/</g, '&lt;')
            .replace(/>/g, '&gt;')
            .replace(/"/g, '&quot;');
    }

    /** HTML → plain text (tags removed, common entities decoded). */
    function stripHtml(html) {
        const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'" };
        return String(html)
            .replace(/<br\s*\/?>/gi, ' ')
            .replace(/<[^>]*>/g, '')
            .replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (m, name) => entities[name]);
    }

    /** "{{text:cloze:Back}}" → { filters: ['text', 'cloze'], name: 'Back' } */
    function parseTag(inner) {
        const parts = inner.split(':');
        const name = parts.pop().trim();
        return { filters: parts.map(f => f.trim().toLowerCase()), name };
    }

    /** Field names used by the templates, in order of appearance. */
    function fieldNames(cardType) {
        const names = [];
        const add = name => { if (name && !SPECIAL_NAMES.has(name) && !names.includes(name)) names.push(name); };
        for (const template of [cardType.front || '', cardType.back || '']) {
            for (const m of template.matchAll(/\{\{\s*([^}]+?)\s*\}\}/g)) {
                const inner = m[1];
                if (inner[0] === '#' || inner[0] === '^' || inner[0] === '/') add(inner.slice(1).trim());
                else add(parseTag(inner).name);
            }
        }
        return names;
    }

    function renderCloze(html, side) {
        // The preview shows card 1: c1 is the cloze being asked.
        return String(html).replace(/\{\{c(\d+)::([\s\S]*?)(?:::([\s\S]*?))?\}\}/g, (all, number, text, hint) => {
            if (number !== '1') return text;
            if (side === 'front') return `<span class="cloze">[${hint ? escapeHtml(hint) : '...'}]</span>`;
            return `<span class="cloze">${text}</span>`;
        });
    }

    function placeholder(name) {
        return `<span style="opacity: .5; font-style: italic">(${escapeHtml(name)})</span>`;
    }

    function renderSide(template, ctx, side) {
        const isEmpty = name => (name === ctx.field ? !String(ctx.html).trim() : name === 'Tags');

        // Conditional sections, innermost first.
        let out = String(template || '');
        const section = /\{\{([#^])\s*([^}]+?)\s*\}\}((?:(?!\{\{[#^])[\s\S])*?)\{\{\/\s*\2\s*\}\}/;
        for (let i = 0; i < 100 && section.test(out); i++) {
            out = out.replace(section, (all, kind, name, body) => ((kind === '#') !== isEmpty(name) ? body : ''));
        }

        return out.replace(/\{\{\s*([^}#^/][^}]*?)\s*\}\}/g, (all, inner) => {
            const { filters, name } = parseTag(inner);
            if (name === 'FrontSide') return side === 'back' ? renderSide(ctx.front, ctx, 'front') : '';
            if (filters.some(f => f.startsWith('tts'))) return '';

            const isTarget = name === ctx.field;
            let value = isTarget ? String(ctx.html) : placeholder(name);
            if (!isTarget && name === 'Tags') value = '';

            if (filters.includes('type')) {
                return side === 'front'
                    ? '<input type="text" id="typeans" placeholder="Type the answer" disabled>'
                    : `<div id="typeans">${escapeHtml(stripHtml(value))}</div>`;
            }
            if (filters.includes('hint')) return value ? `<a class="hint" href="#">Show ${escapeHtml(name)}</a>` : '';
            if (filters.includes('cloze') && isTarget) value = renderCloze(value, side);
            if (filters.includes('text')) value = escapeHtml(stripHtml(value));
            return value;
        });
    }

    /** Body HTML of the card, with `html` in the chosen field. */
    function renderCard(cardType, html) {
        const ct = Object.assign({}, DEFAULT_CARD_TYPE, cardType || {});
        const ctx = { field: ct.field, html: html || '', front: ct.front };
        const template = ct.side === 'back' ? ct.back : ct.front;
        if (!String(template).trim()) return ctx.html; // no template: just the content
        return renderSide(template, ctx, ct.side === 'back' ? 'back' : 'front');
    }

    /** Validate a card type coming from storage or an imported file. */
    function normalizeCardType(data) {
        if (!data || typeof data !== 'object' || Array.isArray(data)) throw Object.assign(new Error('Not a card type.'), { code: 'notCardType' });
        const out = {};
        for (const key of ['name', 'front', 'back', 'css', 'field']) {
            const value = data[key] === undefined ? DEFAULT_CARD_TYPE[key] : data[key];
            if (typeof value !== 'string') throw Object.assign(new Error(`"${key}" must be text.`), { code: 'notText', field: key });
            if (value.length > MAX_LENGTH) throw Object.assign(new Error(`"${key}" is too long.`), { code: 'tooLong', field: key });
            out[key] = value;
        }
        out.name = out.name.trim().slice(0, 60);
        out.field = out.field.trim();
        out.side = data.side === 'back' ? 'back' : 'front';
        return out;
    }

    function isDefault(cardType) {
        return ['front', 'back', 'css', 'field', 'side'].every(key => cardType[key] === DEFAULT_CARD_TYPE[key]);
    }

    return { DEFAULT_CARD_TYPE, fieldNames, renderCard, normalizeCardType, isDefault };
});
