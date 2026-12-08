import { api, APIError } from '../../api/client';
import type { components } from '../../api/schema.generated';
import { clearSubmittedDraft, readDraft, writeDraft } from '../../lib/drafts';
import {sameSnapshot} from './snapshot-equal';

type Schema = components['schemas'];
export type CanonicalInput = Schema['ConversationInboxEntry'];
export type CanonicalQuestion = Schema['ConversationQuestion'];
export type CanonicalInputMode = 'auto' | 'message' | 'new_work';

export function inputRoutesToWork(input: CanonicalInput) {
  return !!input.created_work_id || input.decision?.kind === 'new_work' || input.decision?.kind === 'correction' ||
    input.incorporation === 'new_work' || input.incorporation === 'correction' || input.incorporation === 'worker_answer';
}

export function retainedCanonicalAnswer(key: string, id: string) {
  try {
    const command = JSON.parse(readDraft(`${key}:input`)) as Schema['ConversationInputCommand'];
    if (command.target_id === id && command.kind === 'submit_input' && command.payload?.intent === 'answer' && command.payload.question_id) return command;
  } catch { /* No unresolved answer. */ }
  return undefined;
}

export function intersectConversationRestrictions(current: Schema['AgentResourceRestrictions'], requested: Schema['AgentResourceRestrictions']): Schema['AgentResourceRestrictions'] {
  const result = {...requested};
  if (current.knowledge) result.knowledge = requested.knowledge ? requested.knowledge.filter(id => current.knowledge!.includes(id)) : current.knowledge;
  if (current.tools) result.tools = requested.tools ? requested.tools.filter(tool => current.tools!.some(other => other.provider === tool.provider && other.tool === tool.tool && other.schema_revision === tool.schema_revision && other.location === tool.location)) : current.tools;
  if (current.computer !== undefined) result.computer = current.computer && requested.computer !== false;
  if (current.computer_scope && current.computer_approval_mode) {
    result.computer_scope = current.computer_scope === 'selected_window' ? 'selected_window' : requested.computer_scope ?? current.computer_scope;
    const order = ['ask_every_time','scoped_changes','full_task'];
    result.computer_approval_mode = requested.computer_approval_mode && order.indexOf(requested.computer_approval_mode) < order.indexOf(current.computer_approval_mode)
      ? requested.computer_approval_mode : current.computer_approval_mode;
  }
  if (current.execution) result.execution = {read: current.execution.read && requested.execution?.read !== false, write: current.execution.write && requested.execution?.write !== false, processes: current.execution.processes && requested.execution?.processes !== false};
  return result;
}

type Conversation = Schema['CanonicalConversation'];
type CommandAtRevision = {expected_revision:number; target_id:string};

// Worker progress advances the revision while a person types. Replay the same
// request ID only when the routing context and the owner's choices still match.
// A pre-existing receipt with another digest is rejected by the service even
// if another client wins a race after our read.
export async function atConversationRevision<C extends CommandAtRevision,T>(command:C,basis:Conversation|undefined,send:(value:C)=>Promise<T>):Promise<T> {
  for(let attempt=0;;attempt++){
    try{return await send(command);}
    catch(error){
      if(!basis||attempt>=2||!(error instanceof APIError)||error.status!==409||
          (error.data?.error_code??error.data?.error?.code)!=='conversation_conflict')throw error;
      const current=await api.conversations.get(command.target_id);
      if(current.id!==basis.id||current.revision<=command.expected_revision||
          current.project_id!==basis.project_id||current.context_revision!==basis.context_revision||
          current.focused_work_id!==basis.focused_work_id||!sameSnapshot(current.pending_question,basis.pending_question)||
          !sameSnapshot(current.preferences,basis.preferences))throw error;
      command={...command,expected_revision:current.revision};
    }
  }
}

