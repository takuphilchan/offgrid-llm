import assert from 'node:assert/strict';
import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

// Use real parent/child bounds and Chromium rendering while keeping both
// OS windows hidden. Physical focus and pointer delivery require a test desktop.
export async function checkCommandPopups({app, page, expect, capture, output, modelCount}) {
  const parentWindow = await app.browserWindow(page);
  const parentId = await parentWindow.evaluate(win => win.id);
  const bounds = () => parentWindow.evaluate(win => win.getBounds());
  const picker = page.locator('.composer-actions .model-select-trigger');
  const draft = page.locator('.composer textarea');
  const original = await bounds();
  const originalValue = await draft.inputValue();
  const samples = [];
  const openTimes = new Map();
  const parentFrame = () => draft.evaluate(el => {
    const b = el.getBoundingClientRect();
    return {x:b.x, y:b.y, width:b.width, height:b.height, viewport:[innerWidth,innerHeight]};
  });
  const geometry = async child => {
    const childWindow = await app.browserWindow(child);
    const childId = await childWindow.evaluate(win => win.id);
    await childWindow.dispose();
    return app.evaluate(({BrowserWindow, screen}, {parentId, childId}) => {
      const parent = BrowserWindow.fromId(parentId);
      const popup = BrowserWindow.fromId(childId);
      const display = screen.getDisplayMatching(parent.getBounds());
      return {parent:parent.getBounds(), child:popup.getBounds(), childId, owner:popup.getParentWindow()?.id,
        count:parent.getChildWindows().length, hidden:!popup.isVisible(), workArea:display.workArea,
        scaleFactor:display.scaleFactor};
    }, {parentId, childId});
  };
  const open = async trigger => {
    await parentWindow.evaluate(win => {
      const moves = [];
      const record = () => moves.push(win.getBounds());
      win.on('move',record);
      win.on('resize',record);
      win.__finishMenuBounds = () => {
        win.removeListener('move',record);
        win.removeListener('resize',record);
        delete win.__finishMenuBounds;
        return moves;
      };
    });
    const started = performance.now();
    const [child] = await Promise.all([
      app.waitForEvent('window', {timeout:7000}),
      trigger.evaluate(el => el.click())
    ]);
    await expect(child.locator('.utility-popover-panel').first()).toBeVisible();
    openTimes.set(child,Math.round(performance.now()-started));
    assert.equal(await child.evaluate(() => typeof window.electron), 'undefined');
    assert.equal(await child.evaluate(() => window.opener), null);
    assert.equal(await child.evaluate(() => location.href), 'about:blank');
    await expect(page.locator('.composer :popover-open')).toHaveCount(0);
    return child;
  };
  const escape = child => child.evaluate(() => (document.activeElement ?? document.body)
    .dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true,cancelable:true})));
  const closed = async (child, base) => {
    await expect.poll(() => child.isClosed()).toBe(true);
    assert.equal(await parentWindow.evaluate(win => win.getChildWindows().length),0);
    for (const observed of await parentWindow.evaluate(win => win.__finishMenuBounds())) assert.deepEqual(observed,base);
    assert.deepEqual(await bounds(), base);
    await expect(draft).toHaveValue(originalValue);
  };
  assert.equal(await page.evaluate(() => window.electron.commandPopupProtocol),1);
  for (const edge of ['below','above']) {
    const zoom = edge === 'above' ? .9 : 1;
    await app.evaluate(({BrowserWindow,screen}, {parentId,edge,zoom}) => {
      const win = BrowserWindow.fromId(parentId), current = win.getBounds();
      const area = screen.getDisplayMatching(current).workArea;
      win.webContents.setZoomFactor(zoom);
      win.setPosition(current.x,edge === 'below' ? area.y : area.y+area.height-current.height);
    }, {parentId,edge,zoom});
    await expect.poll(() => page.evaluate(() => window.electron.getCommandZoomFactor())).toBeCloseTo(zoom,2);
    const base = await bounds(), frame = await parentFrame();
    const child = await open(picker), list = child.getByRole('listbox');
    const options = list.getByRole('option');
    await expect(options).toHaveCount(modelCount);
    await expect(child.getByRole('searchbox')).toBeInViewport();
    await expect(child.locator('.model-select-library')).toBeInViewport();
    await expect.poll(() => list.evaluate(el => el.scrollHeight > el.clientHeight + 1)).toBe(true);
    const snapshot = await geometry(child);
    assert.deepEqual(snapshot.parent, base);
    assert.deepEqual(await parentFrame(), frame);
    assert.equal(snapshot.owner,parentId);
    assert.equal(snapshot.count,1);
    assert.equal(snapshot.hidden,true);
    const b = snapshot.child, a = snapshot.workArea;
    assert.ok(b.width < base.width && b.width > 120 && b.height > 80, JSON.stringify(snapshot));
    assert.ok(b.x >= a.x-1 && b.y >= a.y-1 && b.x+b.width <= a.x+a.width+1 && b.y+b.height <= a.y+a.height+1, JSON.stringify(snapshot));
    assert.ok(edge === 'above' ? b.y < base.y && b.y+b.height <= base.y+base.height
      : b.y >= base.y && b.y+b.height > base.y+base.height, JSON.stringify(snapshot));
    if (edge === 'below' && output) {
      await mkdir(output,{recursive:true});
      await capture('compact-model-parent.png',parentId,output);
      await capture('compact-model-child.png',snapshot.childId,output);
      await writeFile(join(output,'compact-model-bounds.json'),JSON.stringify(snapshot,null,2)+'\n');
    }
    samples.push({edge, zoom, triggerToPanelObservedMs:openTimes.get(child), ...snapshot});
    if (edge === 'above') {
      await options.last().scrollIntoViewIfNeeded();
      await options.last().evaluate(el => el.click());
      await expect(picker.locator('[title="Gemma-3-4B"]')).toHaveCount(1);
    } else await escape(child);
    await closed(child, base);
  }
  await parentWindow.evaluate((win,b) => {win.webContents.setZoomFactor(1);win.setBounds(b);}, original);
  await expect.poll(() => page.evaluate(() => window.electron.getCommandZoomFactor())).toBe(1);
  for (const selector of ['.composer-attachments-menu > button','.composer-context-menu > button']) {
    const base = await bounds(), trigger = page.locator(selector), child = await open(trigger);
    const info = await geometry(child);
    assert.equal(info.owner,parentId);
    assert.equal(info.count,1);
    assert.deepEqual(info.parent,base);
    const controls = child.locator('.utility-popover-panel').first().getByRole('button');
    await expect(controls.first()).toBeVisible();
    if (selector.includes('context-menu')) {
      const agent = child.locator('.chat-agent-selector > button');
      await agent.evaluate(el => el.click());
      const radio = child.getByRole('radio', {name:/Workshop assistant/});
      await expect(radio).toBeVisible();
      assert.equal((await geometry(child)).count,1);
      await escape(child);
      await expect(radio).toBeHidden();
      await expect(agent).toBeVisible();
    }
    await escape(child);
    await closed(child,base);
  }
  // A native click back on the owner blurs the floating child before the
  // button receives its click. Simulate only that OS focus transition.
  const toggleBase = await bounds();
  const toggled = await open(picker);
  await parentWindow.evaluate(async win => {
    const realFocus = win.isFocused;
    win.isFocused = () => true;
    try {
      win.getChildWindows()[0].emit('blur');
      await new Promise(resolve => setImmediate(resolve));
    } finally {win.isFocused = realFocus;}
  });
  assert.equal(toggled.isClosed(),false);
  await picker.evaluate(el => el.click());
  await closed(toggled,toggleBase);
  // Intercept Chromium's chooser before a trusted click. No OS dialog or
  // personal file is opened. Stage one in-memory PNG in the real composer.
  const attachmentBase = await bounds();
  const attachments = await open(page.locator('.composer-attachments-menu > button'));
  const addImage = attachments.locator('.composer-image-add');
  const [chooser] = await Promise.all([
    attachments.waitForEvent('filechooser', {timeout:6000}),
    addImage.click({timeout:5000}),
  ]);
  assert.equal(chooser.page(),attachments);
  assert.deepEqual(await bounds(),attachmentBase);
  const png = await page.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 2;
    return canvas.toDataURL('image/png').split(',')[1];
  });
  const name = 'workshop-layout.png';
  await chooser.setFiles({name,mimeType:'image/png',buffer:Buffer.from(png,'base64')});
  const preview = page.locator('.composer .image-attachments img');
  await expect(preview).toHaveCount(1);
  await expect(preview).toHaveAttribute('alt',name);
  await expect.poll(() => attachments.isClosed()).toBe(true);
  // The newly staged preview may now legitimately grow the draft layout.
  await parentWindow.evaluate(win => win.__finishMenuBounds());
  assert.equal(await parentWindow.evaluate(win => win.getChildWindows().length),0);
  await page.locator('.composer .image-attachment-remove').evaluate(el => el.click());
  await expect(preview).toHaveCount(0);
  await expect(draft).toHaveValue(originalValue);
  await parentWindow.dispose();
  return samples;
}
