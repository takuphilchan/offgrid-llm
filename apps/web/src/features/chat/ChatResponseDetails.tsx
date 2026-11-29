import type {ChatMetrics} from '../../api/session-stream';
import {UtilityPopover} from '../../components/UtilityPopover';
import {useI18n} from '../../i18n';
import {workspaceExperience} from '../../i18n/workspace-experience';
import {conversationWorkText} from '../../i18n/conversation-work';
import {Icon} from '../../components/Icon';

export function ChatResponseDetails({metrics,jobID}:{metrics?:ChatMetrics;jobID?:string}){
 const {messages:text,locale, language}=useI18n();
 if(!metrics&&!jobID)return null;
 return <UtilityPopover label={workspaceExperience[locale].responseDetails} trigger={<Icon name="more" size={16}/>} className="response-details" compact panelClassName="response-details-panel">
  {metrics&&<dl className="response-metrics">
   <div><dt>{text.chatStreaming.firstText}</dt><dd>{(metrics.first_text_ms/1000).toLocaleString(language,{maximumFractionDigits:2})} s</dd></div>
   {!!metrics.tokens_per_second&&<div><dt>{text.chatStreaming.tokensPerSecond}</dt><dd>{metrics.tokens_per_second.toLocaleString(language,{maximumFractionDigits:1})}</dd></div>}
   <div><dt>{text.chatStreaming.contextTokens}</dt><dd>{metrics.context_window.toLocaleString(language)}</dd></div>
  </dl>}
  {jobID&&<a className="text-button message-job-link" href={`#/agents/task/${encodeURIComponent(jobID)}`}>{conversationWorkText[locale].inspect}<Icon name="chevron-right" size={14}/></a>}
 </UtilityPopover>;
}