async function savedCommand(key: string, command: Schema['ConversationCommand'], basis?:Conversation) {
  let stored: Schema['ConversationCommand'] | undefined;
  try { stored = JSON.parse(readDraft(key)); } catch { /* No pending command. */ }
  if (stored?.target_id === command.target_id && stored.kind === command.kind && JSON.stringify(stored.payload) === JSON.stringify(command.payload)) command = stored;
  if(command.expected_revision!==basis?.revision)basis=undefined;
  let encoded = JSON.stringify(command);
  try {
    const result = await atConversationRevision(command,basis,value=>{
      encoded=JSON.stringify(value);writeDraft(key,encoded);return api.conversations.command(value);
    });
    clearSubmittedDraft(key, encoded); return result;
  } catch (error) {
    // A definite conflict did not accept this exact command. Unknown transport
    // outcomes retain the complete envelope for the next explicit retry.
    if (error instanceof APIError && error.status === 409) clearSubmittedDraft(key, encoded);
    throw error;
  }
}

function preferenceIdentity(value: Schema['ConversationPreferences']) {
  // Go omits empty profile fields. Treat those defaults as equivalent, so
  // ordinary follow-ups do not rewrite configuration before every message.
  return JSON.stringify({model:value.model??'',profile_id:value.profile_id??'',profile_revision:value.profile_revision??0,restrictions:value.restrictions??{},delegation:value.delegation??false});
}

