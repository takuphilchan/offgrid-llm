import type {AgentRun, AgentStep} from '../../api/client';
import type {LocaleCode} from '../../i18n';
import {conversationWorkText} from '../../i18n/conversation-work';

function recordedData(value?:string) {
  try { return JSON.parse(value ?? 'null'); } catch { return null; }
}

// A launch receipt alone cannot establish that a usable window was observed.
export function verifiedApplication(step: AgentStep) {
  if (step.tool_name !== 'computer_verify_application' || step.type !== 'action' || !step.call_id || step.provenance === 'human_reported') return;
  const result = recordedData(step.tool_result), args = recordedData(step.tool_args);
  const target = result?.target, observed = result?.view?.observation?.target;
  if (result?.verified !== true || result.check !== 'application_open' || result.readiness !== 'ready' ||
      typeof result.application_id !== 'string' || !result.application_id.trim() || result.application_id.length > 256 ||
      args?.application_id !== result.application_id || !target || !observed) return;
  if (!['id','driver','os_session','process_generation','surface'].every(key =>
    typeof target[key] === 'string' && target[key].trim() && target[key].length <= 256 && target[key] === observed[key])) return;
  return {application: result.application_id as string, target: target.id as string, session: target.os_session as string, driver: target.driver as string};
}

export function uncertainActionMessage(run: AgentRun, locale: LocaleCode) {
  const copy = conversationWorkText[locale], call = run.uncertain_call;
  if (!run.uncertain_call_id || !call || !['computer_open_application','computer_focus_window'].includes(call.tool)) return copy.uncertain;
  const focus = call.tool === 'computer_focus_window';
  let application = focus ? undefined : call.arguments?.application_id;
  let focusWindow: {application_id?:string; identity?:{id?:string;os_session?:string;driver?:string}} | undefined;
  // Use the saved lookup that preceded this action. A newer catalog or lookup
  // supersedes earlier names. Never derive an app name from a prompt or opaque ID.
  for (let index = run.steps.length - 1; index >= 0; index--) {
    const step = run.steps[index];
    if (focus && step.tool_name === 'computer_windows' && !application && !focusWindow) {
      const inventory = recordedData(step.tool_result);
      const windows = inventory?.surfaces ?? inventory?.windows;
      if (step.type !== 'action' || !step.call_id || step.provenance === 'human_reported' || !Array.isArray(windows)) break;
      const matches = windows.filter(window => window?.identity?.id === call.arguments?.target_id);
      if (matches.length !== 1 || !matches[0].application_id) break;
      focusWindow = matches[0];
    }
    if (focus && step.tool_name === 'computer_verify_application' && !application) {
      const verified = verifiedApplication(step);
      if (!verified || (focusWindow ? verified.application !== focusWindow.application_id || verified.session !== focusWindow.identity?.os_session || verified.driver !== focusWindow.identity?.driver : verified.target !== call.arguments?.target_id)) break;
      application = verified.application;
    }
    if (step.tool_name === 'computer_applications') break;
    if (step.tool_name !== 'computer_find_applications') continue;
    const lookup = recordedData(step.tool_result);
    if (!application || step.type !== 'action' || !step.call_id || step.provenance === 'human_reported' ||
        lookup?.resolution !== 'unique' || lookup.total_matches !== 1 || lookup.applications?.length !== 1) break;
    const app = lookup.applications[0];
    if (app?.id !== application || typeof app.name !== 'string' || !app.name.trim() || app.name.length > 256) break;
    return (focus ? copy.focusUnconfirmed : copy.openUnconfirmed).replace('{app}', () => app.name);
  }
  return copy.uncertain;
}
