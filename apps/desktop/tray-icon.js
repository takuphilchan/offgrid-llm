'use strict';
const path = require('node:path');
function trayIcon({nativeImage,nativeTheme,platform=process.platform,directory=__dirname}) {
  // Windows keeps the recognizable launcher badge in the notification area.
  // Other platforms retain OS-aware monochrome/template rendering.
  const dark=nativeTheme.shouldUseDarkColorsForSystemIntegratedUI ?? nativeTheme.shouldUseDarkColors;
  const theme=platform==='darwin'?'light':dark?'dark':'light';
  const icon=nativeImage.createFromPath(path.join(directory,'assets',platform==='win32'?'tray-badge.png':`tray-${theme}.png`));
  if(platform==='darwin')icon.setTemplateImage(true);
  return icon;
}
module.exports={trayIcon};
