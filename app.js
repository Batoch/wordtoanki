/* Word → Anki converter: page logic. The cleaning itself lives in cleaner.js. */
(function () {
    'use strict';

    const { cleanWordHtml, prepareClipboardHtml, textToHtml, DEFAULT_OPTIONS } = window.WordCleaner;
    const { DEFAULT_CARD_TYPE, fieldNames, renderCard, normalizeCardType, isDefault } = window.CardType;

    const $ = id => document.getElementById(id);
    const inputDiv = $('input-div');
    const output = $('output');
    const preview = $('preview');
    const status = $('status');
    const sizeInfo = $('sizeInfo');
    const imageWarning = $('imageWarning');
    const autoCopyBox = $('autoCopy');
    const autoPasteBox = $('autoPaste');
    const autoConvertBox = $('autoConvert');
    const previewNightBox = $('previewNight');
    const optionBoxes = Array.from(document.querySelectorAll('[data-option]'));

    const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    const SETTINGS_KEY = 'w2a.settings';
    const THEME_KEY = 'w2a.theme';
    const CARD_TYPE_KEY = 'w2a.cardType';

    // ------------------------------------------------------------- settings

    const settings = {
        autoCopy: true,
        autoPaste: false,
        autoConvert: true,
        previewNight: false,
        options: Object.assign({}, DEFAULT_OPTIONS)
    };

    function storageGet(key) {
        try { return localStorage.getItem(key); } catch (e) { return null; }
    }

    function storageSet(key, value) {
        try { localStorage.setItem(key, value); return true; } catch (e) { return false; /* private mode, full or blocked storage */ }
    }

    function storageRemove(key) {
        try { localStorage.removeItem(key); return true; } catch (e) { return false; }
    }

    function loadCardType() {
        try {
            const raw = storageGet(CARD_TYPE_KEY);
            if (raw) return normalizeCardType(JSON.parse(raw));
        } catch (e) { /* corrupted value: use the default */ }
        return Object.assign({}, DEFAULT_CARD_TYPE);
    }

    let cardType = loadCardType();

    const RENAMED_OPTIONS = {
        removeFonts: 'keepFonts',
        removeFontSizes: 'keepFontSizes',
        removeColors: 'keepColors',
        removeHighlights: 'keepHighlights',
        compactParagraphs: 'keepParagraphSpacing',
        tableBorders: 'keepTableStyle'
    };

    function loadSettings() {
        try {
            const saved = JSON.parse(storageGet(SETTINGS_KEY) || '{}');
            if (typeof saved.autoCopy === 'boolean') settings.autoCopy = saved.autoCopy;
            if (typeof saved.autoPaste === 'boolean') settings.autoPaste = saved.autoPaste;
            if (typeof saved.autoConvert === 'boolean') settings.autoConvert = saved.autoConvert;
            // Older versions stored a mode name ('none' meant off).
            else if (typeof saved.autoConvert === 'string') settings.autoConvert = saved.autoConvert !== 'none';
            if (typeof saved.previewNight === 'boolean') settings.previewNight = saved.previewNight;
            if (saved.options && typeof saved.options === 'object') {
                // Older versions had "remove…" / "add…" options: invert them into "keep…".
                for (const [oldKey, newKey] of Object.entries(RENAMED_OPTIONS)) {
                    if (typeof saved.options[oldKey] === 'boolean' && typeof saved.options[newKey] !== 'boolean') {
                        saved.options[newKey] = !saved.options[oldKey];
                    }
                }
                for (const key of Object.keys(settings.options)) {
                    if (typeof saved.options[key] === 'boolean') settings.options[key] = saved.options[key];
                }
            }
        } catch (e) { /* corrupted value: keep defaults */ }
    }

    function saveSettings() {
        storageSet(SETTINGS_KEY, JSON.stringify(settings));
    }

    function renderSettings() {
        autoCopyBox.checked = settings.autoCopy;
        autoPasteBox.checked = settings.autoPaste;
        autoConvertBox.checked = settings.autoConvert;
        previewNightBox.checked = settings.previewNight;
        for (const box of optionBoxes) box.checked = !!settings.options[box.dataset.option];
    }

    // --------------------------------------------------------------- status

    let statusTimer = null;
    function updateStatus(message, type = '') {
        status.textContent = message;
        status.className = 'status ' + type;
        clearTimeout(statusTimer);
        if (type === 'success') statusTimer = setTimeout(() => { status.className = 'status'; }, 3000);
    }

    // ----------------------------------------------------------- conversion

    let converted = false; // after the first conversion, the output follows the input live

    function formatSize(bytes) {
        return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
    }

    function byteLength(str) {
        return new Blob([str]).size;
    }

    function renderPreview(html) {
        const night = settings.previewNight;
        preview.classList.toggle('night', night);
        const body = renderCard(cardType, html);
        const css = cardType.css.replace(/<\/style/gi, '<\\/style');
        // Like Anki's reviewer: <body class="card"> + the card type's styling.
        // The iframe is sandboxed: templates can't run scripts.
        preview.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: data:; font-src https: data:; style-src 'unsafe-inline'">
<style>
html, body { margin: 0; }
body { padding: 16px; min-height: 100vh; box-sizing: border-box; overflow-wrap: break-word; }
img { max-width: 100%; height: auto; }
.card.nightMode { color: #fff; background-color: #2f2f31; }
</style>
<style>${css}</style>
</head><body class="card${night ? ' nightMode night_mode' : ''}"><div id="qa">${body}</div></body></html>`;
    }

    function renderImageWarning(count) {
        if (!count) {
            imageWarning.hidden = true;
            imageWarning.textContent = '';
            return;
        }
        imageWarning.hidden = false;
        imageWarning.textContent = `⚠️ ${count > 1 ? `${count} images come` : '1 image comes'} from a temporary ` +
            'folder on your computer (Word stores pasted images there) and won’t show up in Anki. ' +
            'Copy each image on its own in Word and paste it directly into the Anki field.';
    }

    function clearResults() {
        output.value = '';
        sizeInfo.textContent = '';
        renderImageWarning(0);
        renderPreview('');
        converted = false;
    }

    /** @param {{auto?: boolean, copy?: boolean, quiet?: boolean}} how */
    function runConversion(how = {}) {
        const source = inputDiv.innerHTML.trim();
        if (!inputDiv.textContent.trim() && !inputDiv.querySelector('img, table')) {
            if (!how.quiet) updateStatus('Nothing to convert — paste something first', 'error');
            clearResults();
            return;
        }

        const { html, localImages } = cleanWordHtml(source, settings.options);

        output.value = html;
        renderPreview(html);
        renderImageWarning(localImages);

        const before = byteLength(source);
        const after = byteLength(html);
        const saved = before > 0 ? Math.round((1 - after / before) * 100) : 0;
        sizeInfo.textContent = `${formatSize(before)} → ${formatSize(after)}` + (saved > 0 ? ` (−${saved}%)` : '');

        converted = true;
        if (!how.quiet) updateStatus(how.auto ? 'Auto-converted' : 'Converted', 'success');

        if (how.copy) copyToClipboard({ quiet: how.quiet });
    }

    // ---------------------------------------------------------------- input

    function loadContent(html, kind) {
        inputDiv.innerHTML = html;
        updateStatus(kind === 'html' ? 'Pasted (rich HTML)' : 'Pasted (plain text)');
        if (settings.autoConvert) {
            runConversion({ auto: true, copy: settings.autoCopy });
        } else if (converted) {
            runConversion({ quiet: true });
        }
    }

    function loadFromClipboardData(data) {
        const html = data.getData('text/html');
        if (html) loadContent(prepareClipboardHtml(html), 'html');
        else loadContent(textToHtml(data.getData('text/plain')), 'text');
    }

    inputDiv.addEventListener('paste', e => {
        e.preventDefault();
        loadFromClipboardData(e.clipboardData);
    });

    inputDiv.addEventListener('drop', e => {
        if (!e.dataTransfer || !(e.dataTransfer.types || []).some(t => t === 'text/html' || t === 'text/plain')) return;
        e.preventDefault();
        loadFromClipboardData(e.dataTransfer);
    });

    // ------------------------------------------------------- auto-paste help

    // Reading the clipboard needs the browser's permission. Chrome/Edge ask
    // once (a prompt under the address bar) and remember; Firefox/Safari show
    // a small "Paste" button next to the pointer at every paste. A pop-up
    // points the user to the button to press.
    const pasteHelp = $('pasteHelp');
    const PASTE_HELP_KEY = 'w2a.pasteHelpSeen';
    const PASTE_HELP_DISMISSED_KEY = 'w2a.pasteHelpDismissed'; // "Got it" clicked: never show it again
    const PASTE_KEYS = IS_MAC ? '⌘V' : 'Ctrl+V';
    let blockedHelpShown = false;
    let watchedPermission = null;

    const PASTE_HELP = {
        prompt: {
            title: 'Allow clipboard access',
            text: 'Your browser is asking if this site may see what you copy: click **Allow** in its message, under the address bar. It’s only needed once.'
        },
        blocked: {
            title: 'Clipboard access is blocked',
            text: `Click the crossed-out clipboard icon in the address bar, choose **Always allow**, click **Done**, then reload the page. Until then, paste with **${PASTE_KEYS}**.`
        },
        pasteButton: {
            title: 'One more click to paste',
            text: 'When you click the empty box, your browser shows a small **Paste** button next to the pointer: click it to paste.'
        }
    };

    /** Text with **bold** parts → DOM nodes (no HTML injection). */
    function richText(el, text) {
        el.replaceChildren(...text.split(/\*\*(.+?)\*\*/).map((part, i) => {
            if (i % 2 === 0) return document.createTextNode(part);
            const b = document.createElement('b');
            b.textContent = part;
            return b;
        }));
    }

    // Chrome shows a crossed-out clipboard icon at the right end of its
    // address bar once the clipboard is blocked. A page can't see the
    // browser's toolbar, so its place is measured from the window's right
    // edge on a standard Chrome window (it moves with the pinned extensions).
    const BLOCKED_ICON_FROM_RIGHT = 624;
    const pasteHelpArrow = pasteHelp.querySelector('.paste-help-arrow');
    const clamp = (v, min, max) => Math.max(min, Math.min(v, max));

    function placePasteHelp(mode) {
        pasteHelp.style.left = '';
        pasteHelp.style.top = '';
        pasteHelpArrow.style.left = '';
        if (mode === 'blocked' && !window.matchMedia('(max-width: 600px)').matches) {
            const target = window.innerWidth - BLOCKED_ICON_FROM_RIGHT;
            const width = pasteHelp.offsetWidth;
            const left = clamp(target - width + 48, 12, window.innerWidth - width - 12);
            pasteHelp.style.left = `${left}px`;
            // Tip = bubble left + 2px border + arrow left + half its 16px width.
            pasteHelpArrow.style.left = `${clamp(target - left - 10, 14, width - 32)}px`;
            return;
        }
        if (mode !== 'pasteButton') return; // fixed at the top left, under the site-settings icon
        // Under the input box, pointing up at it (never over the settings above).
        const rect = inputDiv.getBoundingClientRect();
        pasteHelp.dataset.arrow = 'up';
        pasteHelp.style.left = `${Math.max(12, Math.min(rect.left + 16, window.innerWidth - pasteHelp.offsetWidth - 12)) + window.scrollX}px`;
        pasteHelp.style.top = `${rect.bottom + 14 + window.scrollY}px`;
    }

    function showPasteHelp(mode, force = false) {
        if (!force && storageGet(PASTE_HELP_DISMISSED_KEY)) return; // the status line still explains it
        const info = PASTE_HELP[mode];
        $('pasteHelpTitle').textContent = info.title;
        richText($('pasteHelpText'), info.text);
        pasteHelp.dataset.mode = mode;
        pasteHelp.dataset.arrow = 'up';
        pasteHelp.hidden = false;
        placePasteHelp(mode);
    }

    function hidePasteHelp() {
        pasteHelp.hidden = true;
    }

    /** PermissionStatus for reading the clipboard, or null where the browser has no such permission. */
    async function clipboardPermission() {
        try {
            const status = await navigator.permissions.query({ name: 'clipboard-read' });
            if (status !== watchedPermission) {
                watchedPermission = status;
                status.addEventListener('change', () => {
                    refreshClipboardAccess();
                    if (status.state === 'granted' && !pasteHelp.hidden && pasteHelp.dataset.mode !== 'pasteButton') {
                        hidePasteHelp();
                        updateStatus('Clipboard access allowed — click the empty box to paste', 'success');
                    }
                });
            }
            return status;
        } catch (e) {
            return null; // Firefox, Safari: no lasting permission, a "Paste" button instead
        }
    }

    /** First steps when the user turns auto-paste on. */
    async function onAutoPasteEnabled(force = false) {
        if (!navigator.clipboard || !navigator.clipboard.read) {
            updateStatus(`Auto-paste is not supported by this browser — use ${PASTE_KEYS}`, 'error');
            return;
        }
        const permission = await clipboardPermission();
        if (!permission) {
            if (!storageGet(PASTE_HELP_KEY)) {
                storageSet(PASTE_HELP_KEY, '1');
                showPasteHelp('pasteButton');
            }
            refreshClipboardAccess();
            return;
        }
        if (permission.state === 'granted') return;
        if (permission.state === 'denied') {
            blockedHelpShown = true;
            updateStatus(`Clipboard access denied — use ${PASTE_KEYS}`, 'error');
            showPasteHelp('blocked', force);
            return;
        }
        // Ask right away, while the user is looking: the browser shows its prompt.
        showPasteHelp('prompt', force);
        try {
            await navigator.clipboard.read(); // content ignored: this only asks for the permission
            hidePasteHelp();
            updateStatus('Clipboard access allowed — click the empty box to paste', 'success');
        } catch (err) {
            await afterClipboardRefused();
        }
        refreshClipboardAccess();
    }

    /** A clipboard read failed: explain how to unblock it if the permission is denied. */
    async function afterClipboardRefused() {
        const permission = await clipboardPermission();
        if (permission && permission.state === 'denied') {
            updateStatus(`Clipboard access denied — use ${PASTE_KEYS}`, 'error');
            if (pasteHelp.dataset.mode === 'prompt' || !blockedHelpShown) {
                blockedHelpShown = true;
                showPasteHelp('blocked');
            }
            return;
        }
        refreshClipboardAccess();
        if (!pasteHelp.hidden && pasteHelp.dataset.mode === 'prompt') hidePasteHelp();
        if (permission) updateStatus('Clipboard access not allowed yet — click the empty box to ask again', 'error');
    }

    $('pasteHelpClose').addEventListener('click', () => {
        storageSet(PASTE_HELP_DISMISSED_KEY, '1');
        hidePasteHelp();
    });
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pasteHelp.hidden) hidePasteHelp(); });
    window.addEventListener('resize', () => { if (!pasteHelp.hidden) placePasteHelp(pasteHelp.dataset.mode); });

    // Auto-paste only when the box is empty, so a click to edit never overwrites the content.
    inputDiv.addEventListener('click', async () => {
        if (!settings.autoPaste || inputDiv.textContent.trim() || inputDiv.querySelector('img, table')) return;
        if (!navigator.clipboard || !navigator.clipboard.read) {
            updateStatus(`Auto-paste is not supported by this browser — use ${PASTE_KEYS}`, 'error');
            return;
        }
        const permission = await clipboardPermission();
        if (permission && permission.state === 'prompt') showPasteHelp('prompt');
        try {
            const items = await navigator.clipboard.read();
            if (pasteHelp.dataset.mode === 'prompt') hidePasteHelp();
            for (const item of items) {
                if (item.types.includes('text/html')) {
                    const html = await (await item.getType('text/html')).text();
                    loadContent(prepareClipboardHtml(html), 'html');
                    return;
                }
                if (item.types.includes('text/plain')) {
                    const text = await (await item.getType('text/plain')).text();
                    loadContent(textToHtml(text), 'text');
                    return;
                }
            }
            updateStatus('Clipboard is empty', 'error');
        } catch (err) {
            updateStatus(`Clipboard access denied — use ${PASTE_KEYS}`, 'error');
            await afterClipboardRefused();
        }
    });

    // Manual edits: the output follows live (no automatic copy while typing).
    let editTimer = null;
    inputDiv.addEventListener('input', () => {
        clearTimeout(editTimer);
        editTimer = setTimeout(() => {
            if (!inputDiv.textContent.trim() && !inputDiv.querySelector('img, table')) {
                inputDiv.innerHTML = ''; // shows the placeholder again
                clearResults();
            } else if (converted) {
                runConversion({ quiet: true });
            }
        }, 300);
    });

    // -------------------------------------------------------------- copying

    async function copyToClipboard({ quiet = false } = {}) {
        if (!output.value) {
            updateStatus('Nothing to copy', 'error');
            return;
        }
        try {
            await navigator.clipboard.writeText(output.value);
            if (!quiet) updateStatus('✓ Copied!', 'success');
            setCopyFailed(false);
        } catch (err) {
            // Fallback for browsers without the async clipboard API.
            output.focus();
            output.select();
            const ok = document.execCommand && document.execCommand('copy');
            updateStatus(ok ? '✓ Copied!' : 'Copy failed — select the output and copy it manually', ok ? 'success' : 'error');
            setCopyFailed(!ok);
        }
    }

    // ------------------------------------------- clipboard access indicators

    // A switch that is on but can't work (the browser refuses the clipboard)
    // doesn't look on: its track is hatched, the knob waits in the middle with
    // a "!", and a note next to it says why (click it for what to do).
    const clipAccess = { read: 'unknown', write: 'ok' }; // read: known once the browser answers
    let copyFailed = false;      // the last copy failed, even with the fallback
    let writePermission = null;
    const ACCESS_NOTES = {
        read: {
            pending: ['Allow access', 'The browser hasn’t allowed this site to read the clipboard yet: click to ask'],
            blocked: ['Access blocked', 'The browser blocks reading the clipboard: click to see how to unblock it'],
            unsupported: ['Not supported', `This browser can’t read the clipboard: paste with ${PASTE_KEYS}`]
        },
        write: {
            blocked: ['Copy blocked', 'The browser refused to copy the output: click to try again']
        }
    };

    function setCopyFailed(failed) {
        if (copyFailed === failed) return;
        copyFailed = failed;
        refreshClipboardAccess();
    }

    async function clipboardWritePermission() {
        try {
            const status = await navigator.permissions.query({ name: 'clipboard-write' });
            if (status !== writePermission) {
                writePermission = status;
                status.addEventListener('change', refreshClipboardAccess);
            }
            return status;
        } catch (e) {
            return null; // Firefox, Safari: no such permission, copying works after a click or a paste
        }
    }

    async function refreshClipboardAccess() {
        if (!navigator.clipboard || !navigator.clipboard.read) {
            clipAccess.read = 'unsupported';
        } else {
            const read = await clipboardPermission();
            const before = clipAccess.read;
            clipAccess.read = !read || read.state === 'granted' ? 'ok' : read.state === 'denied' ? 'blocked' : 'pending';
            // Access just allowed: the "denied" / "not allowed yet" line is out of date.
            if (before !== 'ok' && clipAccess.read === 'ok' && status.textContent.startsWith('Clipboard access')) {
                updateStatus('Clipboard access allowed — click the empty box to paste', 'success');
            }
        }
        const write = await clipboardWritePermission();
        clipAccess.write = copyFailed || (write && write.state === 'denied') ? 'blocked' : 'ok';
        renderClipboardAccess();
    }

    function renderAccess(box, note, kind, enabled) {
        const state = enabled ? clipAccess[kind] : 'ok';
        const label = box.closest('.switch');
        const info = ACCESS_NOTES[kind][state];
        if (!info) {
            delete label.dataset.access;
            note.hidden = true;
            note.textContent = '';
            return;
        }
        label.dataset.access = state;
        note.dataset.access = state;
        note.textContent = info[0];
        note.title = info[1];
        note.hidden = false;
    }

    function renderClipboardAccess() {
        renderAccess(autoCopyBox, $('autoCopyNote'), 'write', settings.autoCopy);
        renderAccess(autoPasteBox, $('autoPasteNote'), 'read', settings.autoPaste);
        updatePlaceholder();
        const autoCopies = settings.autoCopy && clipAccess.write === 'ok';
        $('copyAutoBadge').hidden = !autoCopies;
        $('copyBtn').title = autoCopies ? 'The output is also copied automatically after each conversion' : '';
    }

    $('autoPasteNote').addEventListener('click', () => {
        if (clipAccess.read === 'unsupported') {
            updateStatus(`Auto-paste is not supported by this browser — use ${PASTE_KEYS}`, 'error');
        } else {
            onAutoPasteEnabled(true); // asks the browser again, or shows how to unblock
        }
    });

    $('autoCopyNote').addEventListener('click', () => {
        if (output.value) copyToClipboard();
        else updateStatus('Copying was refused by the browser — convert something, then click “Copy to clipboard”', 'error');
    });

    window.addEventListener('focus', refreshClipboardAccess); // site settings may have changed meanwhile

    function updatePlaceholder() {
        // "Click here to paste" only while auto-paste really works.
        inputDiv.dataset.placeholder = settings.autoPaste && clipAccess.read === 'ok'
            ? 'Click here to paste…'
            : `Click here and paste (${IS_MAC ? '⌘V' : 'Ctrl+V'})…`;
    }

    // -------------------------------------------------------------- controls

    $('convertBtn').addEventListener('click', () => runConversion({ copy: settings.autoCopy }));
    $('copyBtn').addEventListener('click', () => copyToClipboard());

    $('clearBtn').addEventListener('click', () => {
        inputDiv.innerHTML = '';
        clearResults();
        updateStatus('Cleared');
        inputDiv.focus();
    });

    autoCopyBox.addEventListener('change', () => {
        settings.autoCopy = autoCopyBox.checked;
        saveSettings();
        updateStatus(settings.autoCopy ? 'Auto-copy enabled' : 'Auto-copy disabled');
        renderClipboardAccess();
    });

    autoPasteBox.addEventListener('change', () => {
        settings.autoPaste = autoPasteBox.checked;
        updatePlaceholder();
        saveSettings();
        updateStatus(settings.autoPaste ? 'Auto-paste enabled (click the empty input)' : 'Auto-paste disabled');
        if (settings.autoPaste) onAutoPasteEnabled();
        else hidePasteHelp();
        renderClipboardAccess();
    });

    autoConvertBox.addEventListener('change', () => {
        settings.autoConvert = autoConvertBox.checked;
        saveSettings();
        updateStatus(settings.autoConvert ? 'Auto-convert on paste enabled' : 'Auto-convert on paste disabled');
    });

    for (const box of optionBoxes) {
        box.addEventListener('change', () => {
            settings.options[box.dataset.option] = box.checked;
            saveSettings();
            if (converted) runConversion({ copy: settings.autoCopy });
        });
    }

    $('resetOptions').addEventListener('click', () => {
        for (const key of Object.keys(settings.options)) settings.options[key] = DEFAULT_OPTIONS[key];
        renderSettings();
        saveSettings();
        if (converted) runConversion({ copy: settings.autoCopy });
        else updateStatus('Options reset');
    });

    previewNightBox.addEventListener('change', () => {
        settings.previewNight = previewNightBox.checked;
        saveSettings();
        renderPreview(output.value);
    });

    document.addEventListener('keydown', e => {
        if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
            e.preventDefault();
            runConversion({ copy: settings.autoCopy });
        }
    });

    // ------------------------------------------------------- option tooltips

    // Each option shows a before/after picture (img/options/<option>.png,
    // made with the real cleaner by scripts/option-previews.js).
    const OPTION_TIPS = {
        keepFonts: {
            title: 'Keep fonts',
            text: 'Keeps Word’s fonts (Calibri, Times New Roman…). Unchecked, the text uses the font of your Anki card.'
        },
        keepFontSizes: {
            title: 'Keep font sizes',
            text: 'Keeps Word’s font sizes. Unchecked, all the text uses the size of your Anki card.'
        },
        keepColors: {
            title: 'Keep text colors',
            text: 'Keeps the colors of the text. Unchecked, it gets the normal card color (also readable in night mode).'
        },
        keepHighlights: {
            title: 'Keep highlights & backgrounds',
            text: 'Keeps highlighter marks and shaded table cells. Unchecked, they are removed.'
        },
        keepBold: {
            title: 'Keep bold',
            text: 'Keeps bold text. Unchecked, it becomes normal text.'
        },
        keepItalic: {
            title: 'Keep italic',
            text: 'Keeps italic text. Unchecked, it becomes normal text.'
        },
        keepUnderline: {
            title: 'Keep underline',
            text: 'Keeps underlined text. Unchecked, it becomes normal text.'
        },
        keepParagraphSpacing: {
            title: 'Keep space after paragraphs',
            text: 'Word adds an 8 pt gap under every paragraph. Unchecked, the gap is removed for tighter cards, especially in table cells and lists.'
        },
        keepTableStyle: {
            title: 'Keep Word table style',
            text: 'Keeps tables exactly as in Word. Unchecked, every table gets an outer border and the full card width, so tables without borders stay readable.'
        }
    };

    const tip = $('optionTip');
    const tipTitle = $('tipTitle');
    const tipText = $('tipText');
    const tipImg = $('tipImg');
    let tipFor = null;

    function placeTip(anchor) {
        const gap = 8;
        const margin = 12;
        const rect = anchor.getBoundingClientRect();
        const width = tip.offsetWidth;
        const height = tip.offsetHeight;
        const left = Math.max(margin, Math.min(rect.left, window.innerWidth - width - margin));
        let top = rect.bottom + gap;
        if (top + height > window.innerHeight - margin && rect.top - gap - height > margin) {
            top = rect.top - gap - height; // not enough room below: show it above
        }
        tip.style.left = `${left + window.scrollX}px`;
        tip.style.top = `${top + window.scrollY}px`;
    }

    function showTip(label) {
        const key = label.querySelector('[data-option]').dataset.option;
        const info = OPTION_TIPS[key];
        if (!info) return;
        tipFor = label;
        tipTitle.textContent = info.title;
        tipText.textContent = info.text;
        setTipImage(`img/options/${key}.png`);
        tipImg.alt = `Example: the same Word text with “${info.title}” unchecked (left) and checked (right).`;
        tip.hidden = false;
        placeTip(label);
    }

    // Swap pictures without ever showing the previous one: hide the <img>
    // until the new picture is decoded (instant once preloaded).
    function setTipImage(src) {
        if (tipImg.getAttribute('src') === src) return;
        tipImg.style.visibility = 'hidden';
        tipImg.src = src;
        const show = () => { if (tipImg.getAttribute('src') === src) tipImg.style.visibility = ''; };
        if (tipImg.decode) tipImg.decode().then(show, show);
        else tipImg.addEventListener('load', show, { once: true });
    }

    // Load every picture as soon as the options are opened.
    let tipsPreloaded = false;
    function preloadTipImages() {
        if (tipsPreloaded) return;
        tipsPreloaded = true;
        for (const key of Object.keys(OPTION_TIPS)) {
            const img = new Image();
            img.src = `img/options/${key}.png`;
            if (img.decode) img.decode().catch(() => { /* shown later anyway */ });
        }
    }
    const optionsPanel = $('optionsPanel');
    optionsPanel.addEventListener('toggle', () => { if (optionsPanel.open) preloadTipImages(); });
    optionsPanel.addEventListener('pointerenter', preloadTipImages, { once: true });

    function hideTip() {
        tip.hidden = true;
        tipFor = null;
    }

    tipImg.addEventListener('load', () => { if (tipFor) placeTip(tipFor); });

    for (const box of optionBoxes) {
        const label = box.closest('label');
        box.setAttribute('aria-describedby', 'optionTip');
        label.addEventListener('mouseenter', () => showTip(label));
        label.addEventListener('mouseleave', hideTip);
        // Keyboard users get the same help when they tab onto an option.
        box.addEventListener('focus', () => { if (box.matches(':focus-visible')) showTip(label); });
        box.addEventListener('blur', hideTip);
    }
    document.addEventListener('keydown', e => { if (e.key === 'Escape') hideTip(); });
    window.addEventListener('scroll', () => { if (tipFor) placeTip(tipFor); }, { passive: true });
    window.addEventListener('resize', hideTip);

    // ------------------------------------------------------------- card type

    // The Anki card type (templates + styling) used to render the preview.
    const ctDialog = $('cardTypeDialog');
    const ctForm = $('cardTypeForm');
    const ctName = $('ctName');
    const ctFront = $('ctFront');
    const ctBack = $('ctBack');
    const ctCss = $('ctCss');
    const ctField = $('ctField');
    const ctSide = $('ctSide');
    const ctError = $('ctError');
    const ctFile = $('ctFile');

    function updateCardTypeButton() {
        $('cardTypeName').textContent = cardType.name || (isDefault(cardType) ? 'Default card' : 'Custom card');
    }

    function showCardTypeError(message) {
        ctError.textContent = message;
        ctError.hidden = !message;
    }

    /** Fill the field list from the templates, keeping `preferred` when it still exists. */
    function refreshFieldList(preferred) {
        const names = fieldNames({ front: ctFront.value, back: ctBack.value });
        const wanted = preferred === undefined ? ctField.value : preferred;
        ctField.replaceChildren(...names.map(name => new Option(name, name)));
        ctField.disabled = names.length === 0;
        if (!names.length) ctField.append(new Option('(no field in the templates)', ''));
        ctField.value = names.includes(wanted) ? wanted : (names[0] || '');
    }

    function fillCardTypeForm(ct) {
        ctName.value = ct.name;
        ctFront.value = ct.front;
        ctBack.value = ct.back;
        ctCss.value = ct.css;
        ctSide.value = ct.side;
        refreshFieldList(ct.field);
        showCardTypeError('');
    }

    function readCardTypeForm() {
        return normalizeCardType({
            name: ctName.value,
            front: ctFront.value,
            back: ctBack.value,
            css: ctCss.value,
            field: ctField.value,
            side: ctSide.value
        });
    }

    $('cardTypeBtn').addEventListener('click', () => {
        fillCardTypeForm(cardType);
        ctDialog.showModal();
        // Start on the title, not in a text box (no keyboard popping up on phones).
        $('cardTypeTitle').focus();
    });

    ctFront.addEventListener('input', () => refreshFieldList());
    ctBack.addEventListener('input', () => refreshFieldList());
    $('ctCancel').addEventListener('click', () => ctDialog.close());
    $('ctReset').addEventListener('click', () => fillCardTypeForm(DEFAULT_CARD_TYPE));

    ctForm.addEventListener('submit', e => {
        e.preventDefault();
        let next;
        try {
            next = readCardTypeForm();
        } catch (err) {
            showCardTypeError(err.message);
            return;
        }
        cardType = next;
        const saved = isDefault(cardType)
            ? storageRemove(CARD_TYPE_KEY)
            : storageSet(CARD_TYPE_KEY, JSON.stringify(cardType));
        updateCardTypeButton();
        renderPreview(output.value);
        ctDialog.close();
        if (!saved) updateStatus('Card type used, but this browser can’t remember it', 'error');
        else updateStatus(isDefault(cardType) ? 'Preview uses Anki’s default card' : 'Card type saved', 'success');
    });

    // Import: a .json exported from this page, or a stylesheet (.css / .txt).
    $('ctImport').addEventListener('click', () => ctFile.click());
    ctFile.addEventListener('change', async () => {
        const file = ctFile.files && ctFile.files[0];
        ctFile.value = '';
        if (!file) return;
        if (file.size > 1024 * 1024) {
            showCardTypeError('This file is too big for a card type (1 MB max).');
            return;
        }
        const text = await file.text();
        const looksJson = /\.json$/i.test(file.name) || /^\s*\{/.test(text);
        if (!looksJson) {
            ctCss.value = text;
            showCardTypeError('');
            return;
        }
        try {
            const imported = normalizeCardType(JSON.parse(text));
            fillCardTypeForm(imported);
            if (!imported.name) ctName.value = file.name.replace(/\.json$/i, '').slice(0, 60);
        } catch (err) {
            showCardTypeError(`Can’t read this file: ${err.message}`);
        }
    });

    $('ctExport').addEventListener('click', () => {
        let ct;
        try {
            ct = readCardTypeForm();
        } catch (err) {
            showCardTypeError(err.message);
            return;
        }
        const blob = new Blob([JSON.stringify(ct, null, 2) + '\n'], { type: 'application/json' });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        const slug = (ct.name || 'card-type').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
        link.download = `${slug || 'card-type'}.json`;
        document.body.append(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    });

    // ----------------------------------------------------------------- theme

    const themeBtn = $('themeBtn');
    const THEMES = ['auto', 'light', 'dark'];
    const THEME_ICONS = { auto: '🌓', light: '☀️', dark: '🌙' };

    function applyTheme(theme) {
        if (theme === 'auto') delete document.documentElement.dataset.theme;
        else document.documentElement.dataset.theme = theme;
        $('themeIcon').textContent = THEME_ICONS[theme];
        const label = `Theme: ${theme === 'auto' ? 'automatic' : theme}`;
        themeBtn.setAttribute('aria-label', label + ' (click to change)');
        themeBtn.title = label;
    }

    let theme = THEMES.includes(storageGet(THEME_KEY)) ? storageGet(THEME_KEY) : 'auto';
    applyTheme(theme);
    themeBtn.addEventListener('click', () => {
        theme = THEMES[(THEMES.indexOf(theme) + 1) % THEMES.length];
        storageSet(THEME_KEY, theme);
        applyTheme(theme);
    });

    // ------------------------------------------------------------------ init

    if (IS_MAC) {
        document.querySelectorAll('.mod-key').forEach(k => { k.textContent = '⌘ Cmd'; });
    }

    loadSettings();
    renderSettings();
    updatePlaceholder();
    renderClipboardAccess();
    refreshClipboardAccess();
    updateCardTypeButton();
    renderPreview('');
    inputDiv.focus();

    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('sw.js').catch(() => { /* offline mode unavailable */ });
        });
    }
})();
