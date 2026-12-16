# ⚡ Word to Anki HTML Converter

A small web tool that turns tables and text copied from **Microsoft Word** (or Google Docs) into clean HTML, ready to paste into the HTML editor of an **Anki** card.

👉 **Live: [wordtoanki.batoch.fr](https://wordtoanki.batoch.fr)**

Everything runs in your browser: nothing is uploaded, and it works offline once visited. The page is in English, French and Korean (picked from your browser; the 🌐 button changes it).

## Usage

1. Copy the table or text in Word.
2. Paste it into the **Input** box (`Ctrl` + `V`, or `⌘` + `V` on Mac), or drop it there.
   With **Auto-paste on click** turned on, just click the empty box (it then says “Click here to paste…”).
3. The cleaned HTML appears in **Output** next to a **preview** of the card, and is copied to your clipboard (the button says **✓ Copied** for a moment).
4. In Anki, open the field's HTML editor (`Ctrl` + `Shift` + `X`) and paste.

Once converted, the output follows any correction you make in the Input box, and changing an option updates it right away.

### Controls

| Control | What it does |
|---|---|
| **Convert** | Cleans the input. `Ctrl` / `⌘` + `Enter` does the same. |
| **auto** switch (on the Convert button) | Converts as soon as you paste. On by default. |
| **Clear all** | Empties the input, output and preview. **Undo** in the status line (or `Ctrl` / `⌘` + `Z`) brings them back, until you paste or type something new. |
| **Auto-copy output** | Copies the result to the clipboard after each conversion. On by default. While it works, the **Copy to clipboard** button shows an **⚡ Auto** badge. |
| **Auto-paste on click** | Clicking the empty Input box pastes the clipboard. When you turn it on, a pop-up points to the browser button to press: **Allow** in Chrome/Edge's prompt (asked once), or how to unblock the clipboard if it was refused; in Firefox/Safari, the small **Paste** button that appears next to the pointer. Click **Got it** and the pop-up never shows again (the status line still tells you if the clipboard is blocked). |
| 🎴 **Card type** (preview) | Renders the preview with your own Anki card type (see below). |
| **Night mode** (preview) | Shows the card as in Anki's night mode. |
| 🌐 | Language of the page: automatic (from your browser), English, Français or 한국어. |
| 🌓 | Theme of the page: automatic, light or dark. |

If the browser refuses the clipboard, a switch that is on doesn't look on: its track is hatched, the knob waits in the middle with a **!**, and a note next to it says why (**Allow access**, **Access blocked**, **Copy blocked**). Click the note to ask again or to see how to unblock it. In Chrome, the blocked pop-up points to the crossed-out clipboard icon at the right of the address bar.

## Cleaning options

Every option says what to **keep** from Word: checked = kept as in Word, unchecked = cleaned. Hover an option (or reach it with `Tab`) to see a pop-up with a before/after picture.

| Option | Default | When unchecked |
|---|---|---|
| Keep fonts | ☐ | The text uses your card's font. |
| Keep font sizes | ☐ | The text uses your card's size. |
| Keep text colors | ☑ | Colored text gets the normal card color. |
| Keep black text | ☐ | Black set in Word or Google Docs (text and table borders) follows the card's text color: black in day mode, white in night mode. |
| Keep highlights & backgrounds | ☑ | Highlighter marks and shaded cells are removed. |
| Keep bold | ☑ | Bold text becomes normal. |
| Keep italic | ☑ | Italic text becomes normal. |
| Keep underline | ☑ | Underlined text becomes normal. |
| Keep space after paragraphs | ☐ | Word's 8 pt gap under every paragraph is removed, for tighter cards. |
| Keep Word's list layout | ☐ | Word's typed bullets and numbers become real HTML lists (`<ul>`/`<ol>`, nested by level, numbering kept), aligned left. Checked: the bullets stay typed text in indented paragraphs, as in earlier versions. |
| Keep Word table style | ☐ | Every table gets an outer border and the full card width. |

Your choices, and all the other settings, are remembered in your browser. **Reset to defaults** restores the table above.

If you check **Keep black text** and the result has black text, a pop-up warns that it won't be readable in Anki's night mode and offers to **make black automatic** (or **keep black**, and it won't ask again).

## Card type for the preview

By default the preview uses Anki's **Basic** card. To see the result exactly as in your deck, click **🎴 Default card** above the preview:

1. In Anki, open **Tools → Manage Note Types**, select your note type and click **Cards…**.
2. Copy the **Front template**, **Back template** and **Styling** boxes into the matching boxes of the page.
3. Choose the **field** that receives the converted HTML (the list is read from your templates) and the **side** to show (question or answer).
4. **Save**: the preview now uses your templates and styling, and the page remembers it.

The other fields show as placeholders, like *(Front)*. The preview understands `{{Field}}`, `{{FrontSide}}`, `{{#Field}}…{{/Field}}`, `{{^Field}}…{{/Field}}` and the `text:`, `cloze:`, `type:`, `hint:` and `tts` filters.

- **Export** saves the card type as a `.json` file; **Import file…** loads such a file, or a `.css` file into Styling. Handy to move it to another browser or share it.
- **Anki default** puts back the Basic card.
- Only the preview changes: the converted HTML stays the same.
- Scripts in templates don't run in the preview, and fonts or images from your Anki media folder can't be shown.

## What the cleaning always does

- Removes Word-only markup: `mso-*` styles, `class`, `lang`, `width`/`valign`/`cellpadding`… attributes, `<o:p>` tags, Word conditional comments and bookmarks.
- Keeps the formatting Word defines through its styles (a color or bold set by a Word style), by copying it onto the text before removing the classes.
- Turns Word's fake list bullets (`·` in the Symbol font + padding) into real lists, or into clean `•`, `◦`, `▪`, `1.` with **Keep Word's list layout**.
- Cleans Google Docs' clipboard: the `<b style="font-weight:normal">` around everything and the styles that only restate the default (`font-weight: 400`, `font-style: normal`, `text-decoration: none`, `background-color: transparent`…). They are kept when they undo an inherited style (a non-bold word in a bold heading), so Word content is unchanged.
- Collapses runs of `&nbsp;`, removes empty `<span>`s and shortens `margin`/`padding` (`margin: 0 0 8pt`).
- Makes Word's black borders (`windowtext`) follow the text color, so tables stay visible in Anki's night mode.
- Keeps plain text as typed: line breaks are kept and `<`, `&` show up literally.
- Shows the size of the HTML before and after (often two-thirds smaller).

**Images:** pictures copied from Word point to a temporary file on your computer, so they won't show up in Anki. The page warns you when that happens: copy each picture on its own in Word and paste it directly into the Anki field.

**Safety:** pasted content is sanitized (no scripts, event handlers or `javascript:` links), the preview runs in a sandboxed frame, and a Content-Security-Policy lets only the site's own scripts run (plus Cloudflare Web Analytics, which Cloudflare adds to the page).

## Install as an app

The site is a PWA: use **Install** in your browser's menu (or **Add to Home Screen** on a phone) to open it like an app, offline included.

## Development

No build step: the site is plain HTML, CSS and JavaScript.

| File | Role |
|---|---|
| `index.html`, `style.css` | Page and styles (light/dark theme, mobile layout) |
| `cleaner.js` | Cleaning engine, without UI (used by the page, the tests and the picture script) |
| `cardtype.js` | Renders Anki card templates (front/back + styling) for the preview |
| `app.js` | Page logic: paste, settings, preview, clipboard, pop-ups, theme, language |
| `i18n.js` | Interface texts in English, French and Korean |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA: offline support, install, icons |
| `img/options/` | Before/after pictures of the cleaning options |
| `scripts/option-previews.js` | Regenerates those pictures with the real cleaner (needs Playwright) |
| `tests/` | Tests of the cleaning engine (with real Word and Google Docs clipboard samples), of the card template rendering, of the translations and of the page files' consistency |
| `tests/e2e/` | Browser tests of the page (Chromium through Playwright) |

Serve it locally:

```bash
python3 -m http.server 8000
```

Run the tests (Node.js 20+); they also run on GitHub Actions for every push:

```bash
npm install
npm test
```

Browser tests (paste, options, pop-ups, languages, clipboard access, phone layout, no Content-Security-Policy violation):

```bash
npx playwright install chromium
npm run test:e2e
```

After changing the cleaner or an option, regenerate the pictures:

```bash
npm run previews
```

A new interface text goes into `i18n.js` in all three languages (the tests check it).

The Content-Security-Policy in `index.html` allows the small inline theme script by its hash: if you change that script, update the hash (the tests check it and print the right one in the error).

On every release, bump the version number in `index.html` (`?v=` after `style.css`, `cleaner.js`, `cardtype.js`, `i18n.js`, `app.js`) and `CACHE` in `sw.js` to the same value, so browsers never mix old and new files. The tests check that they match.

## Hosting

The site is served by **GitHub Pages** from the `main` branch (repository root), with the custom domain set in the `CNAME` file. Don't delete `main`: that unpublishes the site.
