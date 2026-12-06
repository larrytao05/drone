import { readFile } from 'node:fs/promises';
import { expect, test, type Download } from '@playwright/test';
import { draftFixture, importDraft, mapRegion, openBlankEditor } from './editor-helpers.js';

async function readPng(download: Download) {
  expect(download.suggestedFilename()).toBe('planned-shot.png');
  const png = await readFile((await download.path())!);
  expect(png.subarray(0, 8)).toEqual(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]));
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([800, 450]);
  return png;
}

test('plays, scrubs, reframes, and captures the current planned shot without tiles', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 1440, height: 960 });
  await openBlankEditor(page);
  await page.getByRole('button', { name: 'Camera preview', exact: true }).click();
  const panel = page.getByRole('region', { name: 'Planned camera preview' });
  await expect(panel.getByText('Complete a valid route and framing settings to preview the shot.')).toBeVisible();
  await expect(page.getByRole('textbox', { name: 'Route name' })).toBeEnabled();
  await importDraft(page, draftFixture());
  await expect(panel.getByText(/Framing estimate with synthetic scenery/)).toBeVisible();
  const map = mapRegion(page);
  await expect(map).toBeVisible();
  const mapBounds = (await map.boundingBox())!;
  const panelBounds = (await panel.boundingBox())!;
  expect(panelBounds.x).toBeGreaterThanOrEqual(mapBounds.x + mapBounds.width - 1);

  const capture = panel.getByRole('button', { name: 'Download PNG' });
  await expect(capture).toBeEnabled();
  const capturePng = async () => {
    const [download] = await Promise.all([page.waitForEvent('download'), capture.click()]);
    return readPng(download);
  };
  const initial = await capturePng();
  const slider = panel.getByRole('slider', { name: 'Shot timeline' });
  await expect(slider).toHaveValue('0');
  await panel.getByRole('button', { name: 'Play', exact: true }).click();
  await expect(slider).not.toHaveValue('0');
  await panel.getByRole('button', { name: 'Pause', exact: true }).click();
  await slider.press('End');
  const end = await slider.getAttribute('max');
  await expect.poll(async () => Number(await slider.inputValue())).toBeCloseTo(Number(end), 8);
  expect(await capturePng()).not.toEqual(initial);

  await panel.getByRole('combobox', { name: 'Lens' }).selectOption('95');
  await expect(panel.getByText(/95° H × .* V · 16:9/)).toBeVisible();
  const wide = await capturePng();
  await page.screenshot({ path: testInfo.outputPath('planned-shot-wide.png') });
  await panel.getByRole('combobox', { name: 'Lens' }).selectOption('35');
  expect(await capturePng()).not.toEqual(wide);

  const height = page.getByRole('textbox', { name: 'Height above takeoff' });
  await height.fill('-');
  await expect(capture).toHaveCount(0);
  await height.fill('55');
  await expect(panel.getByText(/55.0 m above takeoff/)).toBeVisible();
  await expect(slider).toHaveValue('0');
  await page.getByRole('button', { name: 'Hide camera preview', exact: true }).click();
  await expect(panel).toHaveCount(0);
  await expect(map).toBeVisible();
});

test('shows a below-takeoff target in the captured frame', async ({ page }) => {
  await openBlankEditor(page);
  await page.getByRole('button', { name: 'Camera preview', exact: true }).click();
  await importDraft(page, draftFixture({
    framing: {
      kind: 'face-target',
      coordinate: { latitude: '37.7752', longitude: '-122.4194' },
      height: '-10',
    },
  }));

  const panel = page.getByRole('region', { name: 'Planned camera preview' });
  const [download] = await Promise.all([
    page.waitForEvent('download'),
    panel.getByRole('button', { name: 'Download PNG' }).click(),
  ]);
  const png = await readPng(download);
  const [red, green, blue] = await page.evaluate(async (dataUrl) => {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.width;
    canvas.height = image.height;
    const context = canvas.getContext('2d')!;
    context.drawImage(image, 0, 0);
    return Array.from(context.getImageData(canvas.width / 2, canvas.height / 2, 1, 1).data);
  }, `data:image/png;base64,${png.toString('base64')}`);
  expect(red).toBeGreaterThan(200);
  expect(green).toBeGreaterThan(100);
  expect(blue).toBeLessThan(100);
});

test('restarts from the beginning after scrubbing to a fractional route endpoint', async ({ page }) => {
  await openBlankEditor(page);
  await page.getByRole('button', { name: 'Camera preview', exact: true }).click();
  const { points } = draftFixture();
  await importDraft(page, draftFixture({
    points: [
      { ...points[0], coordinate: { latitude: '37.77463', longitude: '-122.4198' } },
      { ...points[1], coordinate: { latitude: '37.7752', longitude: '-122.4197' } },
      { id: '33333333-3333-4333-8333-333333333333', coordinate: { latitude: '37.7750', longitude: '-122.4188' } },
    ],
    framing: {
      kind: 'face-target',
      coordinate: { latitude: '37.7755', longitude: '-122.4187' },
      height: '-15',
    },
  }));

  const panel = page.getByRole('region', { name: 'Planned camera preview' });
  const slider = panel.getByRole('slider', { name: 'Shot timeline' });
  await expect(slider).toBeEnabled();
  await slider.press('End');
  const max = await slider.getAttribute('max');
  await expect(slider).toHaveValue(max!);
  expect(await slider.evaluate((input: HTMLInputElement) => input.validity.valid)).toBe(true);
  await panel.getByRole('button', { name: 'Play', exact: true }).click();
  await expect.poll(async () => {
    const value = Number(await slider.inputValue());
    return value > 0 && value < Number(max) / 2;
  }).toBe(true);
});
