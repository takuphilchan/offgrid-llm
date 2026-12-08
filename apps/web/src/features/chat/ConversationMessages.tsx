import { memo, type ReactNode } from 'react';
import type { ChatMessage, SessionMessage } from '../../api/client';
import type { ChatMetrics } from '../../api/session-stream';
import { useI18n } from '../../i18n';
import { Icon } from '../../components/Icon';
import { MarkdownMessage } from '../../components/MarkdownMessage';
import { ReadAloudButton } from '../../components/VoiceInputButton';
import { documentExcerptCoverage } from '../../i18n/document-coverage';
import { AttachmentAnswer } from './AttachmentAnswer';
import { KnowledgePassages } from './KnowledgePassages';
import { ImageAttachments } from './ComposerImages';
import { FileAttachments } from './ComposerFiles';
import { ChatResponseDetails } from './ChatResponseDetails';
import { messageText } from './chat-presentation';
import {chatMessageActions} from '../../i18n/chat-message-actions';
import type { CanonicalInput } from './canonical-input';

export type ConversationMessage = ChatMessage & Pick<Partial<SessionMessage>, 'turn_id' | 'job_id' | 'agent_name' | 'knowledge_sources' | 'images' | 'attachments'>;

// Older services project foreground routing and application receipts as ordinary
// assistant rows. Only the matching inbox decision owns those rows. A worker's
// answer can share its turn ID and even its words, but has its own job ID.
export function visibleConversationMessages(messages: ConversationMessage[], inputs: CanonicalInput[]) {
  const routingRuns = new Map<string, string>();
  for (const input of inputs) {
    if (!input.run_id || input.context_unavailable || input.stopped_at || input.state === 'failed') continue;
    const routing = input.decision?.kind ?? input.incorporation;
    if (routing === 'new_work' || routing === 'correction') routingRuns.set(input.id, input.run_id);
  }
  if (!routingRuns.size) return messages;
  return messages.filter(message => message.role !== 'assistant' || !message.turn_id || !message.job_id ||
    routingRuns.get(message.turn_id) !== message.job_id);
}

type Props = {
  conversation: ConversationMessage[];
  activeName: string;
  busy: boolean;
  workRows: {before:number; node:ReactNode}[];
  linkedJob?: string;
  lastAssistant: number;
  metrics?: ChatMetrics;
  copiedMessage: string;
  copyMessage: (key: string, content: string) => Promise<void>;
  editMessage: (message: ConversationMessage) => void;
  editDisabled: boolean;
};

// A correction becomes the anchor only after the service associates it with
// this work. A later unrelated input must not inherit an older permission row.
export function workRowPosition(messages:ConversationMessage[],inputs:CanonicalInput[],jobID?:string,workID?:string,turnID?:string) {
  const answer=jobID?messages.findIndex(message=>message.role==='assistant'&&message.job_id===jobID):-1;
  if(answer>=0)return answer;
  const turns=new Set(turnID?[turnID]:[]);
  for(const input of inputs){
    if(workID&&(input.created_work_id===workID||input.work_id===workID&&
      (input.incorporation==='correction'||input.incorporation==='worker_answer')))turns.add(input.id);
  }
  for(let i=messages.length-1;i>=0;i--){
    const message=messages[i];
    if(message.role==='user'&&(message.turn_id&&turns.has(message.turn_id)||jobID&&message.job_id===jobID))return i+1;
  }
  return messages.length;
}

export const ConversationMessages = memo(function ConversationMessages({ conversation, activeName, busy, workRows, linkedJob, lastAssistant, metrics, copiedMessage, copyMessage, editMessage, editDisabled }: Props) {
  const { messages: text, locale } = useI18n();
  const rows:ReactNode[]=[];
  const prompts=new Map<string,string>();
  let lastUserTurn:string|undefined;
  conversation.forEach((message, index) => {
          const content = messageText(message.content);
          if(message.role==='user'){
            lastUserTurn=message.turn_id;
            if(lastUserTurn)prompts.set(lastUserTurn,content);
          }
          const earlierPrompt=message.role==='assistant'&&message.turn_id&&message.turn_id!==lastUserTurn?prompts.get(message.turn_id):undefined;
          const messageKey = `${activeName}-${index}-${message.role}`;
          rows.push(...workRows.filter(row=>row.before===index).map(row=>row.node));
          rows.push(<article key={messageKey} className={`message ${message.role}`}>
            <div className={message.role === 'user' ? 'sr-only' : 'message-heading'}><div className="message-label" dir="auto">{message.role === 'user' ? text.chat.you : message.role === 'assistant' ? message.agent_name || text.chat.assistant : message.role}</div></div>
            {earlierPrompt&&<blockquote className="message-reply-context" dir="auto">{earlierPrompt}</blockquote>}
            <div className="message-body" dir="auto">{message.role === 'assistant' ? 'attachment_selections' in message && Array.isArray(message.attachment_selections) && message.attachment_selections.length ? <AttachmentAnswer content={content} session={activeName} selections={message.attachment_selections} /> : <MarkdownMessage content={content} /> : content}</div>
            <ImageAttachments images={message.images}/>
            <FileAttachments name={activeName} references={message.attachments} active={busy && index === conversation.length-1}/>
            {message.role === 'user' && content && <footer className="message-actions user-message-actions">
              <button type="button" className="message-copy" title={copiedMessage===messageKey?text.chat.copied:text.chat.copy} aria-label={copiedMessage===messageKey?text.chat.copied:text.chat.copy} onClick={()=>void copyMessage(messageKey,content)}><Icon name={copiedMessage===messageKey?'check':'copy'} size={15}/></button>
              <button type="button" className="message-copy" title={chatMessageActions[locale].edit} aria-label={chatMessageActions[locale].edit} disabled={editDisabled} onClick={()=>editMessage(message)}><Icon name="edit" size={15}/></button>
            </footer>}
            {message.role === 'assistant' && <KnowledgePassages passages={message.knowledge_sources} />}
            {message.role === 'assistant' && 'attachment_selections' in message && Array.isArray(message.attachment_selections) && message.attachment_selections.some(source => source.mode === 'excerpts') && <p className="document-answer-coverage">{documentExcerptCoverage(locale)}</p>}
            {message.role === 'assistant' && <footer className="message-actions">
              <button type="button" className="message-copy" onClick={() => void copyMessage(messageKey, content)} title={copiedMessage === messageKey ? text.chat.copied : text.chat.copyResponse} aria-label={copiedMessage === messageKey ? text.chat.copied : text.chat.copyResponse}><Icon name={copiedMessage === messageKey ? 'check' : 'copy'} size={16} /></button>
              <ReadAloudButton text={content} />
              <ChatResponseDetails metrics={index === lastAssistant ? metrics : undefined} jobID={'job_id' in message && typeof message.job_id === 'string' && message.job_id !== linkedJob ? message.job_id : undefined}/>
            </footer>}
          </article>);
        });
  rows.push(...workRows.filter(row=>row.before===conversation.length).map(row=>row.node));
  return <>{rows}</>;
});
