/*
 * Regenerates img/options/<option>.png: the picture shown when hovering a
 * cleaning option. Each picture renders the same Word sample through the real
 * cleaner (cleaner.js) with the option unchecked (left) and checked (right).
 *
 * Needs Playwright with Chromium:  node scripts/option-previews.js
 */
'use strict';

const path = require('node:path');
const { chromium } = require('playwright');

const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'img', 'options');

const P = 'margin:0cm 0cm 8.0pt;line-height:107%';
const CELL = 'border:solid windowtext 1.0pt;padding:2px 8px';

const SAMPLES = {
    compactParagraphs:
        `<p style="${P}">Right atrium</p><p style="${P}">Right ventricle</p><p style="${P}">Pulmonary artery</p>`,
    removeFonts:
        `<p style="margin:0"><span style="font-family:'Times New Roman',serif">Mitral valve</span></p>` +
        `<p style="margin:0"><span style="font-family:'Courier New',monospace">Aortic valve</span></p>` +
        `<p style="margin:0"><span style="font-family:'Georgia',serif;font-style:italic">Tricuspid valve</span></p>`,
    removeFontSizes:
        `<p style="margin:0"><span style="font-size:24pt">Heart</span></p>` +
        `<p style="margin:0"><span style="font-size:7pt">four chambers, two valves</span></p>`,
    removeColors:
        `<p style="margin:0"><span style="color:#C00000">Arteries</span> carry blood</p>` +
        `<p style="margin:0"><span style="color:#2F5496">away</span> from the heart</p>`,
    removeHighlights:
        `<p style="margin:0 0 6px"><span style="background:yellow">Key fact</span> to learn</p>` +
        `<table style="border-collapse:collapse;margin:0 auto"><tr>` +
        `<td style="${CELL};background:#B4C6E7">Shaded</td><td style="${CELL}">cell</td></tr></table>`,
    keepBold:
        `<p style="margin:0">The <b>sinoatrial node</b></p><p style="margin:0">sets the <b>rhythm</b></p>`,
    keepItalic:
        `<p style="margin:0"><i>Staphylococcus aureus</i></p><p style="margin:0">is a bacterium</p>`,
    keepUnderline:
        `<p style="margin:0">Always check the</p><p style="margin:0"><u>contraindications</u></p>`,
    tableBorders:
        `<table style="border-collapse:collapse;border:none">` +
        `<tr><td style="padding:2px 8px"><b>Organ</b></td><td style="padding:2px 8px"><b>Role</b></td></tr>` +
        `<tr><td style="padding:2px 8px">Heart</td><td style="padding:2px 8px">Pump</td></tr>` +
        `<tr><td style="padding:2px 8px">Lungs</td><td style="padding:2px 8px">Gas exchange</td></tr></table>`
};

const PAGE = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
  html, body { margin: 0; background: #fff; }
  #shot { display: flex; width: 336px; font-family: -apple-system, 'Segoe UI', Roboto, Arial, sans-serif; }
  .col { flex: 1; min-width: 0; }
  .col + .col { border-left: 1px solid #e5e7eb; }
  .head { font-size: 11px; font-weight: 700; padding: 5px 8px; background: #f3f4f6; color: #4b5563;
          border-bottom: 1px solid #e5e7eb; }
  .col.on .head { background: #e0e7ff; color: #3730a3; }
  .card { height: 100px; overflow: hidden; box-sizing: border-box; padding: 10px 8px;
          font-family: arial; font-size: 14px; text-align: center; color: #000; }
  .card table { margin-left: auto; margin-right: auto; }
</style></head><body><div id="shot">
  <div class="col"><div class="head">☐ Unchecked</div><div class="card" id="off"></div></div>
  <div class="col on"><div class="head">☑ Checked</div><div class="card" id="on"></div></div>
</div></body></html>`;

(async () => {
    const browser = await chromium.launch();
    const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 400, height: 300 } });
    await page.setContent(PAGE);
    await page.addScriptTag({ path: path.join(ROOT, 'cleaner.js') });

    for (const [option, html] of Object.entries(SAMPLES)) {
        await page.evaluate(([option, html]) => {
            const { cleanWordHtml, DEFAULT_OPTIONS } = window.WordCleaner;
            for (const [id, value] of [['off', false], ['on', true]]) {
                const opts = Object.assign({}, DEFAULT_OPTIONS, { [option]: value });
                document.getElementById(id).innerHTML = cleanWordHtml(html, opts).html;
            }
        }, [option, html]);
        await page.locator('#shot').screenshot({ path: path.join(OUT, `${option}.png`) });
        console.log(`img/options/${option}.png`);
    }
    await browser.close();
})();
