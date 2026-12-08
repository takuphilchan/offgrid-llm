import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const desktopRoot = join(repositoryRoot, 'apps', 'desktop');
const requireFromDesktop = createRequire(join(desktopRoot, 'package.json'));
const appBuilderEntry = requireFromDesktop.resolve('app-builder-lib');
const { runIconsTool } = requireFromDesktop(join(dirname(appBuilderEntry), 'toolsets', 'icons.js'));
const source = join(desktopRoot, 'assets', 'icon-192.svg');
const temporaryRoot = await mkdtemp(join(tmpdir(), 'offgrid-icons-'));

try {
  const setDirectory = join(temporaryRoot, 'set');
  const icoDirectory = join(temporaryRoot, 'ico');
  const icnsDirectory = join(temporaryRoot, 'icns');
  await Promise.all([setDirectory, icoDirectory, icnsDirectory].map(path => mkdir(path)));

  await runIconsTool({ inputFile: source, outputFormat: 'set', outDir: setDirectory });

  const pngs = (await readdir(setDirectory))
    .map(name => ({ name, size: Number.parseInt(name, 10) }))
    .filter(file => file.name.endsWith('.png') && Number.isFinite(file.size))
    .sort((left, right) => right.size - left.size);
  if (pngs.length === 0 || pngs[0].size < 512) {
    throw new Error('Icon generation did not produce a PNG of at least 512 pixels.');
  }

  // Reuse the rendered sizes. The tool's ICO/ICNS paths resize concurrently,
  // exhausting WASM memory on some Windows hosts; containers need no rerender.
  const frames = new Map(await Promise.all(pngs.map(async ({ name, size }) =>
    [size, await readFile(join(setDirectory, name))])));
  const icoSizes = [16, 24, 32, 48, 64, 128, 256];
  const icoHeader = Buffer.alloc(6 + icoSizes.length * 16);
  icoHeader.writeUInt16LE(1, 2);
  icoHeader.writeUInt16LE(icoSizes.length, 4);
  let offset = icoHeader.length;
  const icoFrames = icoSizes.map((size, i) => {
    const png = frames.get(size);
    if (!png) throw new Error(`Missing ${size}px icon frame`);
    const entry = 6 + i * 16;
    icoHeader[entry] = icoHeader[entry + 1] = size === 256 ? 0 : size;
    icoHeader.writeUInt16LE(1, entry + 4);
    icoHeader.writeUInt16LE(32, entry + 6);
    icoHeader.writeUInt32LE(png.length, entry + 8);
    icoHeader.writeUInt32LE(offset, entry + 12);
    offset += png.length;
    return png;
  });
  await writeFile(join(icoDirectory, 'icon.ico'), Buffer.concat([icoHeader, ...icoFrames]));
  const icnsFrames = [['icp4',16], ['icp5',32], ['icp6',64], ['ic07',128],
    ['ic08',256], ['ic09',512], ['ic11',32], ['ic12',64], ['ic13',512]]
    .map(([type, size]) => {
      const png = frames.get(size);
      if (!png) throw new Error(`Missing ${size}px icon frame`);
      const header = Buffer.alloc(8);
      header.write(type, 0, 'ascii');
      header.writeUInt32BE(8 + png.length, 4);
      return Buffer.concat([header, png]);
    });
  const icnsHeader = Buffer.alloc(8);
  icnsHeader.write('icns');
  icnsHeader.writeUInt32BE(8 + icnsFrames.reduce((sum, frame) => sum + frame.length, 0), 4);
  await writeFile(join(icnsDirectory, 'icon.icns'), Buffer.concat([icnsHeader, ...icnsFrames]));

  const outputs = [
    [join(setDirectory, pngs[0].name), join(desktopRoot, 'assets', 'icon.png')],
    [join(icoDirectory, 'icon.ico'), join(desktopRoot, 'assets', 'icon.ico')],
    [join(icnsDirectory, 'icon.icns'), join(desktopRoot, 'assets', 'icon.icns')]
  ];
  for (const [input, output] of outputs) {
    const details = await stat(input);
    if (details.size === 0) throw new Error(`Generated icon is empty: ${input}`);
    await copyFile(input, output);
  }

  // Tray marks have their own optical weight; shrinking the launcher PNG
  // makes the three layers faint at 16 logical pixels.
  // Keep the OS launcher badge separate from the transparent, theme-aware tray
  // mark. Adding a launcher background must never change tray contrast.
  const vector = await readFile(join(desktopRoot, 'assets', 'tray-mark.svg'), 'utf8');
  for (const [theme, color] of [['light', '#202124'], ['dark', '#ffffff']]) {
    const traySource = join(temporaryRoot, `tray-${theme}.svg`);
    const traySet = join(temporaryRoot, `tray-${theme}`);
    await mkdir(traySet);
    await writeFile(traySource, vector.replace('viewBox="8 8 48 48"', 'viewBox="10 10 44 44"')
      .replace('stroke-width="3.25"', 'stroke-width="4.25"').replace('stroke="#202124"', `stroke="${color}"`));
    await runIconsTool({inputFile:traySource,outputFormat:'set',outDir:traySet});
    for (const [size, suffix] of [[16, ''], [32, '@2x']])
      await copyFile(join(traySet, `${size}x${size}.png`), join(desktopRoot, 'assets', `tray-${theme}${suffix}.png`));
  }

  // Windows notification-area icons use the same badge as the launcher, with
  // a larger, heavier glyph to retain the three layers at 16 logical pixels.
  const badgeSource = join(temporaryRoot, 'tray-badge.svg');
  const badgeSet = join(temporaryRoot, 'tray-badge');
  await mkdir(badgeSet);
  const badge = (await readFile(source, 'utf8'))
    .replace('<g fill=', '<g transform="translate(32 32) scale(1.16) translate(-32 -32)" fill=')
    .replace('stroke-width="3.5"', 'stroke-width="3.8"');
  await writeFile(badgeSource, badge);
  await runIconsTool({inputFile:badgeSource,outputFormat:'set',outDir:badgeSet});
  for (const [size, suffix] of [[16, ''], [32, '@2x']])
    await copyFile(join(badgeSet, `${size}x${size}.png`), join(desktopRoot, 'assets', `tray-badge${suffix}.png`));

  console.log(`Generated desktop icons from ${source}`);
} finally {
  await rm(temporaryRoot, { recursive: true, force: true });
}
