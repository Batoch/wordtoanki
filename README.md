# ⚡ Word to Anki HTML Converter

A small web tool that converts tables or text copied from **Microsoft Word** into clean HTML, ready to paste into the HTML editor of an **Anki** card.

👉 **Live: [wordtoanki.batoch.fr](https://wordtoanki.batoch.fr)**

## Features

- **Rich paste**: grabs the raw HTML from the clipboard (not just plain text).
- **Word HTML cleanup**:
  - strips `mso-*` styles, `class`, `lang`, `width`/`valign`/`cellpadding`… attributes, `<o:p>` tags and Word conditional comments;
  - keeps the styles Word defines through its classes (colors, bold… set by a Word style) by copying them inline first;
  - turns Word's fake list bullets (`·` in the Symbol font + padding) into clean `•`, `◦`, `▪`, `1.`;
  - collapses runs of `&nbsp;`, unwraps empty `<span>`s, shortens `margin`/`padding`;
  - `windowtext` borders become `currentColor`, so tables stay visible in Anki's night mode.
- **Tables**: every table gets a readable border style (`border-collapse`, 100% width).
- **Cleaning options** (saved): each one says what to **keep** from Word (checked = kept as in Word), with a pop-up showing a before/after picture when you hover it:
  - keep fonts, font sizes (off by default: the text uses your card's style);
  - keep text colors, highlights & backgrounds, bold, italic, underline (on by default);
  - keep space after paragraphs (off by default: Word adds 8 pt under every paragraph);
  - keep Word table style (off by default: tables get an outer border and the full width).
- **Live preview** of the card with Anki's default style, in day or night mode. Once converted, the output follows your edits in the input box.
- **Image warning**: images copied from Word point to a temporary file on your computer and won't show up in Anki; the page tells you so.
- **Auto-convert** on paste, **auto-copy** of the result, and optional **auto-paste**: when it's on, clicking the empty input box pastes the clipboard (the box then says “Click here to paste…”).
- **Settings are remembered** in your browser.
- **Light / dark theme** (follows your system, or forced with the 🌓 button) and a **mobile-friendly** layout.
- **Installable & offline** (PWA): install it from your browser's menu, it then works without a network.
- **Safe**: pasted content is sanitized (no scripts, event handlers or `javascript:` links) and the preview runs in a sandboxed frame.

## Usage

1. Copy the table / text in Word.
2. Paste (`Ctrl` + `V`, or `⌘` + `V` on Mac) into the **Input** area of the page.
3. The cleaned HTML appears in **Output**, with a preview, and is copied automatically.
4. In Anki, open the field's HTML editor (`Ctrl` + `Shift` + `X`) and paste.

### Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl` / `⌘` + `Enter` | Convert |

## Privacy

Everything runs in the browser; no data is sent anywhere.

## Development

No build step: the site is plain HTML, CSS and JavaScript.

| File | Role |
|---|---|
| `index.html`, `style.css` | Page and styles |
| `cleaner.js` | Cleaning engine (no UI, used by the page and the tests) |
| `app.js` | Page logic: paste, settings, preview, clipboard, theme |
| `sw.js`, `manifest.webmanifest`, `icons/` | PWA (offline support, install, icons) |
| `img/options/` | Before/after pictures of the cleaning options |
| `scripts/option-previews.js` | Regenerates those pictures with the real cleaner (needs Playwright) |
| `tests/` | Unit tests of the cleaning engine, with a real Word clipboard sample |

To serve it locally:

```bash
python3 -m http.server 8000
```

To run the tests (Node.js 20+):

```bash
npm install
npm test
```

The tests also run on GitHub Actions for every push.

After changing the cleaner or adding an option, regenerate the pictures:

```bash
node scripts/option-previews.js
```

On every release, bump the version number in `index.html` (`?v=` after `style.css`, `cleaner.js`, `app.js`) and `CACHE` in `sw.js` to the same value, so browsers never mix old and new files. The tests check that they match.

## Hosting

The site is served by **GitHub Pages** from the `main` branch (repository root), with the custom domain set in the `CNAME` file.
