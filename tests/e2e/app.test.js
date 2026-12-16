'use strict';

// Browser tests of the page itself (Chromium, through Playwright).
// Run with: npm run test:e2e

const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright');
const { serve, openPage, paste, fixture } = require('./helpers');

let browser;
let site;

before(async () => {
    browser = await chromium.launch();
    site = await serve();
});

after(async () => {
    await browser.close();
    site.server.close();
});

const WORD = fixture('word-clipboard.html');
const text = (page, selector) => page.$eval(selector, el => el.textContent.trim());

describe('page', () => {
    test('loads with no error and no Content-Security-Policy violation', async () => {
        const { context, page, errors } = await openPage(browser, site);
        await paste(page, WORD); // also renders the sandboxed preview
        await page.click('#optionsPanel summary');
        await page.hover('label:has([data-option="keepColors"])');
        await page.waitForTimeout(300);
        // Expected noise: Word's local image can't load, and Playwright's own
        // service-worker blocking trips on the sandboxed preview.
        const real = errors.filter(e => !/Not allowed to load local resource: file:|Service worker is disabled/.test(e));
        assert.deepEqual(real, []);
        assert.deepEqual(await page.evaluate(() => window.__csp), []);
        await context.close();
    });

    test('a Word paste is converted, with real lists, and previewed', async () => {
        const { context, page } = await openPage(browser, site);
        await paste(page, WORD);
        const output = await page.inputValue('#output');
        assert.match(output, /<ul style="text-align: left"><li>Right atrium<\/li>/);
        assert.match(output, /<ol start="2" style="text-align: left"><li>Second step<\/li>/);
        const preview = page.frameLocator('#preview');
        assert.equal(await preview.locator('ul li').first().textContent(), 'Right atrium');
        await context.close();
    });

    test('“Keep Word’s list layout” brings back the typed bullets', async () => {
        const { context, page } = await openPage(browser, site);
        await paste(page, WORD);
        await page.click('#optionsPanel summary');
        await page.check('[data-option="keepListLayout"]');
        assert.match(await page.inputValue('#output'), /•&nbsp;Right atrium/);
        assert.doesNotMatch(await page.inputValue('#output'), /<ul>/);
        await context.close();
    });

    test('no horizontal scrolling on a phone, in every language', async () => {
        for (const locale of ['en-US', 'fr-FR', 'ko-KR']) {
            const { context, page } = await openPage(browser, site, { context: { locale, viewport: { width: 360, height: 740 } } });
            await paste(page, WORD);
            const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
            assert.ok(overflow <= 0, `${locale}: ${overflow}px too wide`);
            await context.close();
        }
    });
});

describe('black text', () => {
    const BLACK = '<p style="color:black">Black text</p><p>normal</p>';

    test('is automatic by default: no pop-up', async () => {
        const { context, page } = await openPage(browser, site);
        await paste(page, BLACK);
        assert.doesNotMatch(await page.inputValue('#output'), /black/);
        assert.equal(await page.isVisible('#blackHelp'), false);
        await context.close();
    });

    test('kept black: a pop-up offers to make it automatic', async () => {
        const { context, page } = await openPage(browser, site);
        await page.click('#optionsPanel summary');
        await page.check('[data-option="keepBlackText"]');
        await paste(page, BLACK);
        assert.match(await page.inputValue('#output'), /color: black/);
        assert.equal(await page.isVisible('#blackHelp'), true);
        assert.match(await text(page, '#blackHelpText'), /Keep black text/);
        await page.click('#blackFix');
        assert.equal(await page.isVisible('#blackHelp'), false);
        assert.equal(await page.isChecked('[data-option="keepBlackText"]'), false);
        assert.doesNotMatch(await page.inputValue('#output'), /black/);
        await context.close();
    });

    test('“Keep black” closes the pop-up for good', async () => {
        const { context, page } = await openPage(browser, site);
        await page.click('#optionsPanel summary');
        await page.check('[data-option="keepBlackText"]');
        await paste(page, BLACK);
        await page.click('#blackKeep');
        assert.equal(await page.isVisible('#blackHelp'), false);
        await page.reload();
        await paste(page, BLACK);
        assert.match(await page.inputValue('#output'), /color: black/);
        assert.equal(await page.isVisible('#blackHelp'), false);
        await context.close();
    });
});

