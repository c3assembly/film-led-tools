// @ts-check
const { test, expect } = require('@playwright/test');

const W = 3200;
const H = 1920;

// Load a generated 1000x1000 PNG (red→blue gradient, white 100px square in the centre).
async function loadTestImage(page) {
  const b64 = await page.evaluate(() => {
    const c = document.createElement('canvas');
    c.width = 1000;
    c.height = 1000;
    const x = c.getContext('2d');
    const g = x.createLinearGradient(0, 0, 1000, 1000);
    g.addColorStop(0, '#c04040');
    g.addColorStop(1, '#4040c0');
    x.fillStyle = g;
    x.fillRect(0, 0, 1000, 1000);
    x.fillStyle = '#fff';
    x.fillRect(450, 450, 100, 100);
    return c.toDataURL('image/png').split(',')[1];
  });
  await page.setInputFiles('#file', {
    name: 'test.png',
    mimeType: 'image/png',
    buffer: Buffer.from(b64, 'base64'),
  });
  await expect(page.locator('#empty')).toBeHidden();
  await settle(page);
}

// Wait for the requestAnimationFrame render to flush.
const settle = (page) =>
  page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));

const pixel = (page, x, y) =>
  page.evaluate(
    ([x, y]) => Array.from(document.getElementById('canvas').getContext('2d').getImageData(x, y, 1, 1).data),
    [x, y],
  );

const isBlack = ([r, g, b]) => r === 0 && g === 0 && b === 0;

// Simulate one full slider drag: input + change (= one undo step).
async function setSlider(page, key, value) {
  await page.evaluate(
    ([key, value]) => {
      const r = document.querySelector(`.control[data-key=${key}] input[type=range]`);
      r.value = String(value);
      r.dispatchEvent(new Event('input'));
      r.dispatchEvent(new Event('change'));
    },
    [key, value],
  );
  await settle(page);
}

const values = (page) =>
  page.evaluate(() =>
    Object.fromEntries(
      ['brightness', 'x', 'y', 'scale'].map((k) => [
        k,
        Number(document.querySelector(`.control[data-key=${k}] input[type=number]`).value),
      ]),
    ),
  );

const DEFAULTS = { brightness: 100, x: 0, y: 0, scale: 100 };

test.beforeEach(async ({ page }) => {
  // Relative, so it also works when baseURL is a sub-path (GitHub Pages).
  await page.goto('./');
});

test('starts empty with export disabled', async ({ page }) => {
  await expect(page.locator('#empty')).toBeVisible();
  await expect(page.locator('#export')).toBeDisabled();
  await expect(page.locator('#undo')).toBeDisabled();
  const size = await page.evaluate(() => {
    const c = document.getElementById('canvas');
    return [c.width, c.height];
  });
  expect(size).toEqual([W, H]);
});

test('loading an image enables export', async ({ page }) => {
  await loadTestImage(page);
  await expect(page.locator('#export')).toBeEnabled();
  await expect(page.locator('#filename')).toContainText('1000×1000');
  expect(await values(page)).toEqual(DEFAULTS);
});

test('scale 100% covers the frame; 50% leaves black edges', async ({ page }) => {
  await loadTestImage(page);
  for (const [x, y] of [[0, 0], [W - 1, 0], [0, H - 1], [W - 1, H - 1]]) {
    expect(isBlack(await pixel(page, x, y))).toBe(false);
  }
  await setSlider(page, 'scale', 50);
  for (const [x, y] of [[0, 0], [W - 1, 0], [0, H - 1], [W - 1, H - 1]]) {
    expect(isBlack(await pixel(page, x, y))).toBe(true);
  }
});

test('brightness scales pixel values', async ({ page }) => {
  await loadTestImage(page);
  expect(await pixel(page, W / 2, H / 2)).toEqual([255, 255, 255, 255]);
  await setSlider(page, 'brightness', 50);
  const [r, g, b] = await pixel(page, W / 2, H / 2);
  for (const c of [r, g, b]) expect(Math.abs(c - 127)).toBeLessThanOrEqual(2);
});

