// Retain the two captured window surfaces and the visible gap between them.
const assert = require('node:assert/strict');
const { readFileSync, writeFileSync } = require('node:fs');
const { createRequire } = require('node:module');
const { resolve } = require('node:path');

const root = resolve(__dirname, '../..');
const load = createRequire(resolve(root, 'build/documentation-tools/package.json'));
const { PNG } = load('pngjs');
const directory = resolve(root, 'build/documentation-captures');
const { parent, child, scaleFactor } = JSON.parse(readFileSync(resolve(directory, 'compact-model-bounds.json'), 'utf8'));
assert.ok(Number.isFinite(scaleFactor) && scaleFactor > 0, 'Missing capture display scale');

const left = Math.min(parent.x, child.x);
const top = Math.min(parent.y, child.y);
const surfaces = [ ['parent', parent], ['child', child] ].map(([name, bounds]) => {
  const image = PNG.sync.read(readFileSync(resolve(directory, `compact-model-${name}.png`)));
  assert.ok(Math.abs(image.width - bounds.width * scaleFactor) <= 3 &&
    Math.abs(image.height - bounds.height * scaleFactor) <= 3, `${name} capture differs from its native window bounds`);
  return { image, x: Math.round((bounds.x - left) * scaleFactor), y: Math.round((bounds.y - top) * scaleFactor) };
});
const [owner, popup] = surfaces;
assert.ok(owner.y + owner.image.height < popup.y || popup.y + popup.image.height < owner.y,
  'Capture the menu with space above or below the composer so both windows are visible');
const output = new PNG({
  width: Math.max(...surfaces.map(({ x, image }) => x + image.width)),
  height: Math.max(...surfaces.map(({ y, image }) => y + image.height)),
});
output.data.fill(0);
for (const { image, x, y } of surfaces) {
  PNG.bitblt(image, output, 0, 0, image.width, image.height, x, y);
}
writeFileSync(resolve(directory, 'compact-model-menu.png'), PNG.sync.write(output));
