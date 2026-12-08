import {clientMessage} from '../i18n/client-errors';
import { validateRetention } from './retention';
import { notifyWorkChanged } from '../lib/work-changes';
import type { components, operations } from './schema.generated';
import { readSessionStream, type SessionEvent } from './session-stream';
import { readAgentStream } from './agent-stream';
import { workflowText } from '../i18n/workflow';
import { validateStructure, validateCorrection, validatePreview } from './document-structure';
import { conversationAPI } from './conversations';
import { collectionAPI } from './collections';
import { analysisAPI } from './document-analyses';
import { synthesisAPI } from './document-synthesis';
import { compositionAPI } from './document-composition';
import {readDocumentThumbnail} from './document-thumbnail';
import {attachmentCorrectionAPI} from './attachment-corrections';
import { validateInferenceEndpoints } from './inference-endpoints';
import { endpointOwnerAPI } from './endpoint-owner';

export type Model = components['schemas']['Model'];
export type DocumentImport = components['schemas']['DocumentImport'];
export type WorkSearchResponse = components['schemas']['WorkSearchResponse'];
export type ModelPackageManifest = components['schemas']['ModelPackageManifest'];
export type ModelPackageState = components['schemas']['ModelPackageState'];
export type ModelCategory = components['schemas']['ModelCategory'];
export type TypedCatalogModel = components['schemas']['TypedCatalogModel'];
export type InstalledTypedModel = components['schemas']['InstalledTypedModel'];
export type InferenceEndpointStatus = components['schemas']['InferenceEndpointStatus'];
export type InferenceEndpointManagement = components['schemas']['InferenceEndpointManagement'];
export type ModelResolution = components['schemas']['ModelResolution'];
export type PackageDiscovery = components['schemas']['PackageDiscovery'];
export type ModelOperation = components['schemas']['ModelOperation'];
export type Document = components['schemas']['Document'];
export type DocumentStructurePage = components['schemas']['DocumentStructurePage'];
export type DocumentBlock = components['schemas']['DocumentBlock'];
export type ChatMessage = components['schemas']['ChatMessage'];
export type SessionMessage = components['schemas']['SessionMessage'];
export type DocumentCitation = components['schemas']['KnowledgeSourceLocator'] & { content_hash: string };
export type SessionImage = components['schemas']['SessionImage'];
export type SessionAttachment = components['schemas']['SessionAttachment'];
export type SessionAttachmentReference = components['schemas']['SessionAttachmentReference'];
export type DocumentPreview = components['schemas']['DocumentPreview'];
export type SessionTurn = components['schemas']['SessionTurn'];
export type ChatSession = components['schemas']['ChatSession'];
export type CatalogModel = components['schemas']['CatalogModel'];
export type DiscoveredModel = components['schemas']['DiscoveredModel'];
export type DiscoveredFile = components['schemas']['DiscoveredFile'];
export type DownloadProgress = components['schemas']['DownloadProgress'];
export type Verification = components['schemas']['Verification'];
export type PublicUser = components['schemas']['PublicUser'];
export type ToolApproval = components['schemas']['ToolApproval'];
export type AgentStep = components['schemas']['AgentStep'];
export type AgentTask = components['schemas']['AgentTask'];
export type WorkItem = components['schemas']['WorkItem'];
export type WorkPage = components['schemas']['WorkPage'];
export type AgentRun = components['schemas']['AgentRunResponse'];
export type AgentProfile = components['schemas']['AgentProfile'];
export type AgentProfileSettings = components['schemas']['AgentProfileSettings'];
export type AgentSkill = components['schemas']['AgentSkill'];
export type AgentSkillReference = components['schemas']['AgentSkillReference'];
export type AgentMemoryEntry = components['schemas']['AgentMemoryEntry'];
export type AgentMemoryConsent = components['schemas']['AgentMemoryConsent'];
export type AgentSchedule = components['schemas']['AgentSchedule'];
export type AgentScheduleWrite = components['schemas']['AgentScheduleWrite'];
export type AgentScheduleOccurrence = components['schemas']['AgentScheduleOccurrence'];
export type AgentSkillInspection = {skill:AgentSkill;bundle:components['schemas']['AgentSkillBundle'];executable:false};
export type EffectiveAgentProfile = components['schemas']['EffectiveAgentProfile'];
export type AgentCapabilityIdentity = components['schemas']['AgentCapabilityIdentity'];
export type AgentSelection = components['schemas']['AgentSelection'];
export type ExecutionReference = components['schemas']['ExecutionReference'];
export type ExecutionWorkspace = components['schemas']['ExecutionWorkspace'];
export type AgentResourceRestrictions = components['schemas']['AgentResourceRestrictions'];
export type LinkedAgentTurn = components['schemas']['LinkedAgentTurn'];
export type AgentTurnRequest = NonNullable<operations['generateSessionTurn']['requestBody']>['content']['application/json'] & { agent: AgentSelection; request_id: string };
export type AgentTool = { name: string; description: string; enabled: boolean; source: string; capability?: { name: string; namespace: string; source: string; kind: string; risk: string; description?: string } };
export type MCPServer = { name: string; url?: string; transport: string; tools: number; status: string };
export type RunSummary = { id: string; status: string; started_at: string; updated_at: string; event_count: number; deletable?: boolean; data?: Record<string, unknown> };
export type RunEvent = { id: string; run_id: string; sequence: number; type: string; time: string; data?: Record<string, any> };
export type RAGStatus = components['schemas']['RAGStatus'];
export type ComputerStatus = { available: boolean; emergency_stop: boolean; active_sessions: number };
export type ComputerModelCheck = components['schemas']['ComputerModelCheck'];
export type ComputerSession = { id: string; origin: string; driver?: 'browser' | 'windows-uia' | 'macos-accessibility' | 'linux-atspi'; approval_mode: 'ask_every_time' | 'scoped_changes' | 'full_task'; remaining_actions: number; expires_at?: string; state?: 'ready' | 'in_use' | 'finished' | 'exhausted' | 'awaiting_consent'; run_id?: string; input_id?:string; desktop?:{workspace:string;binding:Record<string,unknown>} };
export type ExternalIntegration = components['schemas']['IntegrationStatus'];
export type IntegrationSetup = components['schemas']['IntegrationSetup'];
export type SystemConfig = { version: string; inference_slots: number; multi_user_mode: boolean; require_auth: boolean; guest_access: boolean; features: Record<string, boolean> };
export type SpeechProfile = { id: string; revision: string; name: string; architecture: string; adapter: string; capabilities: string[]; languages?: string[]; voices?: { id: string; language: string }[]; available: boolean; smoke_tested: boolean; issue?: string };
export type AudioStatus = { transcription_preparation?: boolean; profiles?: SpeechProfile[]; asr?: { available: boolean; whisper_path?: string; issue?: string }; tts?: { available: boolean; piper_path?: string; voices?: number; issue?: string } };

