# ⚡ Word to Anki HTML Converter

A small web tool (a single HTML page, no dependencies) that converts tables or text copied from **Microsoft Word** into clean HTML, ready to paste into the HTML editor of an **Anki** card.

👉 **Live: [wordtoanki.batoch.fr](https://wordtoanki.batoch.fr)**

## Features

- **Rich paste**: grabs the raw HTML from the clipboard (not just plain text).
- **Word HTML cleanup**: strips `mso-*` styles, `class` attributes, Word conditional comments and empty `<span>`s.
- **Tables**: automatically adds a readable border style (`border-collapse`, 100% width).
- **Enhanced mode**: on top of the cleanup, forces `margin-bottom: 0cm` on every paragraph for more compact cards.
- **Auto-convert** on paste (Standard or Enhanced, via the mini toggles on the buttons).
- **Auto-copy**: the result goes straight to your clipboard.
- **Auto-paste** (optional): clicking the input area reads the clipboard (the browser will ask for permission).

## Usage

1. Copy the table / text in Word.
2. Paste (`Ctrl` + `V`) into the **Input** area of the page.
3. The cleaned HTML appears in **Output** and is copied automatically.
4. In Anki, open the field's HTML editor (`Ctrl` + `Shift` + `X`) and paste.

### Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl` + `Enter` | Standard conversion |
| `Ctrl` + `Shift` + `Enter` | Enhanced conversion |

## Offline use

Everything runs in the browser; no data is sent anywhere. Just download `index.html` and open it locally.

## Hosting

The site is served by **GitHub Pages** from the `main` branch (repository root), with the custom domain set in the `CNAME` file.