export async function submitCanonicalSession(options: {
  name: string; id: string; key: string; content: string; model: string;
  responseProfile?: 'interactive' | 'extended'; maxTokens?: number;
  generation?: Schema['ChatGenerationOptions'];
  profile?: {id: string; revision: number}; restrictions: Schema['AgentResourceRestrictions'];
  folder?: Schema['ExecutionWorkspace'] | null;
  folderApplied?: () => void;
  origin: 'typed' | 'dictation'; error: string; imported: (id: string) => void;
  question?: CanonicalQuestion | null;
  intent?: 'message' | 'new_work';
  attachments?: Schema['ConversationAttachment'][];
  images?: Schema['SessionImage'][];
  knowledgeDocuments?: string[];
  knowledgeSelections?: Schema['ConversationKnowledgeSelection'][];
  useKnowledge?: boolean;
}) {
  let id = options.id;
  if (!id) {
    const receipt = await savedCommand(`${options.key}:import`, {request_id: crypto.randomUUID(), target_id: '', expected_revision: 0, kind: 'import_conversation', payload: {legacy_name: options.name}});
    id = receipt.conversation?.id ?? '';
    if (!id) throw new Error(options.error);
    options.imported(id);
  }
  const key = `${options.key}:input`;
  const payload: Schema['ConversationInboxInput'] = {content: options.content, model: options.model, origin: options.origin};
  if(options.responseProfile)payload.response_profile=options.responseProfile;
  if (options.generation && !options.profile && !options.question && options.intent !== 'new_work') {
    payload.generation = options.generation;
  }
  if(options.maxTokens!==undefined)payload.max_tokens=options.maxTokens;
  if (options.attachments?.length) Object.assign(payload, {source_session: options.name, attachments: options.attachments});
  if (options.images?.length) payload.images = options.images;
  if(options.knowledgeSelections?.length) payload.knowledge_selections=options.knowledgeSelections;
  if (options.knowledgeDocuments?.length) payload.knowledge_documents = options.knowledgeDocuments;
  if (options.useKnowledge) payload.use_knowledge = true;
  if (options.intent) payload.intent = options.intent;
  if (options.question) Object.assign(payload, {intent: 'answer', question_id: options.question.id, focused_work_id: options.question.work_id});
  // Recover the original dispatch before preparing any new configuration. A
  // lost acknowledgment must not turn retry into a second settings mutation.
  let pending: Schema['ConversationInputCommand'] | undefined;
  let unresolved: Schema['ConversationInputCommand'] | undefined;
  try {
    const stored = JSON.parse(readDraft(key)) as Schema['ConversationInputCommand'];
    const sameText = stored.payload?.content === options.content && stored.payload?.model === options.model && stored.payload?.origin === options.origin
      && JSON.stringify(stored.payload?.generation) === JSON.stringify(payload.generation)
      && stored.payload?.response_profile === payload.response_profile && stored.payload?.max_tokens === payload.max_tokens
      && JSON.stringify(stored.payload?.attachments ?? []) === JSON.stringify(payload.attachments ?? [])
      && JSON.stringify(stored.payload?.images ?? []) === JSON.stringify(payload.images ?? [])
      && JSON.stringify(stored.payload?.knowledge_selections ?? []) === JSON.stringify(payload.knowledge_selections ?? [])
      && JSON.stringify(stored.payload?.knowledge_documents ?? []) === JSON.stringify(payload.knowledge_documents ?? [])
      && !!stored.payload?.use_knowledge === !!payload.use_knowledge;
    if (stored.target_id === id && stored.kind === 'submit_input' && !sameText) unresolved = stored;
    if (stored.target_id === id && stored.kind === 'submit_input' && sameText) pending = stored;
  } catch { /* No unacknowledged input. */ }
  if (unresolved) {
    // Editing the draft or changing its source is not confirmation that the
    // preceding request failed. Observe its receipt before admitting new input.
    const observed=(await canonicalInputs(id)).find(input=>input.request_id===unresolved.request_id);
    if (!observed || !sameSnapshot(observed.input,unresolved.payload)) throw new Error(options.error);
    clearSubmittedDraft(key,JSON.stringify(unresolved));
  }
  if (pending) return dispatchInput(key, pending, options.error);
  let conversation = await api.conversations.get(id);
  if (options.question) return dispatchInput(key, {request_id: crypto.randomUUID(), target_id: id, expected_revision: conversation.revision, kind: 'submit_input', payload}, options.error,conversation);
  const preferences: Schema['ConversationPreferences'] = {...conversation.preferences, model: options.model, profile_id: options.profile?.id ?? '', profile_revision: options.profile?.revision ?? 0, restrictions: intersectConversationRestrictions(conversation.preferences.restrictions ?? {}, options.restrictions)};
  if (readDraft(`${options.key}:configuration`) || preferenceIdentity(conversation.preferences) !== preferenceIdentity(preferences)) {
    const receipt=await savedCommand(`${options.key}:configuration`, {request_id: crypto.randomUUID(), target_id: id, expected_revision: conversation.revision, kind: 'configure_conversation', payload: {preferences}},conversation);
    if(!receipt.conversation)throw new Error(options.error);
    conversation=receipt.conversation;
  }
  if (options.folder === null || options.folder?.project_context) {
    const receipt = await savedCommand(`${options.key}:folder`, {request_id: crypto.randomUUID(), target_id: id, expected_revision: conversation.revision, kind: options.folder ? 'use_project_folder' : 'clear_project_folder', payload: options.folder ? {folder: options.folder.reference} : {}},conversation);
    if (!receipt.conversation) throw new Error(options.error);
    conversation = receipt.conversation;
    options.folderApplied?.();
  }
  return dispatchInput(key, {request_id: crypto.randomUUID(), target_id: id, expected_revision: conversation.revision, kind: 'submit_input', payload}, options.error,conversation);
}

async function dispatchInput(key: string, command: Schema['ConversationInputCommand'], invalidResponse: string,basis?:Conversation) {
  let encoded=JSON.stringify(command);
  try {
    const receipt = await atConversationRevision(command,basis,value=>{
      encoded=JSON.stringify(value);writeDraft(key,encoded);return api.conversations.submitInput(value);
    });
    if (!receipt.input) throw new Error(invalidResponse);
    clearSubmittedDraft(key, encoded); return receipt.input;
  } catch (error) {
    if (error instanceof APIError && error.status === 409) clearSubmittedDraft(key, encoded);
    throw error;
  }
}

export async function canonicalInputs(id: string, signal?: AbortSignal) {
  const inputs: CanonicalInput[] = [];
  for (let after = 0; ;) {
    const page = await api.conversations.inputs(id, after, 100, signal);
    inputs.push(...page.items);
    if (!page.has_more) return inputs;
    after = page.next_cursor;
  }
}
