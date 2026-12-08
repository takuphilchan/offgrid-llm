# Managing chat and agent history

Web and desktop share these controls. Deletion always requires confirmation and
applies to the listed items captured when the confirmation opens, not new items
created in another tab afterwards. Nothing is deleted just by opening the dialog.

Chat keeps conversation history in the shared sidebar. Activity opens on **All work**
and lists saved work and chat turns. History search limits which entries a bulk action reviews.
Individual rows have a labelled action menu containing Delete. Empty histories
show a next-step message without disabled bulk controls; a failed read still
offers Retry. Manage history explains protected task states; these restrictions
have not changed. Older compatible clients may retain the previous toolbar layout.

## Conversations

- Open a conversation's row action menu and choose Delete to review its removal.
- Search conversations by title. **Delete listed chats** removes the conversations
  matching that search; clear the search first to remove all listed conversations.
- The first twenty matching conversations are rendered; **Show more** reveals
  the next twenty. Search and confirmed bulk deletion cover all loaded matches,
  not only the rows currently rendered. This is not server-side pagination.
- Confirmation shows the count and previews titles. Cancel or Escape closes it.
- Deleting a conversation also clears its draft on this browser. Drafts on other
  devices and existing backups are not erased. Deleting the selected conversation
  opens an empty composer, without silently selecting another conversation.
- A conversation generating in another client returns HTTP 409 immediately;
  deletion does not wait for generation to finish and then erase the new answer.

Profile-enabled Chat turns retain links to their canonical
jobs. When a conversation has active work, you can keep the work in Activity
or stop it before deleting the chat. If an earlier action has an unconfirmed
result, **Delete chat and keep work** removes the conversation and preserves
the task for inspection. A task still stopping can also be kept in Activity.
Opening the task shows its recorded outcome first. Expand **Changes** or
**Activity details** to inspect its history. Opening history never resumes work.
Minimal request identities remain after deletion so a stale submission cannot
recreate a deleted turn. Older clients may not expose these retention choices.

## Agent tasks

- Search by title and use **Show more** to load the next page. **Archive finished work**
  previews the matching finished entries across all pages. After confirmation,
  they move to **Archived**, where each entry has a **Restore to Activity** action.
  Chat keeps the conversation and its replies. You can also archive or restore
  an Activity entry after deleting its original chat.
- **Delete task** removes an eligible independent run. **Review removable history**
  lists eligible runs matching the filter and search. It appears under **Manage history**
  when the toolbar already offers archiving.
- Completed, failed or cancelled independent runs owned by the current actor are eligible for deletion.
  Interrupted records with **no checkpoint and no pending approval** can also be
  deleted: they have no recovery path. Unowned legacy records remain removable
  only by the local administrator, not the first signed-in user.
  Pending, running, approval-waiting, resumable interrupted and uncertain runs are protected.
  Stop active work explicitly; inspect/reconcile unknown tool outcomes first.
  A worker still settling cancellation can briefly return 409: refresh and retry.
- Open work in Activity to inspect its result and recovery controls. Start new
  work in Chat; inspecting history never executes it. Copy copies saved output.
- Removing a selected run clears its result and saved selection. It does not clear
  an independent Chat draft. Removed runs also disappear from Activity after reload.

If the service goes offline, the bulk action pauses at the first unavailable
request. Retrying processes the remaining selection, including the interrupted
entry. Completed entries stay archived or deleted. Normal ownership and
administrator-only agent permissions still apply; these controls grant no access.

## Retention and recovery boundaries

Activity shows available current/recent work first. Select an item to inspect its
events; **Open task** appears only when its durable job identity is known. It opens
the same task, never a new run. Legacy event records may have no task link.
Runtime counters live under **Diagnostics**; their failure does not hide history.

Knowledge documents have separate **Manage document** controls for reindexing and
confirmed deletion. **View source** reads retained source with current permissions;
it cannot reconstruct an unretained original. Deleting a history entry is not
document deletion, and **Ask using Knowledge** only prepares the existing Chat
composer—it does not ingest, submit, or delete anything.

History deletion is not secure erasure and cannot undo actions performed by a
tool. Tool-created files, separate audit/event logs, artifact storage and existing
backups remain. Restore from a matched workspace backup if recovery is needed;
there is no in-app undo for confirmed deletion.

Agent deletion atomically replaces the task snapshot with a minimal tombstone
(identity, actor, status and timestamps), clearing its prompt, result, approval,
progress and checkpoint. The tombstone prevents retained event projections from
recreating a deleted history entry, including after restart. Deleted run events
are no longer returned by the Activity API. Do not downgrade an application/data
pair without a matched backup: older versions do not understand these tombstones.

`DELETE /v1/agents/tasks/{id}` returns 200 on success, 404 for absent/other-owner
runs, 409 for protected states or unsettled workers, and 503 on storage failure.
This feature is scoped to first-party OffGrid history; external Hermes/OpenClaw
session stores are not modified.