export class APIError extends Error {
  constructor(message: string, readonly status: number, readonly data?: Record<string, any>) { super(message); }
}

let durableAgentEvents = false;
let agentWorkspace = '';
const agentCursors = new Map<string, string>();
let agentReplayScope = '', agentReplayGeneration = 0;
export function setAgentReplayScope(scope: string) {
  if (scope === agentReplayScope) return;
  agentReplayScope = scope; agentReplayGeneration++; agentCursors.clear();
}

async function request<T>(path: string, init?: RequestInit, timeout = 30_000, decode?: (response: Response) => Promise<T>): Promise<T> {
  const deadline = new AbortController();
  const timer = setTimeout(() => deadline.abort(), timeout);
  try {
  const response = await fetch(path, {
    ...init,
    credentials: 'same-origin',
    signal: init?.signal ? AbortSignal.any([init.signal, deadline.signal]) : deadline.signal,
    headers: { ...(init?.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }), ...init?.headers }
  });
  return await decodeResponse(path,response,decode);
  } catch (reason) {
    if (deadline.signal.aborted) throw new APIError(workflowText().timeout, 408);
    throw reason;
  } finally { clearTimeout(timer); }
}

async function decodeResponse<T>(path:string,response:Response,decode?: (response:Response)=>Promise<T>):Promise<T> {
  if (!response.ok) {
    const body = await response.text();
    let message = clientMessage('http',{status:response.status});
    let data: Record<string, any> | undefined;
    try {
      const parsed = JSON.parse(body);
      data = parsed;
      const issues = Array.isArray(parsed.issues) ? parsed.issues.map((issue: unknown) => {
        if (!issue || typeof issue !== 'object' || !('message' in issue) || typeof issue.message !== 'string') return '';
        return issue.message;
      }).filter(Boolean).slice(0, 4).join(' ') : '';
      const candidate = parsed.error?.message ?? parsed.error ?? parsed.message ?? (issues || undefined);
      if (typeof candidate === 'string') message = candidate;
    } catch { /* text response */ }
    if (response.status === 401 && !path.startsWith('/v1/auth/') && path !== '/v1/users/me') window.dispatchEvent(new Event('offgrid:unauthenticated'));
    throw new APIError(message, response.status, data);
  }
  if (decode) return await decode(response);
  if (!response.headers.get('content-type')?.includes('application/json')) throw new APIError(clientMessage('response'), 502);
  return await response.json() as T;
}

type GGUFReceipt = operations['importOfflineGGUF']['responses'][201]['content']['application/json'];

function importGGUF(file:File, signal:AbortSignal, progress:(bytes:number)=>void):Promise<GGUFReceipt> {
  const path = '/api/v2/models/import/gguf?' + new URLSearchParams({filename:file.name,size:String(file.size)});
  return new Promise((resolve,reject) => {
    if (signal.aborted) { reject(signal.reason); return; }
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    xhr.open('POST',path);
    xhr.timeout = 30*60_000;
    xhr.setRequestHeader('Content-Type','application/octet-stream');
    xhr.upload.onprogress = event => progress(Math.min(file.size,event.loaded));
    xhr.onload = () => {
      const response = new Response(xhr.responseText,{status:xhr.status,headers:{'Content-Type':xhr.getResponseHeader('Content-Type') ?? ''}});
      void decodeResponse<GGUFReceipt>(path,response).then(resolve,reject);
    };
    xhr.onerror = () => reject(new Error(clientMessage('response')));
    xhr.ontimeout = () => reject(new APIError(workflowText().timeout,408));
    xhr.onabort = () => reject(signal.reason ?? new DOMException('Aborted','AbortError'));
    xhr.onloadend = () => signal.removeEventListener('abort',abort);
    signal.addEventListener('abort',abort,{once:true});
    xhr.send(file);
  });
}

