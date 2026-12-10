# film-led-tools
Quick tools for the film team to make quick image edits for the Geary studio LED wall.

## Geary Studio LED Image Adjustments (`index.html`)

A browser tool that fits an image to the LED wall and exports it at exactly **3200 × 1920 PNG**.
It runs entirely client-side, so images never leave your computer.

- **Open image**: use the button, or drag a file onto the preview.
- **Brightness**: 0–200% (default 100%).
- **X / Y offset**: in output pixels. Positive X moves the image right and positive Y moves it up. You can also drag on the preview.
- **Scale**: 50–200%. At 100% the image fills the whole frame and any overflow is cropped. Any area the image doesn't cover is black.
- **Reset**: each control has its own reset (↺) button, and **Reset all** restores every default. Both can be undone.
- **Undo**: up to 50 adjustments, with the ↶ button or Ctrl/⌘+Z. Each slider drag counts as one step.
- **Export PNG**: downloads a file identical to the preview. Its name records the settings: `<name>_3200x1920_b<brightness>_x<x>_y<y>_s<scale>.png`, for example `stage_3200x1920_b130_x200_y-150_s85.png`.

### Hosting
The site is plain static files with no build step. To serve it, open the repo's **Settings → Pages** and set it to deploy from the `main` branch, `/ (root)` folder.
To run it locally, open `index.html` in a browser, or run `python3 -m http.server`.

### Tests
The tests are Playwright browser tests, in `tests/`. They run on every pull request and on every push to `main`.
```bash
npm ci && npx playwright install chromium && npm test
```
