# ⚡ Word to Anki HTML Converter

A small web tool that turns tables and text copied from **Microsoft Word** into clean HTML, ready to paste into the HTML editor of an **Anki** card.

👉 **Live: [wordtoanki.batoch.fr](https://wordtoanki.batoch.fr)**

Everything runs in your browser: nothing is uploaded, and it works offline once visited.

## Usage

1. Copy the table or text in Word.
2. Paste it into the **Input** box (`Ctrl` + `V`, or `⌘` + `V` on Mac), or drop it there.
   With **Auto-paste on click** turned on, just click the empty box (it then says “Click here to paste…”).
3. The cleaned HTML appears in **Output** next to a **preview** of the card, and is copied to your clipboard.
4. In Anki, open the field's HTML editor (`Ctrl` + `Shift` + `X`) and paste.

Once converted, the output follows any correction you make in the Input box, and changing an option updates it right away.

### Controls

| Control | What it does |
|---|---|
| **Convert** | Cleans the input. `Ctrl` / `⌘` + `Enter` does the same. |
| **auto** switch (on the Convert button) | Converts as soon as you paste. On by default. |
| **Clear all** | Empties the input, output and preview. |
| **Auto-copy output** | Copies the result to the clipboard after each conversion. On by default. |
| **Auto-paste on click** | Clicking the empty Input box pastes the clipboard (the browser asks for permission once). |
| **Night mode** (preview) | Shows the card as in Anki's night mode. |
| 🌓 | Theme of the page: automatic, light or dark. |

## Cleaning options

Every option says what to **keep** from Word: checked = kept as in Word, unchecked = cleaned. Hover an option (or reach it with `Tab`) to see a pop-up with a before/after picture.

| Option | Default | When unchecked |
|---|---|---|
| Keep fonts | ☐ | The text uses your card's font. |
| Keep font sizes | ☐ | The text uses your card's size. |
| Keep text colors | ☑ | Colored text gets the normal card color. |
| Keep highlights & backgrounds | ☑ | Highlighter marks and shaded cells are removed. |
| Keep bold | ☑ | Bold text becomes normal. |
| Keep italic | ☑ | Italic text becomes normal. |
| Keep underline | ☑ | Underlined text becomes normal. |
| Keep space after paragraphs | ☐ | Word's 8 pt gap under every paragraph is removed, for tighter cards. |
| Keep Word table style | ☐ | Every table gets an outer border and the full card width. |

Your choices, and all the other settings, are remembered in your browser. **Reset to defaults** restores the table above.

## What the cleaning always does

- Removes Word-only markup: `mso-*` styles, `class`, `lang`, `width`/`valign`/`cellpadding`… attributes, `<o:p>` tags, Word conditional comments and bookmarks.
- Keeps the formatting Word defines through its styles (a color or bold set by a Word style), by copying it onto the text before removing the classes.
- Turns Word's fake list bullets (`·` in the Symbol font + padding) into clean `•`, `◦`, `▪`, `1.`.
- Collapses runs of `&nbsp;`, removes empty `<span>`s and shortens `margin`/`padding` (`margin: 0 0 8pt`).
- Makes Word's black borders (`windowtext`) follow the text color, so tables stay visible in Anki's night mode.
- Keeps plain text as typed: line breaks are kept and `<`, `&` show up literally.
- Shows the size of the HTML before and after (often two-thirds smaller).

**Images:** pictures copied from Word point to a temporary file on your computer, so they won't show up in Anki. The page warns you when that happens: copy each picture on its own in Word and paste it directly into the Anki field.

**Safety:** pasted content is sanitized (no scripts, event handlers or `javascript:` links) and the preview runs in a sandboxed frame.

## Install as an app

The site is a PWA: use **Install** in your browser's menu (or **Add to Home Screen** on a phone) to open it like an app, offline included.

## Development

No build step: the site is plain HTML, CSS and JavaScript.

| File | Role |
|---|---|
| `index.html`, `style.css` | Page and styles (light/dark theme, mobile layout) |
| `cleaner.js` | Cleaning engine, without UI (used by the page, the tests and the picture script) |
| `app.js` | Page logic: paste, settings, preview, clipboard, pop-ups, theme |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA: offline support, install, icons |
| `img/options/` | Before/after pictures of the cleaning options |
| `scripts/option-previews.js` | Regenerates those pictures with the real cleaner (needs Playwright) |
| `tests/` | Tests of the cleaning engine (with a real Word clipboard sample) and of the page files' consistency |

Serve it locally:

```bash
python3 -m http.server 8000
```

Run the tests (Node.js 20+); they also run on GitHub Actions for every push:

```bash
npm install
npm test
```

After changing the cleaner or an option, regenerate the pictures:

```bash
node scripts/option-previews.js
```

On every release, bump the version number in `index.html` (`?v=` after `style.css`, `cleaner.js`, `app.js`) and `CACHE` in `sw.js` to the same value, so browsers never mix old and new files. The tests check that they match.

## Hosting

The site is served by **GitHub Pages** from the `main` branch (repository root), with the custom domain set in the `CNAME` file. Don't delete `main`: that unpublishes the site.