describe('copy and clear', () => {
    test('the copy button says “Copied” for a moment, and the clipboard has the output', async () => {
        const { context, page } = await openPage(browser, site, { grant: ['clipboard-read', 'clipboard-write'] });
        await paste(page, WORD);
        await page.waitForTimeout(1700); // the automatic copy's own "Copied" is over
        assert.equal(await text(page, '#copyLabel'), 'Copy to clipboard');
        assert.equal(await page.isVisible('#copyAutoBadge'), true);
        await page.click('#copyBtn');
        await page.waitForFunction(() => document.getElementById('copyLabel').textContent === '✓ Copied', null, { timeout: 1000 });
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), await page.inputValue('#output'));
        await page.waitForTimeout(1700);
        assert.equal(await text(page, '#copyLabel'), 'Copy to clipboard');
        await context.close();
    });

    test('“Clear all” can be undone with the Undo button', async () => {
        const { context, page } = await openPage(browser, site);
        await paste(page, WORD);
        const before = await page.inputValue('#output');
        await page.click('#clearBtn');
        assert.equal(await page.inputValue('#output'), '');
        await page.click('#status .status-action');
        assert.equal(await page.inputValue('#output'), before);
        assert.match(await text(page, '#input-div'), /Heart anatomy/);
        await context.close();
    });

    test('“Clear all” can be undone with Ctrl+Z, until something new is pasted', async () => {
        const { context, page } = await openPage(browser, site);
        await paste(page, WORD);
        await page.click('#clearBtn');
        await page.keyboard.press('Control+z');
        assert.match(await text(page, '#input-div'), /Heart anatomy/);

        await page.click('#clearBtn');
        await paste(page, '<p>new</p>');
        await page.keyboard.press('Control+z');
        assert.equal(await text(page, '#input-div'), 'new');
        await context.close();
    });
});

describe('languages', () => {
    test('French and Korean are picked from the browser', async () => {
        for (const [locale, lang, convert] of [['fr-FR', 'fr', 'Convertir'], ['ko-KR', 'ko', '변환'], ['de-DE', 'en', 'Convert']]) {
            const { context, page } = await openPage(browser, site, { context: { locale } });
            assert.equal(await page.getAttribute('html', 'lang'), lang);
            assert.equal(await text(page, '#convertBtn'), convert);
            assert.equal(await text(page, '#langCode'), lang.toUpperCase());
            await context.close();
        }
    });

    test('the language button changes it and remembers the choice', async () => {
        const { context, page } = await openPage(browser, site, { context: { locale: 'fr-FR' } });
        await paste(page, WORD);
        await page.selectOption('#langSelect', 'ko');
        assert.equal(await text(page, '#convertBtn'), '변환');
        assert.equal(await page.getAttribute('#input-div', 'data-placeholder'), '여기를 클릭하고 붙여넣으세요 (Ctrl+V)…');
        await page.reload();
        assert.equal(await text(page, '#convertBtn'), '변환');
        await page.selectOption('#langSelect', 'auto');
        assert.equal(await text(page, '#convertBtn'), 'Convertir');
        await page.reload();
        assert.equal(await text(page, '#convertBtn'), 'Convertir');
        await context.close();
    });

    test('option pop-ups are translated', async () => {
        const { context, page } = await openPage(browser, site, { context: { locale: 'fr-FR' } });
        await page.click('#optionsPanel summary');
        await page.hover('label:has([data-option="keepBlackText"])');
        assert.equal(await text(page, '#tipTitle'), 'Garder le texte noir');
        assert.match(await text(page, '.tip-heads'), /Décoché\s+☑ Coché/);
        await context.close();
    });
});

describe('clipboard access', () => {
    const DENIED = () => {
        const status = Object.assign(new EventTarget(), { state: 'denied' });
        navigator.permissions.query = async () => status;
        window.__permission = status;
    };

    test('a switch whose access is refused does not look on, until access is given', async () => {
        const { context, page } = await openPage(browser, site, { init: DENIED, context: { viewport: { width: 1920, height: 900 } } });
        await page.check('#autoPaste', { force: true });
        await page.waitForTimeout(200);
        assert.equal(await page.getAttribute('label:has(#autoPaste)', 'data-access'), 'blocked');
        assert.equal(await text(page, '#autoPasteNote'), 'Access blocked');
        assert.match(await page.getAttribute('#input-div', 'data-placeholder'), /Ctrl\+V/);
        // The blocked help points at Chrome's crossed-out clipboard icon.
        const tipX = await page.$eval('.paste-help-arrow', el => { const r = el.getBoundingClientRect(); return Math.round(r.left + r.width / 2); });
        assert.ok(Math.abs(tipX - (1920 - 624)) <= 1, `arrow at ${tipX}`);

        await page.evaluate(() => { window.__permission.state = 'granted'; window.__permission.dispatchEvent(new Event('change')); });
        await page.waitForTimeout(200);
        assert.equal(await page.getAttribute('label:has(#autoPaste)', 'data-access'), null);
        assert.equal(await page.getAttribute('#input-div', 'data-placeholder'), 'Click here to paste…');
        assert.match(await text(page, '#status'), /allowed/);
        await context.close();
    });

    test('“Got it” hides the help for good', async () => {
        const { context, page } = await openPage(browser, site, { init: DENIED });
        await page.check('#autoPaste', { force: true });
        await page.click('#pasteHelpClose');
        await page.uncheck('#autoPaste', { force: true });
        await page.check('#autoPaste', { force: true });
        await page.waitForTimeout(200);
        assert.equal(await page.isVisible('#pasteHelp'), false);
        await page.reload();
        await page.click('#input-div');
        await page.waitForTimeout(200);
        assert.equal(await page.isVisible('#pasteHelp'), false);
        await context.close();
    });
});
