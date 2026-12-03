/* Word → Anki converter: page logic. The cleaning itself lives in cleaner.js. */
(function () {
    'use strict';

    const { cleanWordHtml, prepareClipboardHtml, textToHtml, DEFAULT_OPTIONS } = window.WordCleaner;

    const $ = id => document.getElementById(id);
    const inputDiv = $('input-div');
    const output = $('output');
    const preview = $('preview');
    const status = $('status');
    const sizeInfo = $('sizeInfo');
    const imageWarning = $('imageWarning');
    const autoCopyBox = $('autoCopy');
    const autoPasteBox = $('autoPaste');
    const autoStandardBox = $('autoStandard');
    const autoEnhancedBox = $('autoEnhanced');
    const previewNightBox = $('previewNight');
    const optionBoxes = Array.from(document.querySelectorAll('[data-option]'));

    const IS_MAC = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
    const SETTINGS_KEY = 'w2a.settings';
    const THEME_KEY = 'w2a.theme';

    // ------------------------------------------------------------- settings

    const settings = {
        autoCopy: true,
        autoPaste: false,
        autoConvert: 'standard', // 'none' | 'standard' | 'enhanced'
        previewNight: false,
        options: Object.assign({}, DEFAULT_OPTIONS)
    };
    delete settings.options.compactParagraphs; // driven by the Enhanced button

    function storageGet(key) {
        try { return localStorage.getItem(key); } catch (e) { return null; }
    }

    function storageSet(key, value) {
        try { localStorage.setItem(key, value); } catch (e) { /* private mode, blocked storage… */ }
    }

    function loadSettings() {
        try {
            const saved = JSON.parse(storageGet(SETTINGS_KEY) || '{}');
            if (typeof saved.autoCopy === 'boolean') settings.autoCopy = saved.autoCopy;
            if (typeof saved.autoPaste === 'boolean') settings.autoPaste = saved.autoPaste;
            if (['none', 'standard', 'enhanced'].includes(saved.autoConvert)) settings.autoConvert = saved.autoConvert;
            if (typeof saved.previewNight === 'boolean') settings.previewNight = saved.previewNight;
            if (saved.options && typeof saved.options === 'object') {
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
        autoStandardBox.checked = settings.autoConvert === 'standard';
        autoEnhancedBox.checked = settings.autoConvert === 'enhanced';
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

    let lastMode = null; // set after the first conversion: the output then follows the input live

    function formatSize(bytes) {
        return bytes < 1024 ? `${bytes} B` : `${(bytes / 1024).toFixed(1)} KB`;
    }

    function byteLength(str) {
        return new Blob([str]).size;
    }

    function renderPreview(html) {
        const night = settings.previewNight;
        preview.classList.toggle('night', night);
        // Same look as Anki's default card. The iframe is sandboxed (no scripts).
        preview.srcdoc = `<!DOCTYPE html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src https: http: data:; style-src 'unsafe-inline'">
<style>
html, body { margin: 0; }
.card { font-family: arial; font-size: 20px; text-align: center; color: ${night ? '#fff' : '#000'};
        background-color: ${night ? '#2f2f31' : '#fff'}; padding: 16px; min-height: 100vh; box-sizing: border-box; }
img { max-width: 100%; height: auto; }
table { margin: 0 auto; }
</style></head><body class="card${night ? ' nightMode night_mode' : ''}">${html}</body></html>`;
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
        lastMode = null;
    }

    /**
     * @param {'standard'|'enhanced'} mode
     * @param {{auto?: boolean, copy?: boolean, quiet?: boolean}} how
     */
    function runConversion(mode, how = {}) {
        const source = inputDiv.innerHTML.trim();
        if (!inputDiv.textContent.trim() && !inputDiv.querySelector('img, table')) {
            if (!how.quiet) updateStatus('Nothing to convert — paste something first', 'error');
            clearResults();
            return;
        }

        const options = Object.assign({}, settings.options, { compactParagraphs: mode === 'enhanced' });
        const { html, localImages } = cleanWordHtml(source, options);

        output.value = html;
        renderPreview(html);
        renderImageWarning(localImages);

        const before = byteLength(source);
        const after = byteLength(html);
        const saved = before > 0 ? Math.round((1 - after / before) * 100) : 0;
        sizeInfo.textContent = `${formatSize(before)} → ${formatSize(after)}` + (saved > 0 ? ` (−${saved}%)` : '');

        lastMode = mode;
        const label = mode === 'enhanced' ? 'Enhanced' : 'Standard';
        if (!how.quiet) updateStatus(how.auto ? `Auto-converted (${label})` : `Converted (${label})`, 'success');

        if (how.copy) copyToClipboard({ quiet: how.quiet });
    }

    // ---------------------------------------------------------------- input

    function loadContent(html, kind) {
        inputDiv.innerHTML = html;
        updateStatus(kind === 'html' ? 'Pasted (rich HTML)' : 'Pasted (plain text)');
        if (settings.autoConvert !== 'none') {
            runConversion(settings.autoConvert, { auto: true, copy: settings.autoCopy });
        } else if (lastMode) {
            runConversion(lastMode, { quiet: true });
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

    // Auto-paste only when the box is empty, so a click to edit never overwrites the content.
    inputDiv.addEventListener('click', async () => {
        if (!settings.autoPaste || inputDiv.textContent.trim() || inputDiv.querySelector('img, table')) return;
        if (!navigator.clipboard || !navigator.clipboard.read) {
            updateStatus('Auto-paste is not supported by this browser — use Ctrl+V', 'error');
            return;
        }
        try {
            const items = await navigator.clipboard.read();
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
            updateStatus('Clipboard access denied — use Ctrl+V', 'error');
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
            } else if (lastMode) {
                runConversion(lastMode, { quiet: true });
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
        } catch (err) {
            // Fallback for browsers without the async clipboard API.
            output.focus();
            output.select();
            const ok = document.execCommand && document.execCommand('copy');
            updateStatus(ok ? '✓ Copied!' : 'Copy failed — select the output and copy it manually', ok ? 'success' : 'error');
        }
    }

    // -------------------------------------------------------------- controls

    $('convertBtn').addEventListener('click', () => runConversion('standard', { copy: settings.autoCopy }));
    $('enhancedBtn').addEventListener('click', () => runConversion('enhanced', { copy: settings.autoCopy }));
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
    });

    autoPasteBox.addEventListener('change', () => {
        settings.autoPaste = autoPasteBox.checked;
        saveSettings();
        updateStatus(settings.autoPaste ? 'Auto-paste enabled (click the empty input)' : 'Auto-paste disabled');
    });

    // The two auto-convert switches are mutually exclusive.
    function setAutoConvert(mode) {
        settings.autoConvert = mode;
        autoStandardBox.checked = mode === 'standard';
        autoEnhancedBox.checked = mode === 'enhanced';
        saveSettings();
        updateStatus(mode === 'none' ? 'Auto-convert disabled' : `Auto-convert on paste: ${mode === 'enhanced' ? 'Enhanced' : 'Standard'}`);
    }
    autoStandardBox.addEventListener('change', () => setAutoConvert(autoStandardBox.checked ? 'standard' : 'none'));
    autoEnhancedBox.addEventListener('change', () => setAutoConvert(autoEnhancedBox.checked ? 'enhanced' : 'none'));

    for (const box of optionBoxes) {
        box.addEventListener('change', () => {
            settings.options[box.dataset.option] = box.checked;
            saveSettings();
            if (lastMode) runConversion(lastMode, { copy: settings.autoCopy });
        });
    }

    $('resetOptions').addEventListener('click', () => {
        for (const key of Object.keys(settings.options)) settings.options[key] = DEFAULT_OPTIONS[key];
        renderSettings();
        saveSettings();
        if (lastMode) runConversion(lastMode, { copy: settings.autoCopy });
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
            runConversion(e.shiftKey ? 'enhanced' : 'standard', { copy: settings.autoCopy });
        }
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
        inputDiv.dataset.placeholder = 'Click here and paste (⌘V)…';
    }

    loadSettings();
    renderSettings();
    renderPreview('');
    inputDiv.focus();

    if ('serviceWorker' in navigator && /^https?:$/.test(location.protocol)) {
        window.addEventListener('load', () => {
            navigator.serviceWorker.register('sw.js').catch(() => { /* offline mode unavailable */ });
        });
    }
})();
