import { Fragment, memo, type ReactNode } from 'react';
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

export type ConversationMessage = ChatMessage & Pick<Partial<SessionMessage>, 'knowledge_sources' | 'images' | 'attachments'>;

type Props = {
  conversation: ConversationMessage[];
  activeName: string;
  busy: boolean;
  linkedAnswerIndex: number;
  linkedWork: ReactNode;
  linkedJob?: string;
  lastAssistant: number;
  metrics?: ChatMetrics;
  copiedMessage: string;
  copyMessage: (key: string, content: string) => Promise<void>;
  editMessage: (message: ConversationMessage) => void;
  editDisabled: boolean;
};

export const ConversationMessages = memo(function ConversationMessages({ conversation, activeName, busy, linkedAnswerIndex, linkedWork, linkedJob, lastAssistant, metrics, copiedMessage, copyMessage, editMessage, editDisabled }: Props) {
  const { messages: text, locale } = useI18n();
  return <>{conversation.map((message, index) => {
          const content = messageText(message.content);
          const messageKey = `${activeName}-${index}-${message.role}`;
          return <Fragment key={index + message.role}>
          {index === linkedAnswerIndex && linkedWork}
          <article className={`message ${message.role}`}>
            <div className={message.role === 'user' ? 'sr-only' : 'message-heading'}><div className="message-label">{message.role === 'user' ? text.chat.you : message.role === 'assistant' ? text.chat.assistant : message.role}</div></div>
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
          </article></Fragment>;
        })}</>;
});
