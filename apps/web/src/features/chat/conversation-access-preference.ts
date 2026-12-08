import { api, type AgentResourceRestrictions } from '../../api/client';
import {atConversationRevision} from './canonical-input';

type Scope = NonNullable<AgentResourceRestrictions['computer_scope']>;
type Policy = NonNullable<AgentResourceRestrictions['computer_approval_mode']>;

// Only the owner's explicit menu action uses this path. Ordinary sends still
// intersect with the server's current restrictions, including after reconnect.
export async function setConversationAccessPreference(
  id: string,
  reviewed: AgentResourceRestrictions,
  scope: Scope,
  mode: Policy,
  changedMessage: string,
): Promise<AgentResourceRestrictions> {
  const conversation = await api.conversations.get(id);
  const current = conversation.preferences.restrictions ?? {};
  if (conversation.id !== id || current.computer === false) throw new Error(changedMessage);
  if (current.computer_scope === scope && current.computer_approval_mode === mode) return current;
  if (current.computer_scope !== reviewed.computer_scope || current.computer_approval_mode !== reviewed.computer_approval_mode) {
    throw new Error(changedMessage);
  }
  const restrictions = {...current, computer_scope: scope, computer_approval_mode: mode};
  const receipt = await atConversationRevision({
    kind: 'configure_conversation' as const,
    target_id: id,
    request_id: crypto.randomUUID(),
    expected_revision: conversation.revision,
    payload: {preferences: {...conversation.preferences, restrictions}},
  },conversation,value=>api.conversations.command(value));
  const saved = receipt.conversation?.preferences.restrictions;
  if (receipt.conversation?.id !== id || !saved || saved.computer === false || saved.computer_scope !== scope || saved.computer_approval_mode !== mode) {
    throw new Error(changedMessage);
  }
  return saved;
}