export const api = {
  endpointOwner: endpointOwnerAPI(request),
  inferenceEndpoints: async (signal?: AbortSignal) => validateInferenceEndpoints(await request<InferenceEndpointManagement>('/api/v2/inference-endpoints', { signal })),
  reviewInferenceEndpoint: async (input: components['schemas']['InferenceEndpointReview'] & { enabled: boolean }) => validateInferenceEndpoints(await request<InferenceEndpointManagement>('/api/v2/inference-endpoints/review', { method: 'POST', body: JSON.stringify(input) })),
  probeInferenceEndpoint: async (input: Omit<components['schemas']['InferenceEndpointReview'], 'enabled'>) => {
    const response = await request<{ model_id: string; connection_verified: true; qualified: false }>('/api/v2/inference-endpoints/probe', { method: 'POST', body: JSON.stringify(input) }, 25_000);
    if (response?.model_id !== `endpoint:${input.id}@${input.revision}` || response.connection_verified !== true || response.qualified !== false) throw new APIError(clientMessage('response'), 502);
    return response;
  },
  collections: collectionAPI(request),
  analyses: analysisAPI(request),
  synthesis: synthesisAPI(request),
  composition: compositionAPI(request),
  conversations: conversationAPI(request),
  runtimeReadiness: (signal?: AbortSignal) => request<components['schemas']['InferenceRuntimeReadiness']>('/api/v2/runtime', { signal }),
  prepareRuntime: (signal: AbortSignal) => request<components['schemas']['InferenceRuntimeReadiness']>('/api/v2/runtime', { method: 'POST', body: '{}', signal }, 310_000),
  prepareSelectedModel: (model: string, signal: AbortSignal, profile?:string) => request<operations['prepareInferenceModel']['responses'][200]['content']['application/json']>('/v1/inference/prepare', { method: 'POST', body: JSON.stringify({model,response_profile:profile}), signal }, 310_000),
  searchWork: (query: string, signal?: AbortSignal) => request<WorkSearchResponse>(`/api/v2/work/search?query=${encodeURIComponent(query)}`, { signal }),
  typedModels: async (category?: ModelCategory, signal?: AbortSignal) => (await request<{ models: InstalledTypedModel[] }>(`/api/v2/models?${new URLSearchParams(category ? { category } : {})}`, { signal })).models,
  typedCatalog: (category: ModelCategory, query?: string, signal?: AbortSignal) => request<{ models: TypedCatalogModel[]; repositories: { id: string; downloads: number; likes: number; size_bytes?: number }[] }>(`/api/v2/models/catalog?${new URLSearchParams(query === undefined ? { category } : { category, source: 'huggingface', q: query })}`, { signal }),
  discoverPackage: (repository: string, signal?: AbortSignal) => request<PackageDiscovery>(`/api/v2/models/discover?${new URLSearchParams({ repository })}`, { signal }, 180_000),
  resolvePackage: (input: components['schemas']['ResolveModelRequest'], signal?: AbortSignal) => request<ModelResolution>('/api/v2/models/resolve', { method: 'POST', body: JSON.stringify(input), signal }, 180_000),
  modelOperations: async (signal?: AbortSignal) => (await request<{ operations: ModelOperation[] }>('/api/v2/models/operations', { signal })).operations,
  installPackage: (resolution: string, requestID: string) => request<ModelOperation>('/api/v2/models/operations', { method: 'POST', body: JSON.stringify({ action: 'install', resolution_id: resolution, request_id: requestID }) }),
  repairPackage: (sourceOperationID: string, requestID: string) => request<ModelOperation>('/api/v2/models/operations', { method: 'POST', body: JSON.stringify({ action: 'repair', source_operation_id: sourceOperationID, request_id: requestID }) }),
  controlModelOperation: (id: string, action: 'cancel' | 'resume' | 'discard') => request<ModelOperation>(`/api/v2/models/operations/${encodeURIComponent(id)}/${action}`, { method: 'POST', body: '{}' }),
  modelPackages: async (signal?: AbortSignal) => (await request<{ packages: ModelPackageState[] }>('/api/v2/models/packages', { signal })).packages,
  importModelPackage: (body: FormData, signal: AbortSignal) => request<ModelPackageState>('/api/v2/models/packages', { method: 'POST', body, signal }, 30 * 60_000),
  importGGUF,
  verifyModelPackage: (id: string, revision: string, signal: AbortSignal) => request<ModelPackageState>(`/api/v2/models/packages/${encodeURIComponent(id)}/${encodeURIComponent(revision)}/verify`, { method: 'POST', body: '{}', signal }, 30 * 60_000),
  removeModelPackage: (id: string, revision: string, signal: AbortSignal) => request<{ removed: boolean }>(`/api/v2/models/packages/${encodeURIComponent(id)}/${encodeURIComponent(revision)}/remove`, { method: 'POST', body: '{}', signal }),
  searchModels: (query: string, signal: AbortSignal, category?: ModelCategory) => request<{ results: DiscoveredModel[]; total: number }>(`/v1/search?${new URLSearchParams(category ? { query, category } : { query })}`, { signal }),
  modelFiles: (repo: string, signal: AbortSignal) => request<{ repo: string; files: DiscoveredFile[] }>(`/v1/search/files?${new URLSearchParams({ repo })}`, { signal }),
  modelDownloadEstimate: (model_id: string, repository: string, file: string, signal: AbortSignal) =>
    request<operations['estimateModelDownload']['responses'][200]['content']['application/json']>(`/v1/models/download/estimate?${new URLSearchParams({model_id,repository,file})}`, {signal}),
  systemIdentity: async (signal?:AbortSignal) => {
    const identity = await request<components['schemas']['SystemIdentity']>('/api/v2/system',{signal});
    if (agentWorkspace !== (identity.workspace_id ?? '')) { agentCursors.clear(); agentReplayGeneration++; }
    agentWorkspace = identity.workspace_id ?? '';
    durableAgentEvents = Array.isArray(identity.capabilities) && identity.capabilities.includes('durable-agent-events-v2');
    return identity;
  },
  health: () => request<{ status: string; version?: string }>('/health'),
  audioStatus: (signal?: AbortSignal) => request<AudioStatus>('/v1/audio/status', { signal }),
  prepareTranscription: (model: string, signal: AbortSignal) => request<void>(`/v1/audio/transcriptions/prepare?model=${encodeURIComponent(model)}`, {method: 'POST', signal}, 120_000, async () => undefined),
  transcribeAudio: async (blob: Blob, filename: string, signal?: AbortSignal, selection?: { model?: string }) => {
    const form = new FormData(); form.append('file', blob, filename); form.append('response_format', 'json');
    if (selection?.model) form.append('model', selection.model);
    return request<{ text: string }>('/v1/audio/transcriptions', { method: 'POST', body: form, signal }, 300_000);
  },
  synthesizeSpeech: async (input: string, signal?: AbortSignal, selection?: { model?: string; voice?: string }) => {
    const response = await fetch('/v1/audio/speech', { method: 'POST', signal, credentials: 'same-origin', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ input, response_format: 'wav', speed: 1, ...selection }) });
    if (!response.ok) {
      const body = await response.text(); let message = clientMessage('speech');
      try { const parsed = JSON.parse(body); message = parsed.error?.message ?? parsed.error ?? message; } catch { /* keep safe message */ }
      throw new APIError(message, response.status);
    }
    if (!response.headers.get('Content-Type')?.includes('audio/wav')) throw new APIError(clientMessage('speech'), 502);
    const blob = await response.blob();
    if (blob.size <= 44) throw new APIError(clientMessage('speech'), 502);
    return blob;
  },
  currentUser: () => request<components['schemas']['CurrentUser']>('/v1/users/me'),
  login: (username: string, password: string) => request<{ user: PublicUser; expires_at: string; auth_method: string }>('/v1/auth/login', {
    method: 'POST', body: JSON.stringify({ username, password })
  }),
  logout: () => request<{ status: string }>('/v1/auth/logout', { method: 'POST', body: '{}' }),
  models: async (signal?: AbortSignal) => {
    const result = await request<{ data: Model[] | null }>('/v1/models', {signal});
    return Array.isArray(result.data) ? result.data : [];
  },
  sessions: async () => {
    const result = await request<{ sessions: ChatSession[] | null }>('/v1/sessions');
    return Array.isArray(result.sessions) ? result.sessions : [];
  },
  session: (name: string, signal?: AbortSignal) => request<ChatSession>(`/v1/sessions/${encodeURIComponent(name)}`, {signal}),
  sessionAttachments: (name: string, signal?: AbortSignal) => request<{ attachments: SessionAttachment[] }>(`/v1/sessions/${encodeURIComponent(name)}/attachments`, { signal }),
  uploadSessionAttachment: async (name: string, file: File, signal?: AbortSignal, language?: string) => {
    if(language){const identity=await api.systemIdentity(signal);if(!identity.capabilities?.includes(language.includes('+')?'document-ocr-mixed-languages-v1':'document-ocr-language-selection-v1'))throw new APIError(clientMessage('fileUpgrade'),409);}
    const form = new FormData(); form.append('file', file, file.name);
    const result=await request<components['schemas']['SessionAttachmentResult']>(`/v1/sessions/${encodeURIComponent(name)}/attachments${language?'?'+new URLSearchParams({ocr_language:language}):''}`, { method: 'POST', body: form, signal }, 120_000);
    if(language&&result.attachment?.ocr_language!==language)throw new APIError(clientMessage('response'),502);
    return result;
  },
  prepareSessionAttachment: (name: string, id: string, signal?: AbortSignal, textOnly = false) => request<components['schemas']['SessionAttachmentResult']>(`/v1/sessions/${encodeURIComponent(name)}/attachments/${encodeURIComponent(id)}/prepare${textOnly ? '?text_only=true' : ''}`, { method: 'POST', signal }, 120_000),
  documentPreview: async (path: string, signal: AbortSignal) => validatePreview(await request<DocumentPreview>(path, { signal }, 120_000)),
  documentThumbnail: (path:string,sha:string,signal:AbortSignal)=>request<Blob>(path,{signal},120_000,response=>readDocumentThumbnail(response,sha)),
  documentPage: (path: string, signal: AbortSignal) => request(path, { signal }, 120_000, async response => {
    const sourceSHA256=response.headers.get('X-OffGrid-Source-SHA256');
    const expected=new URL(path,window.location.href).searchParams.get('sha256');
    if(sourceSHA256&&sourceSHA256!==expected)throw Error(clientMessage('response'));
    return {blob:await response.blob(),sourceVerified:!!expected&&sourceSHA256===expected};
  }),
  deleteSessionAttachment: (name: string, id: string) => request<{ removed: boolean }>(`/v1/sessions/${encodeURIComponent(name)}/attachments/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  sessionAttachmentOriginal: (name: string, id: string, signal?: AbortSignal) => request<Blob>(`/v1/sessions/${encodeURIComponent(name)}/attachments/${encodeURIComponent(id)}/original`, { signal }, 120_000, response => response.blob()),
  sessionAttachmentPassage: (name: string, id: string, revision: string, start: number, end: number, signal: AbortSignal) => request<components['schemas']['AttachmentPassage']>(`/v1/sessions/${encodeURIComponent(name)}/attachments/${encodeURIComponent(id)}/passage?${new URLSearchParams({revision, start: String(start), end: String(end)})}`, { signal }),
  ...attachmentCorrectionAPI(request),
  sessionAttachmentStructure: async (name: string, id: string, revision: string, extraction: string, unit: string, offset: number, signal: AbortSignal, navigationOffset = 0, corrections = false) => {
    const value = await request<DocumentStructurePage>(`/v1/sessions/${encodeURIComponent(name)}/attachments/${encodeURIComponent(id)}/structure?${new URLSearchParams({revision, unit, offset: String(offset), limit: '100', navigation_offset: String(navigationOffset), ...(corrections?{corrections:'true'}:{})})}`, {signal});
    if(corrections&&value.can_correct&&value.attachment_revision!==revision)throw Error(clientMessage('response'));
    return validateStructure(value, id, extraction, offset, !corrections, navigationOffset);
  },
  createSession: (name: string, modelID: string, signal?: AbortSignal) => request<ChatSession>('/v1/sessions', {
    method: 'POST', signal, body: JSON.stringify({ name, model_id: modelID })
  }),
  deleteSession: (name: string, work?: 'retain' | 'stop', canonical?: {id: string; revision: number}) => request<{ success: boolean; work_retained?: boolean }>(`/v1/sessions/${encodeURIComponent(name)}?${new URLSearchParams({...work?{work}:{},...canonical?{canonical_id:canonical.id,revision:String(canonical.revision)}:{}})}`, { method: 'DELETE' }),
  generateSession: (name: string, content: string, modelID: string, useKnowledgeBase: boolean, signal?: AbortSignal) => request<{ session: ChatSession; message: SessionMessage }>(`/v1/sessions/${encodeURIComponent(name)}/generate`, {
    method: 'POST', signal, body: JSON.stringify({ content, model_id: modelID, use_knowledge_base: useKnowledgeBase })
  }),
  currentTurn: (name: string, signal?: AbortSignal) => request<{ turn: SessionTurn | null; job?: AgentRun; recovery_required?: boolean }>(`/v1/sessions/${encodeURIComponent(name)}/turn`, { signal }),
  executionWorkspaces: (signal?: AbortSignal) => request<{protocol: number; workspaces: ExecutionWorkspace[]}>('/api/v2/execution/workspaces', {signal}),
  submitAgentTurn: async (name: string, data: AgentTurnRequest, signal?: AbortSignal) => {
    // An older generate endpoint may ignore additive fields. Never let a saved
    // agent selection silently turn into an unrestricted/plain Chat request.
    const identity = await request<components['schemas']['SystemIdentity']>('/api/v2/system', {signal});
    if (!identity.capabilities?.includes('agent-conversations-v1')) throw new APIError(clientMessage('agentUpgrade'), 409);
    if (data.knowledge_documents && !identity.capabilities?.includes('scoped-knowledge-chat-v1')) throw new APIError(clientMessage('knowledgeUpgrade'), 409);
    if (data.execution && !identity.capabilities?.includes('native-execution-preview-v1')) throw new APIError(clientMessage('workspaceUpgrade'), 409);
    return request<LinkedAgentTurn>(`/v1/sessions/${encodeURIComponent(name)}/generate`, { method: 'POST', signal, body: JSON.stringify(data) });
  },
  recoverAgentTurn: (name: string, id: string) => request<LinkedAgentTurn>(`/v1/sessions/${encodeURIComponent(name)}/turn/recover`, { method: 'POST', body: JSON.stringify({id}) }),
  agentProfiles: async (signal?: AbortSignal, archived=false) => {
    const result = await request<{profiles: AgentProfile[] | null}>('/api/v2/agent-profiles'+(archived?'?archived=true':''), {signal});
    return result.profiles ?? [];
  },
  agentProfile: (id: string, revision?: number, signal?: AbortSignal) => request<AgentProfile>(`/api/v2/agent-profiles/${encodeURIComponent(id)}${revision ? `?revision=${revision}` : ''}`, {signal}),
  effectiveAgentProfile: (id: string, revision: number, signal?: AbortSignal) => request<EffectiveAgentProfile>(`/api/v2/agent-profiles/${encodeURIComponent(id)}/effective?revision=${revision}`, {signal}),
  agentProfileResources: (signal?: AbortSignal) => request<{tools: Record<string, AgentCapabilityIdentity>; computer_permitted: boolean; connection_scope: 'workspace-admin'}>('/api/v2/agent-profiles/resources', {signal}),
  createAgentProfile: (settings: AgentProfileSettings) => request<AgentProfile>('/api/v2/agent-profiles', {method:'POST',body:JSON.stringify({settings})}),
  updateAgentProfile: (id: string, expected_revision: number, settings: AgentProfileSettings) => request<AgentProfile>(`/api/v2/agent-profiles/${encodeURIComponent(id)}`, {method:'PUT',body:JSON.stringify({expected_revision,settings})}),
  archiveAgentProfile: (id: string, expected_revision: number) => request<{id:string; archived:true}>(`/api/v2/agent-profiles/${encodeURIComponent(id)}/archive`, {method:'POST',body:JSON.stringify({expected_revision})}),
  reviewProfileDeletion: (id:string,signal?:AbortSignal) => request<components['schemas']['AgentProfileDeletionReview']>(`/api/v2/agent-profiles/${encodeURIComponent(id)}/deletion`,{signal}),
  deleteAgentProfile: (id:string,expected_revision:number,review_token:string) => request<{id:string;deleted:true}>(`/api/v2/agent-profiles/${encodeURIComponent(id)}`,{method:'DELETE',body:JSON.stringify({expected_revision,review_token})}),
  agentSchedules: (signal?:AbortSignal)=>request<{schedules:AgentSchedule[]}>('/api/v2/agent-schedules',{signal}),
  previewAgentSchedule: (calendar:components['schemas']['AgentCalendar'],signal?:AbortSignal)=>request<components['schemas']['AgentCalendarPreview']>(`/api/v2/agent-schedules/preview?${new URLSearchParams({zone:calendar.zone,hour:String(calendar.hour),minute:String(calendar.minute),weekdays:calendar.weekdays.join(',')})}`,{signal}),
  agentScheduleOccurrences: (id:string,signal?:AbortSignal)=>request<{occurrences:AgentScheduleOccurrence[]}>(`/api/v2/agent-schedules/${encodeURIComponent(id)}/occurrences`,{signal}),
  saveAgentSchedule: (body:AgentScheduleWrite,id?:string)=>request<AgentSchedule>(`/api/v2/agent-schedules${id?`/${encodeURIComponent(id)}`:''}`,{method:id?'PUT':'POST',body:JSON.stringify(body)}),
  disableAgentSchedule: (id:string,revision:number)=>request<AgentSchedule>(`/api/v2/agent-schedules/${encodeURIComponent(id)}/disable`,{method:'POST',body:JSON.stringify({expected_revision:revision})}),
  agentSkills: (signal?:AbortSignal)=>request<{skills:AgentSkill[]}>('/api/v2/agent-skills',{signal}),
  importAgentSkill: (files:components['schemas']['AgentSkillFile'][])=>request<AgentSkill>('/api/v2/agent-skills',{method:'POST',body:JSON.stringify({files})}),
  inspectAgentSkill: (ref:AgentSkillReference,signal?:AbortSignal)=>request<AgentSkillInspection>(`/api/v2/agent-skills/${encodeURIComponent(ref.id)}?revision=${ref.revision}&digest=${encodeURIComponent(ref.digest)}`,{signal}),
  reviewAgentSkill: (ref:AgentSkillReference)=>request<AgentSkill>(`/api/v2/agent-skills/${encodeURIComponent(ref.id)}/review`,{method:'POST',body:JSON.stringify({expected_revision:ref.revision,digest:ref.digest})}),
  agentMemory: (profile:string,signal?:AbortSignal)=>request<{consent:AgentMemoryConsent;entries:AgentMemoryEntry[];deletion_scope:string}>(`/api/v2/agent-memory/${encodeURIComponent(profile)}`,{signal}),
  changeAgentMemoryConsent: (profile:string,expected_revision:number,enabled:boolean)=>request<AgentMemoryConsent>(`/api/v2/agent-memory/${encodeURIComponent(profile)}/consent`,{method:'PUT',body:JSON.stringify({expected_revision,enabled})}),
  writeAgentMemory: (profile:string,write:components['schemas']['AgentMemoryWrite'])=>request<AgentMemoryEntry>(`/api/v2/agent-memory/${encodeURIComponent(profile)}`,{method:'POST',body:JSON.stringify(write)}),
  deleteAgentMemory: (profile:string,entry:AgentMemoryEntry)=>request<{deleted:true;historical_evidence_erased:false}>(`/api/v2/agent-memory/${encodeURIComponent(profile)}/${encodeURIComponent(entry.id)}?revision=${entry.revision}`,{method:'DELETE'}),
  cancelTurn: (name: string, id: string) => request<{ success: boolean }>(`/v1/sessions/${encodeURIComponent(name)}/turn/cancel`, { method: 'POST', body: JSON.stringify({ id }) }),
  followTurn: async (name: string, id: string, onEvent: (event: SessionEvent) => void, signal: AbortSignal) => {
    const response = await fetch(`/v1/sessions/${encodeURIComponent(name)}/turn/events?id=${encodeURIComponent(id)}`, { credentials: 'same-origin', signal });
    if (!response.ok) throw new APIError(clientMessage('progress'), response.status);
    return readSessionStream(response, onEvent);
  },
  streamSession: async (name: string, content: string, modelID: string, useKnowledgeBase: boolean, profile: string, maxTokens: number, onEvent: (event: SessionEvent) => void, signal: AbortSignal, requestID = crypto.randomUUID(), knowledgeDocuments?: string[], images?: SessionImage[], attachments?: SessionAttachmentReference[]) => {
    if(attachments?.length){const identity=await request<components['schemas']['SystemIdentity']>('/api/v2/system',{signal});if(!identity.capabilities?.includes('session-files-v1'))throw new APIError(clientMessage('fileUpgrade'),409);}
    if(images?.length){const identity=await request<components['schemas']['SystemIdentity']>('/api/v2/system',{signal});if(!identity.capabilities?.includes('session-images-v1'))throw new APIError(clientMessage('imageUpgrade'),409);}
    if (knowledgeDocuments) {
      const identity = await request<components['schemas']['SystemIdentity']>('/api/v2/system', { signal });
      if (!identity.capabilities?.includes('scoped-knowledge-chat-v1')) throw new APIError(clientMessage('knowledgeUpgrade'), 409);
    }
    const response = await fetch(`/v1/sessions/${encodeURIComponent(name)}/generate`, {
      method: 'POST', credentials: 'same-origin', signal,
      headers: { 'Content-Type': 'application/json', Accept: 'text/event-stream' },
      body: JSON.stringify({ content, images, attachments, model_id: modelID, use_knowledge_base: useKnowledgeBase, knowledge_documents: knowledgeDocuments, stream: true, durable: true, request_id: requestID, profile, max_tokens: maxTokens })
    });
    if (!response.ok) {
      const body = await response.text();
      let message = `${response.status} ${response.statusText}`;
      let data: Record<string, any> | undefined;
      try { data = JSON.parse(body); const detail = data?.error?.message ?? data?.error; if (typeof detail === 'string') message = detail; } catch { /* Do not show an HTML proxy page. */ }
      throw new APIError(message, response.status, data);
    }
    return readSessionStream(response, onEvent);
  },
  catalog: async (signal?: AbortSignal) => {
    const result = await request<{ models: CatalogModel[] | null }>('/v1/catalog', { signal });
    return Array.isArray(result.models) ? result.models : [];
  },
  downloadModel: (model: Pick<CatalogModel, 'id' | 'repo' | 'file' | 'quant'>, enableKnowledge = false) => request<{ success: boolean; exists?: boolean; status: string; file_name: string }>('/v1/models/download', {
    method: 'POST', body: JSON.stringify({ model_id: model.id, repository: model.repo, file_name: model.file, quantization: model.quant, enable_knowledge: enableKnowledge })
  }),
  downloadProgress: (signal?: AbortSignal) => request<Record<string, DownloadProgress>>('/v1/models/download/progress', { signal }),
  cancelDownload: (fileName: string) => request<{ success: boolean }>('/v1/models/download/cancel', {
    method: 'POST', body: JSON.stringify({ file_name: fileName })
  }),
  discardDownload: (fileName: string) => request<{ success: boolean }>('/v1/models/download/discard', {
    method: 'POST', body: JSON.stringify({ file_name: fileName })
  }),
  deleteModel: (modelID: string) => request<{ success: boolean }>('/v1/models/delete', {
    method: 'DELETE', body: JSON.stringify({ model_id: modelID })
  }),
  verifyModel: (modelID: string) => request<Verification>(`/v1/models/verify?model=${encodeURIComponent(modelID)}`),
  documents: async () => {
    const result = await request<{ documents: Document[] | null; count: number }>('/v1/documents');
    return { ...result, documents: Array.isArray(result.documents) ? result.documents : [] };
  },
  ragStatus: (signal?: AbortSignal) => request<RAGStatus>('/v1/rag/status', { signal }),
  ocrLanguages: (signal?: AbortSignal) => request<components['schemas']['OCRLanguageReadiness']>('/v1/documents/ocr-languages', { signal }),
  chatOCRLanguages: (signal?: AbortSignal) => request<components['schemas']['OCRLanguageReadiness']>('/v1/document-ocr-languages', { signal }),
  importOCRLanguage: (language: string, file: File, signal?: AbortSignal) => request<components['schemas']['OCRLanguageReadiness']>(`/v1/documents/ocr-languages?language=${encodeURIComponent(language)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: file, signal }, 60_000),
  enableRAG: (embeddingModel: string) => request<{ success: boolean; message: string }>('/v1/rag/enable', {
    method: 'POST', body: JSON.stringify({ embedding_model: embeddingModel })
  }, 5 * 60_000),
  disableRAG: () => request<{ success: boolean }>('/v1/rag/disable', { method:'POST',body:'{}' }),
  stats: async () => (await request<Record<string, any> | null>('/v1/stats')) ?? {},
  systemConfig: () => request<SystemConfig>('/v1/system/config'),
  computerStatus: () => request<ComputerStatus>('/api/v2/computer/status'),
  integrations: async (modelID?: string) => {
    const query = modelID ? `?model=${encodeURIComponent(modelID)}` : '';
    const result = await request<{ provider: string; base_url: string; integrations: ExternalIntegration[] | null }>(`/v1/integrations${query}`);
    return { ...result, integrations: Array.isArray(result.integrations) ? result.integrations : [] };
  },
  integrationSetup: (id: string, modelID?: string) => {
    const query = new URLSearchParams({ base_url: window.location.origin });
    if (modelID) query.set('model', modelID);
    return request<{ integration: ExternalIntegration; setup: IntegrationSetup }>(`/v1/integrations/${encodeURIComponent(id)}/setup?${query}`);
  },
  emergencyStop: () => request<{ status: string }>('/api/v2/computer/stop', { method: 'POST', body: '{}' }),
  stopComputerSession: (session_id: string) => request<{ status: string }>('/api/v2/computer/sessions/stop', {method: 'POST', body: JSON.stringify({session_id})}),
  runs: async () => {
    const result = await request<{ runs: RunSummary[] | null }>('/v1/runs');
    return Array.isArray(result.runs) ? result.runs : [];
  },
  runEvents: async (runID: string) => {
    const result = await request<{ events: RunEvent[] | null }>(`/v1/runs/${encodeURIComponent(runID)}/events`);
    return Array.isArray(result.events) ? result.events : [];
  },
  chat: async (model: string, messages: ChatMessage[], useKnowledgeBase: boolean, signal?: AbortSignal) => {
    const result = await request<{ choices: Array<{ message: { content: string } }> }>('/v1/chat/completions', {
      method: 'POST', signal, body: JSON.stringify({ model, messages, use_knowledge_base: useKnowledgeBase })
    });
    return result.choices[0]?.message.content ?? '';
  },
  computerSessions: async (signal?:AbortSignal) => {
    const data = await request<{ sessions: ComputerSession[] }>('/api/v2/computer/sessions',{signal});
    if (!Array.isArray(data.sessions) || data.sessions.some(s => !s || typeof s.id !== 'string' || typeof s.origin !== 'string' || !Number.isFinite(s.remaining_actions))) throw new APIError(clientMessage('browser'), 502);
    return data;
  },
  checkComputerModel: (model: string, signal: AbortSignal, driver='browser') => request<ComputerModelCheck>('/api/v2/computer/model-check', { method: 'POST', body: JSON.stringify({model,driver}), signal }, 600_000),
  job: (id: string, signal?: AbortSignal) => request<AgentRun>(`/api/v2/jobs/${encodeURIComponent(id)}`, { signal }),
  jobs: async (signal?: AbortSignal) => (await request<AgentTask[] | null>('/api/v2/jobs', { signal })) ?? [],
  workSummary: (options: {bucket?: string; query?: string; cursor?: string; limit?: number; id?: string} = {}, signal?: AbortSignal) => {
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(options)) if (value !== undefined && value !== '') query.set(key, String(value));
    return request<WorkPage>(`/api/v2/work?${query}`, {signal});
  },
  deleteJob: async (id: string) => {
    const generation = agentReplayGeneration;
    const result = await request<{success: boolean}>(`/api/v2/jobs/${encodeURIComponent(id)}`, {method:'DELETE'});
    if (result.success && generation === agentReplayGeneration) notifyWorkChanged({id, deleted:true});
    return result;
  },
  archiveJob: async (id: string, archived: boolean) => {
    const generation = agentReplayGeneration;
    const result = await request<AgentRun>(`/api/v2/jobs/${encodeURIComponent(id)}/${archived ? 'archive' : 'restore'}`, {method:'POST',body:'{}'});
    if (generation === agentReplayGeneration) notifyWorkChanged({id, archived, status:result.status});
    return result;
  },
  exportJob: (id: string) => request<AgentRun>(`/api/v2/jobs/${encodeURIComponent(id)}/export`),
  taskArtifact: (id: string, digest: string, signal: AbortSignal) => request<Blob>(`/api/v2/jobs/${encodeURIComponent(id)}/artifact?digest=${encodeURIComponent(digest)}`, { signal }, 30_000, async response => {
    // Matches the existing bounded task-artifact contract, not arbitrary URLs.
    if (!response.headers.get('content-type')?.includes('application/octet-stream') || !response.body) throw new APIError(clientMessage('artifact'), 502);
    const reader = response.body.getReader(), chunks: Uint8Array<ArrayBuffer>[] = [];
    let length = 0;
    try {
      for (;;) {
        const { value, done } = await reader.read(); if (done) break;
        length += value.byteLength;
        if (length > 128 * 1024) throw new APIError(clientMessage('artifactLarge'), 502);
        chunks.push(value);
      }
      return new Blob(chunks, { type: 'application/octet-stream' });
    } finally { await reader.cancel().catch(() => {}); reader.releaseLock(); }
  }),
  jobAction: async (id: string, action: 'approve' | 'deny' | 'cancel' | 'pause' | 'resume' | 'takeover' | 'steer' | 'reconnect' | 'reconcile', data: {approval_id?: string; call_id?: string; result?: string; request_id?: string; instruction?: string} = {}) => {
    const generation = agentReplayGeneration;
    const result = await request<AgentRun>(`/api/v2/jobs/${encodeURIComponent(id)}/${action}`, {method:'POST', body:JSON.stringify(data)});
    if (generation === agentReplayGeneration) notifyWorkChanged({id, status:result.status});
    return result;
  },
  submitJob: (prompt: string, model: string, request_id: string, computer_approval_mode?: ComputerSession['approval_mode'],computer_scope?:'desktop'|'selected_window') => request<AgentRun>('/api/v2/jobs', {method: 'POST', body: JSON.stringify({prompt, model, request_id, computer_approval_mode,computer_scope})}),
  // Default admission: 5 min, then tool check: 3 min, optional vision: 90 s.
  // Do not abort a cold load using the ordinary short API request deadline.
  resolveJobInput: (id: string, input_id: string, computer_session: string) => request<AgentRun>(`/api/v2/jobs/${encodeURIComponent(id)}/input`, {method: 'POST', body: JSON.stringify({input_id, computer_session})}, 600_000),
  resolveWorkspaceInput: (id: string, input_id: string, execution: ExecutionWorkspace['reference']) => request<AgentRun>(`/api/v2/jobs/${encodeURIComponent(id)}/input`, {method: 'POST', body: JSON.stringify({input_id, execution})}, 600_000),
  streamAgent: async (id: string, onSnapshot: (run: AgentRun) => void | boolean, onHeartbeat: () => void, signal: AbortSignal) => {
    const replay = durableAgentEvents;
    const generation = agentReplayGeneration;
    const headers: Record<string,string> = { Accept: 'text/event-stream' };
    const cursor = agentCursors.get(id);
    if (replay && cursor) headers['Last-Event-ID'] = cursor;
    const response = await fetch(`${replay ? '/api/v2/jobs' : '/v1/agents/tasks'}/${encodeURIComponent(id)}/events`, { credentials: 'same-origin', headers, signal });
    if (!response.ok) throw new APIError(clientMessage('progress'), response.status);
    return readAgentStream(response, id, run => {
      if (signal.aborted || generation !== agentReplayGeneration) return;
      if (onSnapshot(run) === false) return;
      if (replay && run.event_cursor) {
        agentCursors.delete(id);
        agentCursors.set(id,run.event_cursor);
        if (agentCursors.size > 100) agentCursors.delete(agentCursors.keys().next().value!);
      }
    }, onHeartbeat);
  },
  agentTools: async () => {
    const result = await request<{ tools: AgentTool[] | null; total: number; enabled_count: number }>('/v1/agents/tools?all=true');
    return { ...result, tools: Array.isArray(result.tools) ? result.tools : [] };
  },
  setAgentToolEnabled: (name: string, enabled: boolean) => request<{ status: string; tool: string; enabled_count: number }>('/v1/agents/tools', {
    method: 'PATCH', body: JSON.stringify({ name, enabled })
  }),
  mcpServers: async () => {
    const result = await request<{ servers: MCPServer[] | null }>('/v1/agents/mcp');
    return Array.isArray(result.servers) ? result.servers : [];
  },
  testMCP: (url: string) => request<{ status: string; tools_count: number }>('/v1/agents/mcp/test', {
    method: 'POST', body: JSON.stringify({ url })
  }),
  connectMCP: (name: string, url: string) => request<{ status: string; server: string; tools_added: number }>('/v1/agents/mcp', {
    method: 'POST', body: JSON.stringify({ name, url })
  }),
  removeMCP: (name: string) => request<{ status: string; server: string; tools_removed: number }>(`/v1/agents/mcp?name=${encodeURIComponent(name)}`, {
    method: 'DELETE'
  }),
  reindexDocument: (documentID: string) => request<{ success: boolean; document: Document }>('/v1/documents/reindex', {
    method: 'POST', body: JSON.stringify({ document_id: documentID })
  }, 5 * 60_000),
  deleteDocument: (id: string) => request<{ success: boolean }>(`/v1/documents/delete?id=${encodeURIComponent(id)}`, { method:'DELETE' }),
  documentRetention: async (id: string) => validateRetention(await request<unknown>(`/v1/documents/retention?id=${encodeURIComponent(id)}`)),
  setDocumentRetention: async (id: string, policy: components['schemas']['DocumentRetention']) => validateRetention(await request<unknown>(`/v1/documents/retention?id=${encodeURIComponent(id)}`, {method:'PUT',body:JSON.stringify(policy)}), policy),
  documentStructure: async (id: string, revision = '', unit = '', offset = 0, signal?: AbortSignal, relationshipOffset = 0, navigationOffset = 0) => validateStructure(await request<DocumentStructurePage>(`/v1/documents/structure?${new URLSearchParams({ id, revision, unit, offset: String(offset), limit: '100', relationship_offset: String(relationshipOffset), navigation_offset: String(navigationOffset) })}`, { signal }), id, revision, offset, false, navigationOffset),
  correctDocument: async (document_id: string, expected_revision: string, edits: { block_id: string; expected_text_sha256: string; text: string }[]) => validateCorrection(await request<{ success: boolean; document: Document }>('/v1/documents/corrections', { method: 'POST', body: JSON.stringify({ document_id, expected_revision, edits }) }, 120_000), document_id, expected_revision),
  documentSource: (id: string, citation?: DocumentCitation, signal?: AbortSignal) => {
    const query = new URLSearchParams({ id });
    if (citation) for (const key of ['start_byte', 'end_byte', 'source_sha256', 'extractor_revision', 'content_hash'] as const) query.set(key, String(citation[key]));
    return request<{ document: Document; content: string; truncated: boolean; citation_verified?: boolean }>(`/v1/documents/source?${query}`, { signal });
  },
  documentOriginal: (id: string, signal?: AbortSignal) => request<Blob>(`/v1/documents/source?id=${encodeURIComponent(id)}&format=original`, { signal }, 120_000, response => response.blob()),
  documentImports: (signal?: AbortSignal) => request<{ imports: DocumentImport[] }>('/v1/documents/imports', { signal }),
  documentImport: (id: string, signal?: AbortSignal) => request<DocumentImport>(`/v1/documents/imports?id=${encodeURIComponent(id)}`, { signal }),
  documentImportExtraction: (id: string, signal?: AbortSignal) => request<components['schemas']['DocumentImportExtraction']>(`/v1/documents/imports?id=${encodeURIComponent(id)}&view=extraction`, { signal }),
  acceptDocumentImport: (file: File, key: string, signal?: AbortSignal) => {
    const body = new FormData(); body.append('file', file);
    return request<DocumentImport>('/v1/documents/imports', { method: 'POST', body, signal, headers: { 'Idempotency-Key': key } }, 120_000);
  },
  retryDocumentImport: (id: string, signal?: AbortSignal) => request<DocumentImport>(`/v1/documents/imports?id=${encodeURIComponent(id)}&action=retry`, { method: 'POST', signal }, 5 * 60_000),
  cancelDocumentImport: (id: string) => request<DocumentImport>(`/v1/documents/imports?id=${encodeURIComponent(id)}&action=cancel`, { method: 'POST' }),
  removeDocumentImport: (id: string) => request<{ success: boolean }>(`/v1/documents/imports?id=${encodeURIComponent(id)}`, { method: 'DELETE' }),
  ingest: (file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<{ success: boolean; document: Document }>('/v1/documents/ingest', { method: 'POST', body: form }, 5 * 60_000);
  }
};
