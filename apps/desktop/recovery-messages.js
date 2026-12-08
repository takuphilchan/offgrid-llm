'use strict';
const {localizedCopy}=require('./locale-messages');
const {formatNative}=require('./native-workflows');
const catalogs=require('./recovery-messages.json');
const reasons={
  'The external workspace connection could not be remembered. Check desktop settings storage and retry; no replacement workspace was started.':'saveConnection',
  'The saved workspace connection could not be read. Check desktop settings storage and retry; no replacement workspace was started.':'readConnection',
  'The desktop service could not start. Check that its files and workspace are accessible, then retry.':'startService',
  'The USB workspace address became occupied. Retry to choose another address; no existing service was attached.':'portBusy',
  'The selected local port is already occupied. Choose Start desktop workspace again to try another port; no existing service was changed.':'portBusy',
  'The original workspace cannot resume because its address is occupied or unavailable. No external service was attached.':'resumeBlocked',
  'Startup is taking longer than expected. You can retry the connection; the existing startup process will not be duplicated.':'slowStartup',
  'The workspace page could not load. Retry to check the service and reopen it.':'loadPage',
  'The workspace window stopped responding. Retry to reopen it; the service and saved work have not been stopped.':'unresponsive',
  'The desktop bridge is unavailable. Close and reopen OffGrid.':'bridge',
  'OffGrid could not confirm that all local work stopped. Quit again to retry.':'quitWork',
  'USB settings could not be saved. Keep the drive connected and quit again to retry.':'quitUsb'
};
function recoveryCopy(locale){return localizedCopy(catalogs,locale,'desktop/recovery-messages');}
function localizeRecovery(state,locale,presentation={}){
  if(!state?.reason)return state;
  const copy=recoveryCopy(locale),key=reasons[state.reason];
  if(key)return {...state,reason:copy[key]};
  const stopped=state.reason.match(/^The desktop service stopped(.*)\. Another process may own this workspace, or startup failed\. Retry after checking the workspace\.$/);
  if(stopped)return {...state,reason:formatNative(copy.stoppedService,{detail:stopped[1]})};
  const shared={
    'Waiting for the previously connected external service. Connection checks continue automatically; no replacement workspace was started.':'reconnectingBody',
    'The bundled OffGrid service is missing or inaccessible. Repair or reinstall the desktop application, then retry.':'bundleRepairBody',
    'A desktop operation failed. Retry the connection or close and reopen OffGrid.':'actionError'
  };
  if(shared[state.reason]&&presentation[shared[state.reason]])return {...state,reason:presentation[shared[state.reason]]};
  // Unrecognized process/protocol diagnostics remain verbatim technical detail.
  return state;
}
module.exports={recoveryCopy,localizeRecovery,reasons};
