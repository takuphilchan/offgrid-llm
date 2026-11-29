// Use the same navigation and focus destination as a keyboard or pointer user.
export async function openWorkspaceHelp(page) {
  await page.locator('.topbar').waitFor({state:'visible'});
  const navigation = page.locator('.navigation-trigger');
  const help = page.locator('.sidebar-foot .help-trigger');
  const drawer = await navigation.isVisible();
  if (drawer && await navigation.getAttribute('aria-expanded') !== 'true') await navigation.click();
  await help.click();
  return drawer ? navigation : help;
}