test('x/y offset moves the image', async ({ page }) => {
  await loadTestImage(page);
  // At 100% a 1000px image is scaled 3.2x, so the white marker spans ±160px around the centre.
  // +x moves right, +y moves up (canvas y grows downward).
  await setSlider(page, 'x', 500);
  await setSlider(page, 'y', 300);
  expect(await pixel(page, W / 2 + 500, H / 2 - 300)).toEqual([255, 255, 255, 255]);
  expect(await pixel(page, W / 2, H / 2)).not.toEqual([255, 255, 255, 255]);
});

test('undo reverts one adjustment at a time', async ({ page }) => {
  await loadTestImage(page);
  await setSlider(page, 'brightness', 150);
  await setSlider(page, 'x', 200);
  await setSlider(page, 'scale', 180);
  await expect(page.locator('#undo')).toHaveAttribute('data-count', '3');

  await page.click('#undo');
  expect(await values(page)).toEqual({ brightness: 150, x: 200, y: 0, scale: 100 });
  await page.click('#undo');
  expect(await values(page)).toEqual({ brightness: 150, x: 0, y: 0, scale: 100 });
  await page.keyboard.press('Control+z');
  expect(await values(page)).toEqual(DEFAULTS);
  await expect(page.locator('#undo')).toBeDisabled();

  await settle(page);
  expect(await pixel(page, W / 2, H / 2)).toEqual([255, 255, 255, 255]);
});

test('reset is undoable', async ({ page }) => {
  await loadTestImage(page);
  await setSlider(page, 'scale', 150);
  await page.click('#reset');
  expect(await values(page)).toEqual(DEFAULTS);
  await page.click('#undo');
  expect((await values(page)).scale).toBe(150);
});

test('dragging down on the preview lowers y', async ({ page }) => {
  await loadTestImage(page);
  const box = await page.locator('#frame').boundingBox();
  await page.mouse.move(box.x + 100, box.y + 100);
  await page.mouse.down();
  await page.mouse.move(box.x + 150, box.y + 140, { steps: 5 });
  await page.mouse.up();
  const v = await values(page);
  expect(v.x).toBeGreaterThan(0);
  expect(v.y).toBeLessThan(0);
  await expect(page.locator('#undo')).toHaveAttribute('data-count', '1');
});

test('per-control reset restores only that value and is undoable', async ({ page }) => {
  await loadTestImage(page);
  const resetY = page.locator('.control[data-key=y] .reset-one');
  await expect(resetY).toBeDisabled();
  await setSlider(page, 'brightness', 140);
  await setSlider(page, 'y', 250);
  await expect(resetY).toBeEnabled();
  await resetY.click();
  expect(await values(page)).toEqual({ brightness: 140, x: 0, y: 0, scale: 100 });
  await expect(resetY).toBeDisabled();
  await page.click('#undo');
  expect((await values(page)).y).toBe(250);
});

test('undo history is capped at 50', async ({ page }) => {
  await loadTestImage(page);
  for (let i = 1; i <= 60; i++) await setSlider(page, 'y', i);
  await expect(page.locator('#undo')).toHaveAttribute('data-count', '50');

  let undos = 0;
  while (await page.locator('#undo').isEnabled()) {
    await page.click('#undo');
    undos++;
  }
  expect(undos).toBe(50);
  // The 10 oldest steps were dropped, so we land on y = 10.
  expect((await values(page)).y).toBe(10);
});

test('export downloads a 3200x1920 PNG', async ({ page }) => {
  await loadTestImage(page);
  await setSlider(page, 'scale', 75);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  expect(download.suggestedFilename()).toBe('test_3200x1920_b100_x0_y0_s75.png');

  const stream = await download.createReadStream();
  const chunks = [];
  for await (const chunk of stream) chunks.push(chunk);
  const buf = Buffer.concat(chunks);

  expect(buf.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  expect(buf.toString('ascii', 12, 16)).toBe('IHDR');
  expect(buf.readUInt32BE(16)).toBe(W);
  expect(buf.readUInt32BE(20)).toBe(H);
});

test('export filename includes every adjustment, with signs', async ({ page }) => {
  await loadTestImage(page);
  await setSlider(page, 'brightness', 130);
  await setSlider(page, 'x', 200);
  await setSlider(page, 'y', -150);
  await setSlider(page, 'scale', 85);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  expect(download.suggestedFilename()).toBe('test_3200x1920_b130_x200_y-150_s85.png');
});
