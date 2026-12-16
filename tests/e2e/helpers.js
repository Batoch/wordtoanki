'use strict';

// Shared setup for the browser tests: a tiny static server for the site and
// a page opener that records errors and Content-Security-Policy violations.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..', '..');
const TYPES = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'text/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.png': 'image/png',
    '.svg': 'image/svg+xml',
    '.json': 'application/json',
    '.webmanifest': 'application/manifest+json'
};

/** Serve the repository root on a free port. */
function serve() {
    return new Promise(resolve => {
        const server = http.createServer((req, res) => {
            let file = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
            if (file.endsWith('/')) file += 'index.html';
            file = path.join(ROOT, file);
            if (!file.startsWith(ROOT) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
                res.writeHead(404);
                res.end();
                return;
            }
            res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream' });
            fs.createReadStream(file).pipe(res);
        });
        server.listen(0, '127.0.0.1', () => {
            const origin = `http://127.0.0.1:${server.address().port}`;
            resolve({ server, origin, url: `${origin}/` });
        });
    });
}

/**
 * Open the page in a fresh browser context.
 * @param {object} o  { context: newContext options, grant: permissions, init: init script, storage: localStorage values }
 */
async function openPage(browser, site, o = {}) {
    const context = await browser.newContext({ serviceWorkers: 'block', locale: 'en-US', ...(o.context || {}) });
    if (o.grant) await context.grantPermissions(o.grant, { origin: site.origin });
    await context.addInitScript(() => {
        window.__csp = [];
        document.addEventListener('securitypolicyviolation', e => window.__csp.push(`${e.violatedDirective} ${e.blockedURI}`));
    });
    if (o.storage) {
        await context.addInitScript(values => {
            if (sessionStorage.getItem('__seeded')) return; // only before the first load
            sessionStorage.setItem('__seeded', '1');
            for (const [k, v] of Object.entries(values)) localStorage.setItem(k, v);
        }, o.storage);
    }
    if (o.init) await context.addInitScript(o.init);
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto(site.url);
    return { context, page, errors };
}

/** Paste HTML into the input like the browser does (a real paste event). */
function paste(page, html) {
    return page.evaluate(content => {
        const data = new DataTransfer();
        data.setData('text/html', content);
        const event = new ClipboardEvent('paste', { clipboardData: data, bubbles: true, cancelable: true });
        document.getElementById('input-div').dispatchEvent(event);
    }, html);
}

const fixture = name => fs.readFileSync(path.join(ROOT, 'tests', 'fixtures', name), 'utf8');

module.exports = { serve, openPage, paste, fixture };
