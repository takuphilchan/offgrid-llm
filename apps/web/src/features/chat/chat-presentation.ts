import type { ChatMessage, ChatSession, Model } from '../../api/client';
import type { components } from '../../api/schema.generated';
import { readPreference } from '../../lib/preferences';
import { copyText } from '../../lib/clipboard';
import type { StartupPreparation } from '../../lib/workspace-startup';

export type ChatPageProps = {
  deviceActions?: (target: HTMLSpanElement|null) => void;
  onInitialReady?: (preparation:StartupPreparation) => void;
  scope: string;
  models: Model[];
  model: string;
  setModel: (model: string) => void;
  onboardingPending: boolean;
  onFirstResponse: () => void;
  onOpenModels: () => void;
};

export async function copyChatMessage(key:string,content:string,copied:(key:string)=>void,failed:(message:string)=>void,fallback:string){
  try { await copyText(content); copied(key); }
  catch(reason){ failed(reason instanceof Error?reason.message:fallback); }
}

// Both new and reattached streams can deliver dozens of deltas in one burst.
// Show the first text immediately, then update the transcript in batches.
export function streamDisplay(paint:(text:string)=>void) {
  let text = '', timer: ReturnType<typeof setTimeout> | undefined;
  return {
    get text() { return text; },
    append(delta:string) {
      if (!delta) return;
      const first = !text;
      text += delta;
      if (first) paint(text);
      else if (!timer) timer = setTimeout(() => {timer=undefined; paint(text);}, 40);
    },
    cancel() {clearTimeout(timer); timer=undefined;},
  };
}

export type ChatGenerationOptions = components['schemas']['ChatGenerationOptions'];

export function validGenerationOptions(value?: ChatGenerationOptions): ChatGenerationOptions | undefined {
  const result: ChatGenerationOptions = {};
  if (typeof value?.temperature === 'number' && value.temperature >= 0 && value.temperature <= 2) result.temperature = value.temperature;
  if (typeof value?.top_p === 'number' && value.top_p > 0 && value.top_p <= 1) result.top_p = value.top_p;
  if (typeof value?.instructions === 'string' && value.instructions.trim()) result.instructions = Array.from(value.instructions.replace(/\u0000/g, '')).slice(0,2000).join('');
  return Object.keys(result).length ? result : undefined;
}

export function readPreferences(key: string): { profile: string; maxTokens: number; streamResponses: boolean; generation?: ChatGenerationOptions } {
  try {
    const value = JSON.parse(readPreference(key) ?? '{}');
    return { generation:validGenerationOptions(value.generation), profile: value.profile === 'extended' ? 'extended' : 'interactive', maxTokens: [256, 1024, 4096].includes(value.maxTokens) ? value.maxTokens : 1024, streamResponses: value.streamResponses !== false };
  } catch { return { profile: 'interactive', maxTokens: 1024, streamResponses: true }; }
}

export function messageText(content: ChatMessage['content']): string {
  if (typeof content === 'string') return content;
  return content.filter(part => part.type === 'text').map(part => part.text).join('');
}

export function newSessionName(prompt: string): string {
  const stamp = new Date().toISOString().replace(/\D/g, '').slice(0, 14);
  // Session names are also file names on native hosts. Keep the original
  // prompt in the message; only the generated storage title is normalized.
  const cleaned = prompt.replace(/[<>:"/\\|?*\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  let title = '';
  for (const character of Array.from(cleaned).slice(0, 42)) {
    if (new TextEncoder().encode(title + character).length > 96) break;
    title += character;
  }
  title = title.trim();
  return `${title || 'Chat'} · ${stamp}`;
}

export function visibleSessionName(name: string): string {
  return name.replace(/ · \d{14}$/, '');
}

export function visibleSessionTitle(session: ChatSession): string {
  if (/^agent-[a-f0-9-]{32,36}$/i.test(session.name)) {
    const first = session.messages?.find(message => message.role === 'user');
    if (first) {
      const title = messageText(first.content).replace(/\s+/g, ' ').trim().slice(0, 80);
      if (title) return title;
    }
  }
  return visibleSessionName(session.name);
}
// Metrics describe committed output, never an older answer or an in-flight
// preview. Chat clears the associated metrics when changing conversations.
export function conversationOutputState(messages: readonly { role: string; turn_id?: string }[], turnId?: string) {
  return {
    lastAssistant: messages.reduce((last, message, index) => message.role === 'assistant' ? index : last, -1),
    linkedOutputSaved: !!turnId && messages.some(message => message.turn_id === turnId && message.role === 'assistant'),
  };
}
