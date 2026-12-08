# API reference

## Local document draft analyses

`document-composition-v1` adds `/v1/document-analyses/synthesis/compositions`.
POST `request_key`, `analysis_id`, installed `model` and `language` to compose a
finished summary analysis. Requirements remain individual rows. The service pins
candidate hashes, source revisions and human-review revisions; excluded candidates
are omitted from model inputs. A bounded merge tree checkpoints each local model
call. Explicit retry resumes the first uncommitted merge. There are no automatic
model/runtime downloads or network tools.

GET with `id` reads compact status; GET with `analysis_id` and optional `offset`
lists up to 20 private records. `/report?id=ID` returns up to four draft sections,
source-unit count, candidate/extraction/merge gap counts and the number of source
batches not represented. `/evidence?id=ID&section=N&offset=N` returns at most eight
original candidates with immutable citations and pinned review metadata. Every
read requires current source access and private job ownership. Review changes
stop further generation; old completed reports remain readable with
`reviews_current: false`. New prose never inherits approval from input reviews.

POST `/cancel` or `/retry` with `id`; cancellation remains available to the owner
after source revocation. GET `/export?id=ID&format=json|csv|markdown` returns a
digest-checked artifact, bounded to 8 MiB, with sources, original candidates,
excluded material and unresolved gaps. Export preparation is audited. Exported
copies have separate retention. All composition endpoints use `Cache-Control:
no-store`. Report completion is `awaiting_review`, with
`semantic_review_required: true`, not a complete-review or accuracy guarantee.

Completed draft sections support human annotations through
`GET /v1/document-analyses/synthesis/review?id=ID&batch=N`. A missing review is
revision zero with unreviewed decisions. Add `revision=N` to read an immutable
historical revision. The `document-synthesis-review-v1` capability advertises this
contract. Every request requires private job ownership and current access to all
pinned sources; global administration does not bypass those checks.

`POST` to the same endpoint accepts `id`, `batch`, `batch_id`, `response_sha256`,
`expected_revision`, `section_checked` and an ordered `decisions` array. Each
candidate has `decision` (`keep`, `exclude` or `unreviewed`) and `note` (at most
2,048 UTF-8 bytes). A checked section cannot contain unreviewed candidates. The
service stamps author/time, retains previous revisions and returns HTTP 409 on a
stale revision. An uncertain save must be recovered with a read, not an automatic
write retry. Storage is bounded to 256 revisions per section, 8 MiB per analysis
and 256 MiB across review records.

Draft exports retain original candidates, human decisions, attribution and a
human-review summary. They do not silently omit excluded claims or mark them as
independently verified. Human section checks do not change extraction coverage,
model receipts or the `awaiting_review` generation state. Source retention and
holds apply to saved review history; downloaded exports and migration snapshots
remain separate retention domains.

`document-synthesis-candidates-v1` advertises summary and requirement candidate
jobs. POST `/v1/document-analyses/synthesis` accepts `request_key`, `workflow`
(`summary` or `requirements`), one to sixteen `sources` (document ID and immutable
extraction revision, plus original SHA-256 when retained), an installed local
`model`, and the output `language`. The service validates current source access
before preparing the model. It never downloads a missing runtime or sends source
content to a cloud model. Both Chat and Knowledge permissions are required.

GET the same path with `id` to inspect progress, or `offset` to list owner-private
history. GET `/v1/document-analyses/synthesis/results?id=...&offset=0` returns up to
two committed batch receipts and `next_offset`. Progress may advance between the
status and results requests. POST `/v1/document-analyses/synthesis/retry` with
`{"id":"..."}` explicitly resumes; the shared `/v1/document-analyses/cancel`
endpoint stops work. Inspect history after a lost creation acknowledgement rather
than automatically creating another job.

Traversal finishes in `awaiting_review`, **not an approved answer**. Candidate
text has `verification: source_identity_only`; exact quotation identity and
numeric checks do not establish semantic support or prove no obligations were
missed. Coverage gaps remain separate from prose. Validation revision
`source-values-v2` also compares supported, unambiguous calendar-date forms as
whole values; historical receipts without that field retain their original
literal-number decision. This is not general date interpretation or arithmetic
verification. Model/runtime changes require a new job rather than mixed results.

`document-synthesis-export-v1` adds GET
`/v1/document-analyses/synthesis/export?id=...&format=json|csv|markdown`. Exports
require finished traversal and current access to all sources. The complete
artifact (maximum 8 MiB) includes model identity, immutable source references,
unit/batch coverage, draft candidates, human review decisions, conditions,
exceptions and gaps.
CSV places each candidate and its quoted evidence in separate columns; exact
references remain in `metadata_json`. Formula-like display cells are protected.
Verify the response's identity, format and SHA-256 before saving. No partial
artifact is delivered on validation failure. Downloaded copies have independent
retention and cannot be recalled after revocation.

## Durable document comparisons

`document-analysis-export-v1` adds GET
`/v1/document-analyses/export?id=...&format=json|csv|markdown` for finished
comparisons. The response contains `analysis_id`, `format`, UTF-8 `content` and
its `sha256`. Verify identity, format and digest before saving. Exports include
all source references, units, gaps, unit-pair receipts and changed passages with
native cell metadata. They retain incomplete coverage; no model interpretation
is added. The artifact limit is 8 MiB with no partial/truncated export on failure.
One export is prepared at a time, with a 25-second request budget.

JSON contains ordered `{type,data}` records. CSV offers explicit evidence columns
and `metadata_json` preserving exact values; risky spreadsheet display cells have
an apostrophe prefix to prevent formula evaluation. Markdown renders source text
and metadata inside inert fences. Format field names are stable English contract
identifiers; source text is never translated. Current access to both pinned
sources is required. A content-free `analysis_export_prepared_FORMAT` event records
preparation, not proof of client delivery. Exported copies have independent
retention and cannot be recalled by source deletion or permission revocation.

`document-comparison-jobs-v1` advertises the deterministic comparison stage of
`/v1/document-analyses`. POST accepts `workflow: "comparison"`, a `request_key`
and two ordered sources with `document_id`, immutable extraction `revision` and
`original_sha256` (omit only for legacy text). A matching key returns the same
job; changed source identity conflicts. GET with `id` returns status, unit pairs,
accounted units and extraction gaps. Jobs are private to their authenticated owner
and require current read access to both collections; global administration is not
private-content authority.

`document-analysis-history-v1` additionally supports GET without `id`:
`/v1/document-analyses?offset=0&limit=20`. It returns `analyses` summaries and a
nullable `next_offset`. Bounds are 0–256 for offset and 1–20 for limit. Summaries
contain job identity, state, two ordered document IDs and timestamps, never text
or complete extraction plans. Inaccessible jobs are omitted; a page can therefore
be empty while still having a next cursor. Refresh after concurrent additions or
deletions. This read also recovers accepted jobs after an uncertain submission.

GET `/v1/document-analyses/results?id=...&step=0&offset=0&limit=100` reads a committed
unit-pair checkpoint. GET `/v1/document-analyses/source?id=...&step=0&change=0&side=before`
opens its exact source reference; `after` opens the other side. Text is bounded to
256 KiB with explicit truncation. Both routes validate references and current access.
Result pages now include optional `previews` aligned with their changes. Each side
contains at most 512 UTF-8 bytes from the start of its verified citation, an exact
span, SHA-256 and truncation flag. They are built from already validated source
bytes, not stored model output. Older clients may ignore the additive previews;
source opening still returns the full bounded citation.
POST `/cancel` or `/retry` beneath the resource accepts `{ "id": "..." }`.
Cancellation keeps checkpoints. Retry resumes interrupted work without replaying
committed unit pairs. Source deletion removes derived jobs/checkpoints; source
legal holds continue to apply. Backups remain a separate retention domain.

Results distinguish exact line additions/removals from native cell metadata
changes. Unique sheet names align cell addresses; other units are aligned by
kind/index and labelled positional. Renamed/ambiguous sheets remain unmatched.
No formula is executed and no policy significance is inferred. `complete` describes
retained-source traversal with no recorded gaps, not independent correctness or
visual understanding. Known extraction gaps produce `incomplete` even after all
units were visited. Summary/requirements workflows return 501 until implemented.
Limits: one worker, four active/queued jobs, 256 retained jobs per owner, 4,096
workspace-wide, 8 MiB per checkpoint, 64 MiB per job and 1 GiB of checkpoints.

## Compact Activity metadata

Services advertising `work-summary-v1` expose `GET /api/v2/work`. It returns
`items`, authorized root-job `counts` (attention/running/history/all),
`removable_count`, `has_more` and an optional `next_cursor`. Transcripts,
results, tool arguments and credentials are excluded. Counts are scoped to
the authenticated actor's permitted jobs, not all users or all conversations.

Use `bucket=attention|running|history|all`, `limit=1..100` (default 20),
optional `query` (bounded title search), and the returned opaque `cursor` for
the next page. `id` selects exact root-job metadata for an inspector. Counts
remain independent of the filter. Pages use creation time and identity for
stable ordering; they are live views, not immutable database snapshots.
Refresh from the first page after a change. Responses are not cached.

`deletable` and `protection` explain current cleanup eligibility. They do not
grant authority: existing job DELETE/control endpoints recheck state and
ownership. Children remain subordinate, including retained child records
whose parent history was removed. Unknown effects and unsettled execution
remain protected. Existing `/api/v2/jobs` clients remain compatible.

The UI collects a bounded, explicit selection for bulk review before deletion;
new arrivals are excluded after confirmation. Reviews over 5,000 records ask
for a narrower search. Partial failures remain selected for inspection/retry.

OffGrid exposes a local HTTP API at `http://127.0.0.1:11611`. The stable core
contract is [pkg/api/openapi.yaml](../../pkg/api/openapi.yaml) and is also
available from a running instance:

```bash
curl http://127.0.0.1:11611/openapi.yaml
```

The OpenAPI document is the source of truth for request and response fields.
This page explains the main workflows and persistence semantics.

## Files in saved Chat

Services advertising `session-files-v1` expose private conversation sources:

- `POST /v1/sessions/{name}/attachments`: multipart `file`, returning attachment metadata.
- `GET /v1/sessions/{name}/attachments`: source names, identities and extraction states.
- `POST /v1/sessions/{name}/attachments/{id}/prepare`: retry extraction of a retained original.
- `GET /v1/sessions/{name}/attachments/{id}/original`: authenticated, digest-verified download.
- `GET /v1/sessions/{name}/attachments/{id}/passage?revision=REV&start=N&end=N`: owner-scoped exact retained UTF-8 passage, pinned to the extraction revision. Bounds are exclusive at the end and limited to 256 KiB; invalid/stale sources return 422 and malformed parameters return 400. Responses are not cached. This verifies the source identity and bytes, not an answer's interpretation or page location.
- `DELETE /v1/sessions/{name}/attachments/{id}`: remove an unused source; history or active-work references return 409.

An accepted source is `uploaded`, `ready` or `failed`. Failed extraction returns
422 with `error` and the retained `attachment` when storage succeeded. Inspect
the inventory after a disconnected upload instead of blindly uploading again.
Source files are not automatically published to Knowledge or granted tool access.

For ordinary Chat, send `attachments: [{"id":"file-…","revision":"…"}]` with
`stream: true`, `durable: true` and a stable `request_id` to the existing generate
endpoint. Attachment identities participate in replay checks and appear on saved
user messages. Changing them under the same request ID returns a conflict.
Every admission rechecks ownership, original bytes and extraction revision.
Agent file context is not yet enabled; unsupported paths fail explicitly.

Limits are eight originals and 100 MiB per conversation, 50 MiB per file and
500 MiB per owner. Retained extraction admission is bounded to 32 MiB across
referenced sources. Each turn selects full text or exact excerpts within its
available context, with a 256 KiB candidate ceiling; model token admission can
impose a lower limit. Saved answers record the extraction revisions and ranges
used, and excerpt-based answers disclose limited coverage. Conversation history
and full source text are retained. Knowledge provides a separate reusable
retrieval library. PDF/OCR readiness remains subject to the parser limits.
Draft-chip removal does not delete a retained source. Explicit conversation
deletion removes its original and extracted attachment files; if cleanup fails,
the conversation remains for an explicit deletion retry. Backups are separate.

CLI service conversations use the same APIs:

```sh
offgrid session create research --model MODEL
offgrid session send research --file notes.pdf "Summarize the key points"
offgrid session attachments research
offgrid session chat research
# In chat: /attach PATH, /attachments, /remove-attachment N|all
# Recover an existing source: /use-attachment ID, /retry-attachment N
# Image commands: /image PATH, /images, /remove-image N|all

# Start directly with a file (saved automatically on the connected service):
offgrid run MODEL --file notes.txt --prompt "Summarize the key points"
# Omit --prompt for interactive file chat; --save names the new conversation.
offgrid run MODEL --file notes.txt --save research-files
```

File runs support the plain terminal and interactive TUI through the same
service contract. `--json` requires `--prompt`; recovery identifiers go to stderr.
`--load` selects an existing service conversation without replacing its history.
Ordinary `offgrid run` also accepts `/attach PATH` after conversation has begun.
It first copies completed text/image history atomically into a new authenticated
service conversation and displays its resume command. The original local history
is left intact. This requires `session-history-seed-v1`; older services fail
explicitly rather than discarding history. An unconfirmed upload blocks sending
until resolved or explicitly removed with `/remove-attachment all`.
Existing image input remains compatible, including images alongside files in
service conversations. After a disconnected upload, choose **Saved files** in
Chat or inspect `offgrid session attachments NAME` before uploading again.

`POST /v1/sessions` optionally accepts `history` on services advertising
`session-history-seed-v1`. Only user/assistant text and valid user images are
accepted: at most 1,024 messages, 8 MiB text and 12 MiB encoded images, within a
32 MiB request body. Ownership comes from authentication. Task IDs, source
references, tool results and system roles cannot be imported; creation does not
run inference. A conflicting name returns 409 without changing existing history.

## Images in saved Chat

Services advertising `session-images-v1` accept an optional `images` array on
`POST /v1/sessions/{name}/generate`, alongside the existing string `content`.
Each item has `name` (1–200 UTF-8 bytes) and `data_url` (PNG/JPEG base64 only).
Use `stream: true`, `durable: true` and a stable `request_id`. Text may be empty
when images are attached. Up to four images of 2 MiB decoded each are accepted,
with 8192-pixel edges and a 32-megapixel limit. Session image content is bounded
to 12 MiB encoded. Remote/file URLs, SVG, malformed pixels and agent image turns
are rejected before inference. A compatible installed local projector is required.

Images participate in durable request identity: identical retries retrieve saved
work; changing image bytes or names under the same ID conflicts. Accepted images
are stored in pending turns and completed user messages under existing session
ownership checks. Completion stores one copy in the user message. A compatible
vision model receives typed text/image history. A text-only model or text-agent
turn receives the original text and an explicit unavailable-image notice; saved
image bytes remain intact and become available again when vision is selected.
Historical images do not block unrelated text or tool work. New image submissions
still require vision support. Existing text-only clients remain compatible.
The generated OpenAPI contract defines the additive `SessionImage` fields.

`chat-image-orientation-v1` identifies still-image fidelity handling. PNG/JPEG
primary-image Exif orientation (all eight rotations/mirrors) is applied to an
inference-only lossless PNG projection; saved originals and request identities
remain byte-for-byte unchanged. The runtime token-count, normal completion,
streaming and single-step tool paths use the same projection. Images without an
orientation transform retain their original encoded bytes. Transformed images
are bounded to 16 MiB each and 32 MiB total image bytes per runtime request; an
excess fails before dispatch, without silently resizing or dropping images.
This is image transport fidelity, not OCR or visual-answer qualification.

Animated PNGs, multi-picture JPEGs, duplicate Exif payloads and invalid orientation
directories are rejected. A still frame in the correct orientation must be
exported explicitly and attached again; the service does not silently select one
animation frame. Older services without this capability must not be assumed to
honour image orientation. Colour-profile/HDR consistency and model vision accuracy
remain separately unqualified.
The shared web/desktop composer blocks an oriented draft or saved-image follow-up
when this capability is missing, retaining the draft and the original image.
For PNG Exif stored after pixel chunks, thumbnail and full-size browser views move
the unchanged metadata chunk before the pixels in a display-only copy. This
avoids Chromium ignoring late orientation metadata; no pixel stream is re-encoded
and that copy never replaces the saved upload or request identity.

## Saved-work search

`GET /api/v2/work/search?query=demo` returns at most 20 navigation metadata
results (`kind`, `id`, `title`, `updated_at`) plus the actual searched `scopes`
and `partial`. Queries require at least two characters and at most 256 UTF-8
bytes. Conversation-name access follows session ownership and `sessions:all`;
root task-request access follows existing Chat/profile/actor restrictions.
It does not search message bodies or artifacts and never initiates execution.

Requests have a two-second scan deadline. Conversation scanning additionally
stops after 4,096 directory entries or 32 MiB of reads, with a 4 MiB per-file
limit. Task scanning snapshots at most 4,096 records and performs matching
outside the runner lock. Corrupt, oversized, unavailable or omitted results make the response
partial; an empty partial response is not proof that no matching work exists.
Responses are `no-store`, do not expose transcripts or tool arguments, and
support ordinary request cancellation. The `work-search-v1` system capability
advertises this additive endpoint; older clients and routes are unchanged.

## Native execution workspaces (development)

`GET /api/v2/execution/workspaces` returns ready, already locally approved hosts
scoped to the authenticated actor and service workspace. It does not accept a
folder path or create authority. The catalog is empty without a trusted host
connection. Enrollment and desktop folder approval are explicitly enabled
development-preview capabilities; implementation/fixture evidence does not
qualify an installed platform or model workflow.

With `OFFGRID_ENABLE_EXECUTION_PREVIEW=true`, a matching native CLI/supervisor
can request a two-minute single-use ticket from authenticated
`POST /api/v2/execution/pairing` with `{}`. Local review precedes ticket creation;
the ticket itself cannot approve a folder. The host independently verifies the
worker digest/version and private grant/journal, then establishes protocol-v1
transport. User API credentials are not forwarded onto the host channel.
`POST /api/v2/execution/revoke` accepts `{reference: ...}` for an owned connection.
It revokes service authority, not earlier effects or proof of disconnected process
termination. Tickets, host credentials and grant files must stay private.

Services advertising `agent-response-profiles-v1` accept optional
`response_profile: "interactive" | "extended"` on `POST /api/v2/jobs`.
Interactive uses the configured Chat allocation bounded by the model limit;
extended uses the eligible model limit. Omission retains the legacy allocation.
The selection is persisted per job and participates in request idempotency;
it does not change service settings, external-agent context or existing jobs.
Session generation retains its existing `profile` field for this choice.

Tool-enabled `POST /api/v2/jobs` and agent session generation accept an optional
`execution: {host, session, grant, revision}` reference. The job and conversation
intent pin it, and it participates in submission idempotency. Older callers omit
it and retain their existing behavior. A reference is not a grant: unavailable,
cross-owner or changed grants are rejected before admission. Retrying already
accepted input retrieves the canonical job even after its host disconnects; it
does not dispatch again or renew authority.

Services advertising `execution-access-request-v1` also accept
`execution_request_version: 1` on tool-enabled jobs and agent turns. It makes
local access requestable, not granted. Conversation can complete without a host.
When a tool needs local access, the canonical root enters `waiting_for_input`
with `pending_input.kind: "workspace"` and mode `read`, `edit` or `trusted`.
The trusted client obtains local approval and posts
`{input_id, execution: {host, session, grant, revision}}` to
`POST /api/v2/jobs/{id}/input`. This endpoint accepts exactly one execution
reference or computer-session reference, never both. It independently validates
actor, service workspace, profile/task ceilings and the current pending call.
Duplicate attachment acknowledges the same root without replay; another folder
or host cannot replace an already attached execution scope during an upgrade.
Cancellation, unresolved effects and unsupported versions cannot acquire access.
Older clients/jobs keep their existing behavior. Remembered folder trust belongs
to the trusted local client and does not create service authority by itself.

Selected-workspace jobs use reviewed `workspace_*` tools, not the service's
`read_file`, `write_file` or `list_files`. Relative paths and cwd belong to the
selected host. Reads retain original bytes/revisions and include exact UTF-8 text
when the page is valid UTF-8; no line-number display prefix is added. Writes use
exclusive creation or an exact preimage revision and independent read-back.
Host loss or unknown effects must not trigger a service-file fallback or replay.

`AgentProfileSettings.execution` and per-turn `restrictions.execution` contain
`{read, write, processes}` ceilings. Omission inherits the separately selected
host grant; all-false disables host tools. Turn restrictions may not widen a
pinned profile. Discovery and dispatch independently apply profile/turn and
current host limits. No setting, profile revision or saved conversation creates
an execution grant. The admission-time `execution_workspace` remains an immutable
host snapshot, distinct from this effective policy and current readiness.
The reviewed process tools require a separately approved trusted-process grant.
Routine invocation grammar runs under that session; unknown commands require
the runner's exact per-call approval. The worker repeats policy checks. Tool
arguments cannot carry an approval flag. Process start returns a handle; bounded
output/wait tools retain actual exit codes, and completion requires terminal host
evidence. Stop remains uncertain if owned-tree termination is unconfirmed.
No public arbitrary-command HTTP endpoint or arbitrary-folder registration exists.

For uncertain host mutations, `can_recover_execution` indicates that the original
intent is retained for inspection. `POST /api/v2/jobs/{id}/recover-execution` takes
only `{}`. It may incorporate a conclusive authenticated receipt already saved in
the service or read it from the same ready, pinned host journal. It never claims,
dispatches, substitutes another host, resumes work or accepts a user-supplied
result. Missing/partial/dispatched evidence remains uncertain. A recovered result
moves the canonical job to interrupted for explicit review; it does not prove
overall success or the current file state after later manual edits.

The `/api/v2/execution/host/{enroll,poll,reply,heartbeat,revoke}` routes are private
native-supervisor transport, not ordinary client APIs. Exact routes accept only
their single-use ticket or host-specific credential, strict bounded JSON and
matching protocol/actor/workspace/grant envelopes. They expose no general user API
and never redeliver an operation after a lost response. The local protocol is
documented in [internal/execution](../../internal/execution/README.md).

These are source/API and isolated-fixture results, not installed-app, model or
cross-platform qualification. See the [execution evidence](../quality/evidence/native-agent-execution-2026-10-25.md).

## External integration assessments

The llama.cpp chat path accepts `response_format` with `text`, `json_object`, or
`json_schema` (a named `json_schema.schema` object, at most 64 KiB, local references
only). Constraints are forwarded to the runtime, not dropped. Constrained formats
cannot currently be combined with tools, and native text providers reject them
before generation until qualified. Text-completion endpoints still reject this
chat-only control. A format constraint is not proof of factual correctness; a
truncated response is not a completed structured result.

Unchanged validated schemas retain their submitted property order when forwarded
to grammar-based runtimes, including exact numeric constants. Duplicate object
keys and malformed Unicode are rejected. In-process schema edits supersede any
retained wire representation; no stale schema is forwarded after an edit.

Non-streaming model loads that cannot fit their requested context return HTTP 503 with
`insufficient_runtime_capacity`; they do not silently shrink context or change
the saved external-agent configuration. Battery percentage and transient pressure
do not change the planned catalog context. Load-time memory checks and runtime
confirmation remain separate from service-only readiness inspection.

Session Chat also preserves an optional `error_code` in terminal SSE error events
and saved `SessionTurn` snapshots, including `insufficient_runtime_capacity`.
Clients can use this code for recovery copy across reloads; unknown or absent
codes retain the supplied diagnostic. A terminal error is not a saved answer.
Reading the turn or reopening model selection never resubmits inference. Zero
estimated context capacity means the model plus reserves cannot fit the measured
memory budget, not that the machine has zero physical RAM.

Accepted streamed chat emits a standard assistant-role chunk before waiting for
the inference runtime. This is acceptance, not generated text or task completion.
SSE comments contain request-local phase/elapsed metadata (`waiting_for_runtime`,
`loading_model`, `waiting_for_output`, `receiving_output` where observed); consumers
may ignore them. No token counts or prefill percentages are inferred. Tool
decisions remain buffered until complete validation. Streaming requests have a
15-minute service budget, including admission/loading; earlier client deadlines
still apply. Keep-alives do not reset that budget.

Authentication/input/selection failures precede stream startup. Once started,
operational failures use the SSE `error` envelope and never `[DONE]` or a fabricated
successful finish. Clients must handle both HTTP errors and SSE errors, including
`insufficient_runtime_capacity` and `inference_queue_full`. Non-streaming chat
cancellation uses `request_cancelled` (499), and deadline expiration uses
`inference_timeout` (504), rather than claiming a model-switch failure. These
outcomes do not authorize automatic replay of external-agent tool effects.

`GET /v1/integrations` and `GET /v1/integrations/{id}/setup` use registry-defined
integration IDs. Existing `ready`, `status`, model and context fields remain.
Additive `contract_revision`, `checks`, `readiness_scope: "service_model"`,
`host_state: "not_inspected"` and `workflow_state: "unverified"` make the boundary
explicit: this service cannot certify an external CLI installation or a tool
workflow. Requests use normal service authentication; generated snippets never
contain the caller's credential. Host `configure/status/test/run` commands use
these APIs, not a separate inference executor. See the
[external agent guide](../guides/external-agents.md).

## Task-wide desktop access

Computer sessions accept one tool call per model turn. A multi-call response
is rejected in full with `computer_multiple_tool_calls`, `effects: "none"` and
paired tool feedback before any call is queued, authorized or dispatched. The
model can correct its next response within the shared three-repair budget;
exhaustion interrupts the saved task rather than permanently failing it. A
successful single call clears the sequencing repair only when it completes the
first rejected dependency; unrelated catalog, plan and history reads do not
reset its budget. Outstanding access, read-back and edit checks remain. Prose
alone cannot resolve the repair. Earlier
actions are not replayed; persisted legacy batches and uncertain actions remain
blocked. Ordinary non-computer tool batching is unchanged.

A missing initial target observation produces a durable
`computer_observation_required` rejection before dispatch, rather than a terminal
task failure. Its activity record includes the proposed tool identity, reason and
operation-local `effects: "none"`, but not rejected arguments or assistant prose.
The runner provides bounded corrective feedback using the existing shared repair
budget and charges each attempt to task iterations. Observation alone does not
complete the rejected operation; unrelated reads and a claimed final answer cannot
erase it. Exhaustion pauses the same saved task. Failed persistence stops recovery;
uncertain dispatched input still requires reconciliation, not another attempt.

The service-owned `task_save_artifact` capability does not require a desktop
observation or native-document expectation merely because desktop access is
attached. Its owner/profile, format, authorization and independent storage
read-back checks still apply. Artifact-only work with verified service receipts
needs no invented native check; an artifact cannot satisfy an outstanding native
expectation, unfinished plan or earlier application action. This does not grant
host filesystem access or certify the factual accuracy of artifact content.

Artifact arguments advertise format-specific filenames (`text` → `.txt`,
`markdown` → `.md`, `json` → `.json`, `csv` → `.csv`) and nonempty content.
The service still enforces UTF-8 byte limits (120 filename bytes, 131072 content
bytes), safe basenames, JSON/CSV parsing and prohibited CSV formulas. A rejected
argument reports a specific field-level reason without echoing private content.
`invalid_task_artifact` is eligible for bounded correction only before dispatch;
it saves no artifact. Unrelated reads and a final prose claim cannot clear this
repair. A storage failure after dispatch is not eligible for automatic retry.

Runtime rejection of the generated tool grammar interrupts the saved job with
`invalid_tool_grammar`, not a model-decision repair loop. Its fixed diagnostic
exposes no raw schema or private runtime response. Earlier work remains saved;
unknown effects still take precedence and require reconciliation. Refresh does
not replay work. Resume is explicit after the service/runtime fault is corrected.

A model-requested computer access operation must inspect its current target
before artifact saving is offered. Persisted proposals pass the same check at
authorization (`task_artifact_work_pending`). Artifact-only completion cannot
erase this pending inspection. This does not apply merely because a desktop
grant is preattached; an explicit subsequent user correction can supersede the
old proposed operation without erasing earlier effects. Target inspection and
storage receipts are necessary mechanical checks, not proof that research is
complete or that cited sources substantiate every claim.

Governed internal tool requests explicitly select a private schema-constrained
single-step envelope. Public `parallel_tool_calls: false` controls cardinality;
it does not select that private protocol. The governed adapter normalizes one complete,
validated response into the existing tool-call contract. Partial JSON, duplicate
keys, unknown tools, truncated generations and incomplete streams cannot
dispatch input. Counting and generation use the same wire messages and schemas.
For this owned envelope, the pinned runtime's regex-to-grammar conversion does
not preserve JSON string boundaries. The generation-only schema therefore uses
JSON-aware string rules instead of `pattern`; the original catalog, schema
identity and prompt constraints are unchanged. Both completion and SSE decisions
must still pass the original argument schema, including every pattern, before
being emitted as completed tool calls. This does not alter external native-tool
requests or public user-supplied `response_format` schemas.
The changing catalog stays near the current exchange to preserve the cached
instruction/history prefix. Tool-enabled terminal text is delivered after this
envelope finishes; ordinary text-only Chat retains token streaming.
Completion and SSE projections preserve one unique call ID generated only after
clean envelope validation. Native compatibility checks use the same transport
and stage-relevant tools; a synthetic preflight pass is not native workflow
qualification. Failed checks retain their service-authored reason.

External tool requests retain the model's native template, tools and history,
including sequential requests. Answer text streams normally; tool fragments and
successful finish events are withheld until the complete response passes identity,
schema, cardinality and terminal validation. This is not a prose-to-tool fallback. Tool-enabled agent
responses from either transport pass a shared complete-decision gate before
dispatch. It checks terminal metadata, offered tool identity, unambiguous JSON
and the offered argument schema using local references only. It never downloads
schema references or logs rejected argument values. Invalid decisions produce
bounded, persisted pre-effect feedback and consume task iterations; repeated
failures pause the saved task. Operational/provider errors and persistence
failures do not acquire this retry classification. Existing complete computer
batch rejection still uses the runner's paired-feedback recovery path.
Earlier effects, permissions and unresolved outcome checks are unchanged.

Concurrent identical synthetic tool checks share only their in-flight work.
Cancelling one caller does not cancel remaining observers; cancellation of the
last observer cancels the shared check. Completed results are not cached, and
later tasks check the current runtime again. Sharing this synthetic fixture does
not share user prompts, grant access or dispatch computer tools. Separate vision
checks keep their own lifecycle.

Model-check responses optionally include `timings.admission_ms` (queue/model
readiness) and `timings.probe_ms` (runtime metadata plus synthetic generation).
These measure the shared tool check, not one observer's waiting time or the
separate vision check. Completed operational failures retain these timings in
the error envelope; a caller cancelled before completion has no completed timing
measurement. The probe deadline starts after admission. Busy/cancelled checks are
operational failures, not proof that a model is incompatible.

Desktop model discovery follows recorded progress: a catalog precedes launch,
readiness precedes target operations, document inventory precedes creation,
and independent read-back precedes document edits. Check schemas
include only observed references and supported operations. These projections
are planning aids, not grants: service and host validation remain authoritative.
Unchanged plans are not offered repeatedly without intervening action progress.
Model history retrieval lists only unread omitted/archived pages. Document text
paging starts without a guessed page reference; continuations require the exact
returned snapshot, revision and next offset. A complete read is not offered for
repeated paging; fresh inventory permits another independent read. Duplicate
content/edit declarations for the same snapshot are not advertised again.
Unchanged content checks are reused across fresh snapshots. After dispatched
document input, fresh inventory and independent read-back take priority over
further native planning. After a verified document stage, another creation/edit
requires saved plan advancement; MCP tools remain composed throughout.
Canonical APIs, saved history, grants and dispatch checks are unchanged.

Native read failures carry operation-local `effects: "none"`, not a claim that
the whole task made no changes. `computer_target_not_selected` and
`computer_application_not_ready` permit bounded read recovery under the same
valid grant; `computer_document_changed` requires fresh observation. Missing
selection does not revoke authority, while `computer_scope_violation` still
does. Recovery shares the persisted three-proposal-repair budget. Catalog reads
and negative readiness checks cannot reset it; exhaustion interrupts the same
task and requires explicit continuation. An earlier dispatched launch or input
is never repeated by this recovery. Old uncertain records are not rewritten.
If a launch proposal was rejected before dispatch, recovery explicitly permits
the first authorized launch; it does not invent an earlier launch to prohibit it.
Descriptors for reviewed native tools include `revision: "native-effects-v1"`;
changed or absent revisions do not reuse a pending approval.

Task snapshots support an optional `workflow` persistence record (versions 1 and 2).
It holds bounded outcome expectations, their instruction digest and revision,
caller/model provenance, and service-authored check assessments. The checkpoint
retains the completion-repair budget across restart. These records share the
task snapshot/event transaction: failed writes cannot publish verified results.
Older records remain absent, preserving their saved status and result without
retrospective certification. Unknown versions are retained losslessly for
inspection but refused for execution. Downgrading while versioned work is active
is unsupported; stop work first and never replay grants from a backup.
Optional fields omitted by callers do not change existing request identities.

Owner-scoped job GET, snapshot events, export and legacy run projections expose
this record additively as `verification`; existing `status`, run IDs and outputs
retain their meaning. Activity metadata includes only `verification_state`, not
private control text. Version 1 contains `revision`, `instruction_id`,
`instruction_sha256`, `state`, `checks`, and prior revision `history`.
Check states are `pending`, `verified`, or `unavailable`; overall states are
`pending`, `partial`, `unverified`, or `checks_passed`. Unknown versions must be
displayed as unavailable, never as verified. Absence is a legacy record, not a
success claim.

Version 2 adds document-aware persistence and verification. New task-first jobs
select this contract; saved v1 tasks are not upgraded. Document tools additionally
require an actor-owned host session negotiating `native_documents:1`. V2 alone
does not enable native document input or change a legacy control-edit tool.
Legacy records without a workflow retain version-0 behavior, v1 readers/writers
remain supported, and unknown versions remain opaque and non-executable. V1
records reject v2 fields even when null or inside historical revisions.

New jobs additionally pin the service-owned `native_action_contract_version:1`
in their configuration. For this contract, a validated typed application launch,
document creation/edit, or control text/checkbox edit supplies the mechanical
predicate. The runner binds and persists it with the pending invocation **before**
authorization or dispatch; the model does not need a separate `task_expectations`
call to unlock that action. This is not inferred permission, automatic execution,
or proof that the typed action satisfies the entire user request. Existing caller
checks remain immutable. Saved jobs without this flag keep their explicit-check
behavior; unknown action-contract versions cannot execute.

`OutcomeCheck.action_derived_call_id` and `AgentStep.call_id` are optional,
service-authored identities. A derived check is assessed from the matching
successful invocation and a later independent read, never from a saved success
flag, input echo or earlier read. Once verified, it records a historical action
milestone: later navigation does not require a search field to retain its old
query or a new document to remain blank. Explicit checks retain their existing
current-state semantics. Pending or uncertain actions are not historical proof,
and further input must wait for the required action read-back.

The new contract also persists bounded semantic read-progress accounting. Fresh
observation IDs/timestamps and metadata changes are not progress. Three unchanged
reads produce corrective feedback; five pause with `computer_no_progress`.
Changed target/content/evidence or an applied user correction establish progress.
This consumes the original iteration budget and never forces or repeats input.
An explicitly configured budget may still be too small for a multi-stage workflow;
the runner does not silently expand it.

A trusted `computer_documents` unsupported-capability response is a nonterminal,
no-effects result (`status:unavailable`, `capability:native_documents`,
`supported:false`, `code:computer_document_unavailable`, `effects:none`). It
permits fresh inspection of controls on that same target, not blind input or a
permission bypass. Incomplete, stale, revoked or uncertain results do not qualify.
Changed application/process/surface identity invalidates this fallback evidence.

The v2 predicates are `document_blank`, `document_text_equals` and
`document_edit_matches`. Blankness declarations name an observed creation
`command`, never a guessed future document. Text predicates name observed
`document` and `snapshot` references; edit matching also names an explicit
`edit_mode` (`insert_text`, `replace_selection`, or `replace_value`) and the
requested text, up to 16,000 UTF-8 bytes. These are declarations, not authority.

The service-authored `binding.document` pins document ID, generation, container,
editor, revision and snapshot beneath the existing session/full-target digest.
Creation and edit checks additionally bind one action ID and operation. Edit
evidence includes the host-prepared preimage and expected-result SHA-256 digests;
these are computed from exact bytes, not accepted from model arguments.

Canonical successful action results and a later independent native read-back
are both required for creation/edit verification. Read-back carries its own
snapshot, full document binding, completeness, composition state, byte length
and exact text digest. An input echo, truncated text, another tab with identical
content, a replaced generation, stale revision or uncertain mutation cannot
verify that action. For legacy and explicit checks, contradictory observations clear the check. Once independently
verified, a creation/edit milestone may survive a later verified edit to the same
document: the later action must match the earlier read's document generation,
editor, revision, snapshot and preimage digest, and have its own independent
read-back. The complete evidence chain is retained. An unknown input, changed
tab, unmatched preimage or missing initial blankness read cannot extend it.
An independently verified exact-text checkpoint can survive valid reads or
edits of a different document on the same target. Affected-document input,
target replacement and unknown or uncertain dispatch remain conservative.
`document_text_equals` proves only the observed text, not who changed it or a
particular action's completion. Evidence contains no full private preimage;
this does not make saved task instructions or declared text non-sensitive.

The v2 pre-dispatch guard requires a `document_blank` check for the exact
observed creation command, or a `document_edit_matches` check for the current
document/snapshot, explicit edit mode and requested text. An application-only
or `document_text_equals` check cannot authorize an edit. Canonical successful
host results bind the actual created document and one action identity; independent
read-back is still required afterward. Old, already-dispatched or foreign-session
bindings cannot cover another input. Declarations are staged atomically: a
malformed item cannot partially bind other checks. The guard reuses the existing
three-repair budget; metadata cannot turn partial/uncertain input into a retry.

OpenAPI describes `OutcomeDocumentBinding`, `OutcomeBinding`, `NativeReadFailure`
and `NativeApplicationReadiness`. `AgentStep.tool_result` stays a string for
compatibility; trusted read failures contain the documented JSON inside it.
CLI/Python projections retain v2 and unknown-version results without interpreting
them as success. Public submission still requires a supported negotiated task
contract; exposing response types does not enable an absent native provider.
The public Python client in `sdk/python` uses this same authenticated HTTP
contract; the separate `runtimes/python` service workers are not an SDK API.

A locally qualified MLX or Transformers text model can also be pinned to a
text-only agent profile and run through the canonical job path. Such a job has
no tools, collaborators, or computer access; selecting a tool-enabled profile
requires a separately qualified tool-calling model. Native models are not
enabled by merely importing their files, and a stale or absent runtime never
falls back silently to llama.cpp.

`POST /api/v2/jobs` accepts optional `expectations` (at most 12) with stable ID,
title, kind and predicate-specific arguments. Their provenance is
`caller_explicit`; `task_expectations` declarations are `model_proposed`.
The model cannot submit bindings, provenance or successful assessments. These
records activate only on new task-first native workflows and grant no access.

For legacy jobs and explicit additional checks, `task_expectations` accepts staged additive declarations: `application_open`
requires an `application_id` from discovery; control checks require an observed
`target_id`, `element`, and `text` or `checked`. Invalid declarations return
`invalid_task_expectations` with field-specific feedback and no dispatch. These
failures consume the existing proposal-repair budget, including across read-only
discovery and persistence. A corrected, validated declaration resolves that
repair; unrelated authorization failures are not cleared. Arguments remain in
owner-scoped task history, not general logs. Older saved system prompts receive
the same staged guidance through the versioned workflow context.

For version-1 native workflows, `computer_replace_text` and
`computer_set_checked` also require a matching declared control check before
host preparation or dispatch, including automatically or exactly approved edits.
The check must match the proposed value, current session, full target identity
and host-issued control identity. An application-only check is insufficient.
Missing checks return `workflow_control_expectation_required` with corrective
guidance. Reads and unrelated declarations do not reset its persisted repair
budget. A validated matching declaration or successfully guarded edit resolves
the repair; it does not establish successful read-back. Older hosts can bind an
edit to its exact current observation/control but still cannot claim
cross-observation verification. Legacy version-0 tasks keep their original path.

The native tools `computer_find_controls` and `computer_inspect_control` query
only the current task's latest canonical observation. They check live ownership,
session and target on authorization and execution, resolve exact short aliases,
and make no companion calls. Stale capture age is explicit; querying never
refreshes input authority. See [bounded discovery](../../apps/computer/README.md#workflow-evidence-and-bounded-discovery)
for filters, byte limits and pagination. A revoked session cannot use discovery;
separately authorized task history retains its existing read-only semantics.

`POST /api/v2/jobs` accepts `computer_scope: "desktop"` with a saved
`computer_approval_mode`. Admission atomically returns `waiting_for_input` and
`pending_input.mode: "desktop"` before model/tool dispatch. Omitting scope keeps
legacy behavior and request hashes; `selected_window` is explicitly narrower.

The trusted desktop requests `/api/v2/computer/pairing` with
`protocol_version: 3`, `run_id`, and `input_id`. These must identify the actor's
current saved access request. Pairing returns one short-lived enrollment code;
it does not authorize execution. The private companion pairs, obtains local
consent, activates its exact token, then the client resolves the existing
`/api/v2/jobs/{id}/input`. Retrying resolution does not duplicate work.
Session snapshots distinguish `awaiting_consent` from `in_use` and include the
immutable desktop authority and pending-input identity. Never log enrollment
codes, bearer tokens, or raw observations. Ending the task revokes its grant.

In the matching Windows desktop, explicit session Full access may already be
enabled before job submission. This is a host-memory permission, not a server
preference or an API bearer grant. Each task still requires the held job,
actor/workspace-bound enrollment, host activation and idempotent input resolution
above. Task completion releases its grant while session permission remains until
local revocation or desktop-session/identity loss. REST callers cannot set a
`consent: true` flag to bypass the host. There is no persisted session-consent API.
The current desktop menu combines policy selection and explicit host consent
in one Full task access choice; its checked state reflects host permission,
not the saved proposed policy. This does not change the REST authorization boundary.

Desktop model calls cap generation at 1,024 tokens to retain observation/tool
headroom. Completed call/result exchanges may be durably archived, but the latest
exchange and user instructions are retained; `task_history` retrieves exact older
evidence. A context-limit error does not roll back earlier dispatches or authorize
replaying them. Inspect recorded actions before starting another task.

Desktop native observations use a bounded model view (up to 24 controls and
4,000 encoded row bytes), prioritizing writable controls and marking shortened
names/text and omitted rows. Saved steps and checkpoints retain the original JSON.
`task_history` accepts `step:N` references from observation details and returns
UTF-8-safe pages of at most 1,024 bytes with `next_offset`. Reading saved evidence
does not refresh host authority. Task-local short application/control references
resolve to canonical IDs before proposal persistence and authorization; MCP
arguments and entered text are never rewritten. Legacy selected-window projections
remain lossless. The selected runtime's
optional input-token-count operation measures the complete model request, including
tool schemas and template options, under an inference lifecycle lease without
generation. Older runtimes returning unsupported keep conservative content-byte
accounting (not double-escaped HTTP JSON); other counting failures stop safely.
Transient browser images do not use this text-only measurement. Output headroom
and the allocated runtime window remain enforced. Archive references `archive:1`
through `archive:N` are stable task-local aliases; existing digest references
remain valid. Listing every digest in each prompt is unnecessary.

Protocol-v3 Windows structured-control preparation/readback can freshly re-observe
an expired retained view. It continues only when the complete view, runtime/state
digest and exact target are unchanged, with a new capture identity/time. Changed,
incomplete or foreign observations require new model observation; neither an
expired approval nor a dispatched action is retried. V2 and other drivers retain
their existing freshness checks.

The archive index follows stable system instructions rather than rewriting their
prefix. Application launch evidence is reconstructed from durable steps, including
after archival/restart. Reopening an unverified launched application returns
`computer_application_verification_required` before dispatch and enters the bounded
proposal-repair loop. `computer_verify_application` must establish matching
readiness; catalog discovery alone does not clear the repair. Discovery refreshes
the host's OS-registered installed-app catalog, preserving IDs only for unchanged
executables. A newly installed or replaced executable gets a fresh ID; old prepared
launches cannot authorize its replacement.
Verified application state also survives archival; `computer_application_already_ready`
rejects redundant launch proposals before dispatch. Continue the unfinished outcome
or inspect/focus the application's surface. Application readiness is not proof of
a search, saved file or external submission.

The companion-only `activate` and `revoke` routes under
`/api/v2/computer/companion/` require the enrolled bearer token, reject browser
origins, and are not general user APIs. Existing protocol-1/2 transports remain
limited; no automatic desktop downgrade is allowed. See the generated OpenAPI
contract and [host protocol reference](../../apps/computer/README.md).

## Model packages (development contract)

`POST /api/v2/models/import/gguf?filename=NAME.gguf&size=BYTES` accepts an explicit
offline single-file upload with `Content-Type: application/octet-stream`, when
`gguf-offline-import-v1` is advertised. Model-management authorization is checked
before reading the body. Limits are 1 MiB–32 GiB and a 30-minute transfer deadline.
Unsafe paths, projectors, split metadata/shard names and mismatched lengths are
rejected. Atomic no-replace publication preserves existing filenames and models;
the response includes model ID, filename, size, SHA256 and `inventory_refreshed`.
A false refresh flag means storage succeeded and inventory should be inspected,
not that the upload should be repeated. `409` preserves an existing model; `503`
may indicate storage failure or another active import. Installation and bounded
header checks are not runtime qualification. No model is loaded or selected and
no network model acquisition occurs. Inspect inventory after a lost response.

The shared catalog/inventory types distinguish `legacy_file` and `package`
installation targets and four capability categories (`language`, `embeddings`,
`speech_recognition`, `speech_generation`). Each variant carries provenance and
independent readiness fields. This is not a change to the existing v1 model IDs
or chat/embedding projections.

| Resource | Behavior |
| --- | --- |
| `GET /api/v2/models?category=...` | Typed installed inventory with independent readiness |
| `GET /api/v2/models/catalog?category=...` | Shared curated variants |
| `GET /api/v2/models/catalog?category=...&source=huggingface&q=...` | Explicit public repository metadata search |
| `GET /api/v2/models/discover?repository=owner/repo` | Complete variants bound to an immutable commit |
| `POST /api/v2/models/resolve` | `{catalog_id}` or `{repository,revision,variant,architecture}`; actor-bound preview, licenses and space preflight |
| `POST /api/v2/models/operations` | Install with `{action:"install",request_id,resolution_id}`, or repair with `{action:"repair",request_id,source_operation_id}` |
| `GET /api/v2/models/operations[/{id}]` | Actor-scoped durable progress; administrators can inspect all |
| `POST /api/v2/models/operations/{id}/{cancel,resume,discard}` | Explicit lifecycle controls; discard requires settled work |

GET requires model-read permission; POST requires model-management permission.
Previews expire after ten minutes and do not start transfers. Acceptance is `202`
only after source/actor/request/checkpoints are persisted. Retry the same request
ID and payload after a lost acknowledgment; changed source returns `409
request_conflict`. A new unexpired actor-owned preview of the identical immutable
manifest/source also deduplicates. This never replays a completed download.
An operation is a package target; legacy v1 file transfers retain their original
projection in the same versioned download store. Do not fabricate package filenames.

States: `queued`, `downloading`, `verifying`, `activating`, `complete`, `cancelling`,
`cancelled`, `failed`, `interrupted`. `bytes_done` is not installation readiness.
`retained_bytes` includes staged artifact and recovery-copy bytes, excludes small
control metadata and may exceed transfer size during repair. Requests and snapshots
carry safe errors (`resolution_expired`, `package_in_use`, `source_conflict`,
`source_identity_mismatch`, `insufficient_space`, etc.). Restart reconciles durable
local publication receipts but never resumes network transfers. See
[storage recovery](../advanced/workspace-recovery.md#model-download-recovery).

`GET /api/v2/models/packages` lists managed speech packages without changing the
legacy `/v1/models` chat/embedding projection. It requires model-read permission.
The `installed`, `integrity`, `runtime_compatible`, `smoke_tested`, and `qualified`
fields are independent. Currently package storage does not certify speech runtime
compatibility or qualification. `verified_at` records a past byte check, not a
guarantee against later local modification; runtime leases always reverify.

Model-management permission is required for these mutations:

- `POST /api/v2/models/packages`: streamed multipart import. First send `manifest`,
  then artifact parts in manifest order with each exact relative artifact path as
  its **form name**. Extra parts are rejected before activation. The response is
  `201` after activation, not `202` acceptance of an asynchronous job.
- `POST /api/v2/models/packages/{id}/{revision}/verify`: recheck all declared data.
- `POST /api/v2/models/packages/{id}/{revision}/remove`: remove only that managed
  revision; an active lease returns `409 package_in_use`.

Imports are bounded to 32 GiB of model artifacts plus limited multipart metadata;
ordinary endpoints retain their existing 64 MiB request limit. Failed imports do
not activate partial models. Local inputs remain untouched. The manifest/layout
rules and outstanding program work are in the [model guide](../guides/models.md).
Folder import is synchronous; repository acquisition uses the durable operations
above. Verified portable speech/runtime offline-export packs remain a later stage.

### Native application readiness

Services advertising `conversation-computer-policy-v1` accept
`restrictions.computer_scope` and `restrictions.computer_approval_mode` as
a pair on canonical conversation preferences. The scopes are `selected_window`
and `desktop`. The approval modes are `ask_every_time`, `scoped_changes` and
`full_task`. Omitting the pair in a later preference update retains the saved
choice. A foreground decision holds no computer grant. Work admitted from
that decision must obtain a matching local session before native execution.

`computer_verify_application` performs a bounded read (maximum ten seconds), not
another activation. Its response keeps `verified`, `check: "application_open"`
and the opaque `application_id`, and adds `readiness`: `ready`, `starting`,
`surface_unavailable`, `surface_ambiguous`, `unsupported_identity`, or `observation_unavailable`.
Multiple matching windows return `surface_ambiguous` when no current window
has already been selected and revalidated. In a conversation with a verified
document, `computer_windows` can include `previous_document_window_id` when
exactly one current surface matches the earlier host identity. This is a fresh
focus address. The document must still pass inventory, revision and read-back
checks before editing.
Only a verified result includes `target` and `view`; a failed check omits them
rather than serializing zero-value identities. Cancellation and revoked authority
remain errors. Older responses without `readiness` are still accepted.

The durable runner records a negative check as an operation-local `effects:none`
failure with its readiness reason. Recoverable checks share the existing bounded
repair limit; unsupported identity requires explicit intervention. Neither case
replays earlier launches or satisfies a document/text outcome. Package paths,
AUMIDs and activation arguments are host-only data, not model-controlled inputs.

### Native document contract (implementation in progress)

The shared `native_documents:1` types define document/tab identity separately
from a window and its editor. A binding pins `target`, `document`, `generation`,
`container`, `editor`, `observation` and `revision`. Display titles and tab order
are not identities. Replacing a document invalidates its generation even when an
application reuses the editor. Inventory carries `complete`; missing evidence
cannot establish an empty document or permit creation. Supported read, selection,
insertion, selection-replacement and whole-value operations are separate flags.

Snapshots distinguish complete text, selection, and `stable | active | unknown`
composition. Editing requires complete text and stable composition. Model-facing
ranges are half-open Unicode scalar offsets over the exact snapshot; native
UTF-16/UTF-8 conversions reject split graphemes, surrogate pairs and CRLF. Text is
not trimmed or normalized. Limits are 16,000 UTF-8 input bytes, 64 KiB per complete
host snapshot and 4 KiB per transport page; these are rejection limits, not silent
truncation. The shared host pager returns `snapshot`, `binding`, scalar `start`
and `end`, `total_scalars`, `text`, `source_complete`, and an optional `next`
offset. Each page rechecks a fresh provider snapshot against the pinned document
and exact content revision. A changed document/revision fails; it cannot mix old
and new text. A grapheme larger than one page is unsupported, never split.

Shared host preparation distinguishes `select_text`, `insert_text`,
`replace_selection`, and `replace_value`. Selection accepts only a range;
the other modes accept only text. Insertion requires a collapsed caret;
selection replacement requires a nonempty selection. The host computes the
expected result from its complete preimage, preserving the prefix and suffix.
It rejects an oversized result, changed selection/content/identity/capabilities,
or unstable composition. Preparations own copies of their inputs; fresh
observations may revalidate them but cannot extend their authority. These are
host-internal contracts, not additional public dispatch endpoints.

The private version-2/version-3 worker transport now carries document inventory,
revision-bound read pages, and typed preparations through the existing supervisor
and dispatch journal. A page request contains only `snapshot`, `revision`, and
scalar `start`; the host performs a fresh read before returning it. A new
preparation can revalidate an unchanged document after model latency, but cannot
renew an expired approval or reuse an old dispatched action. Changed text,
selection, composition, document sets or capabilities invalidate it. Input is
attempted once; partial input, a lost result, or invalid result evidence cannot
trigger fallback typing. Journal recovery validates the stored document identity
and action evidence before acknowledging a completed result.

The Windows backend uses numeric UI Automation roles, SelectionItem's
selection container, and child-pane/ControllerFor relationships. It does not
associate a tab with an editor by title, order or matching text. Complete
inventory and text are rechecked before input. Unsupported relationships,
indeterminate composition, or missing editable attributes remain unavailable.
It now negotiates `native_documents:1`. A package-revision-bound Notepad profile
adds observed WinUI creation semantics; its exact version and unverified native
status are listed in the [computer guide](../guides/computer-tasks.md).

AX and AT-SPI adapters also implement the negotiated document interface, retaining
native object identities rather than matching titles. They expose operations
only when the current surface provides their required evidence. AX writes require
settable attributes and explicit marked-text state. AT-SPI currently reports
unknown composition, so document input remains unavailable even where a complete
read succeeds. Their reviewed creation profiles and browser blank-tab profiles
are not implemented. macOS compilation and native operation checks remain
unverified; Linux Xvfb read/fixture tests are not Wayland qualification.

The service routes negotiated document tools through the same capability broker,
host preparation, durable journal and result assessment as other computer tools.
Schemas follow the current observed stage and preserve authorized MCP tools.
Both discovery and dispatch check the negotiated feature. Unnegotiated/foreign
sessions cannot enqueue document commands. Complete document requests allow the
16,000-byte input even when JSON escaping expands its wire representation; old
control requests retain their existing bound.

| Tool | Arguments beyond the current `observation_id` | Availability |
|---|---|---|
| `computer_documents` | No arguments, including no observation ID | Negotiated host; read only |
| `computer_create_document` | `command` | An observed reviewed creation command and declared blankness check |
| `computer_select_document` | `document` | Observed selectable document |
| `computer_read_text` | `document`; optional `page` with `snapshot`, `revision`, `start` | Active readable document |
| `computer_select_text` | `document`, `snapshot`, `start`, `end` | Complete read and supported selection |
| `computer_insert_text` | `document`, `snapshot`, `text` | Supported operation and collapsed caret |
| `computer_replace_selection` | `document`, `snapshot`, `text` | Supported operation and nonempty selection |
| `computer_replace_text` (document form) | `document`, `snapshot`, `text` | Explicit whole-value support |

Unknown/duplicate fields, nulls, invalid Unicode and invalid ranges are rejected.
`computer_document_unavailable`, `computer_document_incomplete`,
`computer_document_range_invalid` and `computer_document_composition_unstable`
have actionable pre-dispatch/read errors; a failure after input remains uncertain.
Only actual mutating document operations consume the action budget.

The legacy `computer_replace_text` control form keeps its meaning outside a
document stage. A fresh generic observation returns to that control catalog;
the model is never offered both argument shapes together. These service paths
do not qualify UIA/AX/AT-SPI providers, and an application launch cannot verify a
new document. Installed document workflows remain unavailable until their host
provider and reviewed application profile are implemented and tested.

## Health and readiness

```bash
curl http://127.0.0.1:11611/health
curl http://127.0.0.1:11611/ready
```

`/health` confirms the process is alive. Readiness additionally reflects
whether required runtime components can accept work. Kubernetes-style
`/livez` and `/readyz` aliases are available.

## Authentication

Loopback quick start is unauthenticated. Set `OFFGRID_REQUIRE_AUTH=true` for a
network deployment. Browser login uses an HTTP-only session cookie; API clients
can use a bearer API key:

```bash
curl -H "Authorization: Bearer og_YOUR_API_KEY" \
  http://127.0.0.1:11611/v1/models
```

Authentication does not replace network controls. Bind to a trusted interface,
use TLS at a reverse proxy, and grant only the permissions a client needs.

## Models

Administrator endpoint review is separate from model-file maintenance:

- `GET /api/v2/inference-endpoints` returns configured/installed status, exact
  configuration pins, current policy revision and credential availability only.
- `POST /api/v2/inference-endpoints/review` accepts `id`, `revision`, `config_pin`,
  `policy_revision` and `enabled`. It enables or disables an already provisioned
  identity; it cannot create destinations or expand owner-file actor grants.
- `POST /api/v2/inference-endpoints/probe` accepts the same identity/revisions
  without `enabled` and checks metadata through the shared scheduler. It may start
  a configured managed runtime; success returns `connection_verified: true` and
  `qualified: false`, never a model-quality qualification.

Current administrator permission is required, and probing also requires enrolled
chat authority. Stale revisions return 409. Uncertain publication returns 503
with `endpoint_policy_publication_uncertain`; admitted work is canceled and this
service blocks further endpoint authority. Disable prevents later HTTP admission
but cannot undo prompts/effects already sent. Restored policies require fresh
review. These responses use `Cache-Control: no-store` and never expose credential
values. Full owner creation/update remains separate unfinished work; see
[endpoint administration](../advanced/http-inference-endpoints.md).

List installed models and discover the curated catalog:

```bash
curl http://127.0.0.1:11611/v1/models
curl http://127.0.0.1:11611/v1/catalog
```

Model lifecycle endpoints include:

- `POST /v1/models/download`
- `GET /v1/models/download/progress`
- `POST /v1/models/download/cancel`
- `POST /v1/models/download/discard`
- `POST /v1/models/verify`
- `POST /v1/models/delete`

Discard accepts `{ "file_name": "exact-model.gguf" }` for a stopped transfer and requires model-management permission. Active workers return 409. It removes only that transfer's temporary data and saved progress; installed weights/projectors remain intact. Storage failures keep the record retryable.

Downloads retain a partial file when cancelled and resume through an HTTP range
request. A successful download is rescanned into the registry before it is
reported as installed. Verification hashes the model contents and can be
cancelled with the request context.

With `gguf-bundles-v1`, the same download request resolves an immutable GGUF
bundle. `DownloadProgress.bundle` contains repository, revision, weights and an
optional required projector with sizes and SHA-256 identities. Aggregate progress
covers both files. Repeating the explicit request repairs missing/damaged managed
companions after verifying unchanged existing weights; it never replaces different
weights. A saved operation keeps its pinned revision across restart. Ambiguous
companions, missing source hashes and unsupported split weights fail closed.
Installation integrity does not imply runtime or vision qualification. Older
services omit this additive capability/field. Knowledge enablement keeps its
existing embedding setup contract.

## Stateless chat

`POST /v1/chat/completions` accepts the OpenAI chat-completions shape:

```bash
curl http://127.0.0.1:11611/v1/chat/completions \
  -H "Content-Type: application/json" \
  -d '{
    "model": "phi-3.5-mini-instruct.Q4_K_M",
    "messages": [{"role": "user", "content": "Hello"}],
    "stream": false
  }'
```

Set `stream` to `true` for server-sent events. Structured streaming preserves
tool-call deltas and optional usage information for agent runtimes.

## Durable conversations

The UI uses server-owned sessions rather than browser-only message state:

- `GET /v1/sessions` lists conversations.
- `POST /v1/sessions` creates one.
- `GET /v1/sessions/{name}` loads its complete history.
- `DELETE /v1/sessions/{name}` removes it.
- `POST /v1/sessions/{name}/generate` generates and atomically persists a full
  user/assistant exchange.

If generation fails or the caller cancels before persistence, no half-turn is
written. Cancellation during the final save may still commit a complete turn;
reload the session before retrying. This route is the preferred application
workflow when conversation continuity matters.

The web/desktop chat requests `stream: true` and renders text as it arrives:

```json
{"content":"Explain this briefly","model_id":"installed-model-id","stream":true,"profile":"interactive","max_tokens":1024}
```

The response is `text/event-stream`, with JSON `data:` events:

- `phase`: `queued`, `retrieving`, `loading`, `processing`, `generating`, `saving`.
  These are stages, not estimated percentage progress. Heartbeat comments keep
  the connection active while a model loads or a request waits for a slot.
- `delta`: text to append to the provisional assistant response.
- `done`: `session`, `message`, `finish_reason`, and timing `metrics`. This event
  is emitted **after** atomic persistence, not simply after model generation.
- `error`: generation or storage failed; no completed exchange is acknowledged.

HTTP authorization/validation errors happen before streaming. Retrieval,
inference and persistence failures after headers use an SSE `error` event.
Treat EOF without `done` as interrupted/unknown, keep the draft, and reload the
session before retrying. There is no automatic replay or reconnect/resume of a
partially generated chat turn. Stop aborts the request, including queue waits.

`interactive` allocates the smaller of `OFFGRID_CHAT_CONTEXT` (default 8192) and
the selected model's admitted service context. `extended` uses that admitted
model context. In adaptive mode, `OFFGRID_MAX_CONTEXT` (default 65536) is a
ceiling intersected with known GGUF trained context, a conservative local memory
estimate, cache/slot settings, and power/pressure policy. Unknown evidence stays
on a conservative tier. The allocation is pinned when task work is admitted;
resource changes do not resize active KV state. `/v1/models` and integration
setup advertise the same per-model planned allocation. Health distinguishes the
configured ceiling from `inference.context_window`, the loaded allocation.
Profile changes are exclusive runtime switches and may reload the model. They
do not lower `/v1/chat/completions` context or the Hermes/OpenClaw configuration.
`max_tokens` accepts 1–4096, defaults to 1024, and bounds the response, not history.
The UI identifies `finish_reason: length` as a response-token limit.

Metrics include `total_ms` (through saving), `ready_ms` (including queue/load),
`queue_ms`, `load_ms`, `prompt_ms` (ready to first text, including transport),
`first_text_ms`, `generation_ms`, `context_window`, and, when the backend reports
usage, `completion_tokens` and an estimated `tokens_per_second`. Chunk counts
are not passed off as token counts. Streaming improves time to visible output;
it does not itself make model computation faster.

With authentication required, sessions are owned by their creator and all
operations check ownership. `owner_id` is server-assigned; clients cannot set
it. The `sessions:all` permission grants administrative access, including to
legacy conversations without an owner. Ordinary users cannot read or claim
those legacy conversations. Unauthenticated local mode retains access to them.
Enabling authentication does not delete or reassign existing data.

Names are currently unique across the installation. Creating a name that
already exists returns `409`, never overwrites history, and does not disclose
its owner or contents. Reading or modifying another user's conversation
returns `404`. Missing authentication returns `401`; missing session permission
returns `403`. Per-session HTTP mutations are serialized with generation.

### Profile-enabled conversation turns (development API)

`POST /v1/sessions/{name}/generate` also accepts an immutable agent selection:

```json
{"content":"Explain this briefly","request_id":"chat-turn-001","agent":{"id":"profile-id","revision":1},"restrictions":{"tools":[],"knowledge":[],"computer":false}}
```

With `agent`, the response is **202 JSON** containing `turn` and `job`, even
when `stream` is true. `Location` identifies the canonical `/api/v2/jobs/{id}`.
Without `agent`, existing JSON/SSE behavior above is unchanged. Agent-enabled
admission requires conversation ownership, not merely `sessions:all`.
Restrictions may only narrow the profile: omitted fields inherit; empty lists
disable that resource category. Selecting a profile never grants desktop access.
The legacy `profile` string is an inference preset, not an agent identifier.
Computer-enabled profiles default to proposed desktop scope and Full task access
unless explicitly restricted. This never acquires consent for a conversational
answer and does not fall back to the legacy selected-window flow.

Use one stable 8–128-character `request_id` for the submitted payload. Identical
retries return the same job; a changed payload or deleted-history identity
returns 409. The service pins the resolved model, instructions, resources and
bounded conversation history before creating a held job. It links the session
before releasing admission. Interrupted work is never resumed by retrying.

`GET /v1/sessions/{name}/turn` observes saved state and includes `job` for linked
work. Its `/events?id={turn-id}` endpoint uses the canonical job snapshot/activity
SSE protocol for linked turns, not the plain Chat delta protocol. Disconnecting
does not cancel the job. Job controls continue to use `/api/v2/jobs/{id}`.
Completed exchanges carry `job_id`/`turn_id`; the session's `jobs` list retains
historical links, including work that did not produce a completed answer.
The job's `steer` command accepts a stable request ID and instruction while the
parent runs. `pending_instructions` acknowledges durable receipt, not application
or cancellation of dispatched input. At the next safe boundary, undispatched
proposals are discarded and the correction enters `instructions`. Lost mutation
acknowledgments keep the job uncertain and the correction pending. Restart does
not apply queued instructions until explicit continuation.

If `recovery_required` is true, explicitly call
`POST /v1/sessions/{name}/turn/recover` with `{"id":"chat-turn-001"}`. This
finishes accepted bookkeeping or attaches an already saved result exactly once;
it does not run inference, approve, resume or repeat tools. The job remains the
result authority if conversation persistence is unavailable.

Deletion of linked active work requires `DELETE /v1/sessions/{name}?work=retain`
or `?work=stop`. Retain leaves work in the canonical inspector; stop returns 409
until the worker settles and refuses to erase uncertain recovery. Minimal
request/digest/job records survive visible-history deletion to prevent replay;
the redundant admission prompt/configuration is cleared after job binding.
This API implementation does not by itself indicate completion of the profile
library, Chat integration or native-platform qualification.

## Knowledge

Knowledge endpoints live under `/v1/documents` and `/v1/rag`. RAG is optional:
clients must read `/v1/rag/status` and present an unavailable state when a local
embedding model has not been configured. Setting `use_knowledge_base` on a chat
request explicitly requires retrieval. It is never silently ignored:

- Authenticated callers need both `chat` and `rag` permission (`403` otherwise).
- Disabled knowledge or a retrieval failure returns `503` before generation.
- Retrieval with no matching evidence returns `422` before generation.
- The caller can configure knowledge, add relevant documents, or explicitly
  retry with `use_knowledge_base: false` for an ordinary model answer.

These rules apply to streaming, non-streaming, and saved-conversation chat.
Retrieved source IDs remain attached to the generation request. Current source
access is checked again before generation, at streamed-output boundaries and
before a completed answer is returned. Revoked access returns
`knowledge_unavailable` (`403` before a response starts, an SSE error after
streaming starts), without replaying the request. Already delivered text cannot
be recalled. This also applies to service-qualified native text providers.
Successful retrieval supplies untrusted source context to the model; it does
not guarantee that every generated statement is supported. Source-only answer
quality evaluation remains a separate requirement.

Services advertising `scoped-knowledge-chat-v1` accept `knowledge_documents`
on `POST /v1/sessions/{name}/generate`: one to sixteen unique document IDs,
with `use_knowledge_base: true`. The service retrieves only those documents;
missing, unindexed or changed sources fail without searching the broader index.
Agent turns intersect the selection with their pinned profile and turn restrictions;
references never grant additional access. Older services must not receive this
field because they may ignore it. Clients must check the capability first.

Completed session messages and durable turns include `knowledge_sources` when
retrieval evidence was captured. Each entry contains `document_id`, `name`,
`chunk_id`, `content` and `content_hash` (SHA-256 of the supplied UTF-8 passage).
These are bounded excerpts actually supplied to inference, not model-authored
citations or a guarantee of answer correctness. The durable request digest includes
the selected IDs: reusing a request ID with a different source scope returns a
conflict instead of replaying generation. Historical messages without these
optional fields remain valid.

Saved messages may also include `knowledge_documents`: source dependencies for
inventory-based answers or inherited conversation context, even when no passage
was quoted. These IDs are not access grants. The service rechecks current
Knowledge permission and source access when reading, searching, continuing or
publishing saved work. Unavailable dependencies return `knowledge_unavailable`;
restricted histories are omitted from lists/search rather than exposing retained
excerpts or derived answers. Previously delivered text cannot be recalled.
Owners may still stop or delete affected work; those control responses omit
retained content. Revocation does not itself erase the underlying history or
backups. Collection management and full retention controls remain unfinished.

Legacy Knowledge imports remain in the shared workspace collection. Session
ownership does not make a legacy Knowledge upload private. Services advertising
`knowledge-collections-v1` support explicit private collections as described
below. This remains one managed workspace, not an isolated multi-tenant service.

#### Collections and reviewed audiences

`GET /v1/collections` lists only readable collections. Add `?id=COLLECTION_ID` to
inspect a policy. `POST /v1/collections` with `{"name":"Department records"}`
creates a private collection owned by the authenticated actor. Clients cannot
choose its owner. `PUT /v1/collections?id=COLLECTION_ID` replaces the name,
`readers` and `editors`, using `expected_revision`; both member arrays must be
explicit, including empty arrays. Only the owner may change this audience.
Members are authenticated user IDs, not names or email addresses. Service-level
Knowledge permissions remain necessary, and global administration does not
grant private membership. The legacy `workspace` policy cannot be edited.

Document list/read projections add `collection_id` and `collection_revision`.
Here `collection_revision` is the **document binding revision**, not the audience
policy revision; these fields are informational and never assign authority.
Fetch `/v1/documents/collection?id=ID` for the fresh binding and source audience
before moving. Import receipts use `collection_revision` for the reviewed
**audience policy revision**. Clients must not interchange these values.

Use `POST /v1/collections/imports?collection_id=ID&collection_revision=REVISION`
with a multipart `file` or the existing saved-attachment reference payload.
This accepts the original and returns `202` with its durable import identity,
`collection_id` and `collection_revision`; it does not start extraction. Process
it explicitly through `/v1/documents/imports?id=IMPORT_ID&action=retry`.
Acceptance and publication check the reviewed audience. A subsequent membership
change prevents publication under stale consent; current authorized owners can
still inspect, cancel or remove the pending import. Accept a new reviewed import
to proceed. Clients must never fall back to a legacy upload route when this
endpoint is unavailable, because older services use shared-workspace defaults.

`GET /v1/documents/collection?id=DOCUMENT_ID` returns the binding revision and
current policy. `PUT /v1/documents/collection` requires `document_id`,
`expected_revision`, `expected_source_revision`, `destination_id` and
`expected_destination_revision`. Review both audiences first. Moving a private
source requires its collection owner and write access to the destination.
Moving preserves source identity and revisions; subsequent source delivery uses
the destination policy. Stale policies return `409 collection_conflict` without
changing the binding. A delivered or downloaded copy cannot be recalled.

Collection creation, policy updates, moves and import acceptance have atomic,
content-free audit records. Owners can page their collection's ledger through
`GET /v1/collections?id=ID&view=audit&after=SEQUENCE` (up to 100 entries per call).
This is not yet the complete document/export/retention audit suite. Audit rows
and pre-upgrade database snapshots are separate retention domains. The additive
policy migration preserves existing owners, audiences and source hashes and
creates a checked SQLite backup before upgrading an existing database; restoring
an older application requires its compatible data snapshot.

The supported setup workflow is:

- `GET /v1/catalog` to choose an entry with `type: embedding`.
- `POST /v1/models/download` with its stable `model_id`, repository, and file.
- `GET /v1/models/download/progress` until that model is complete.
- `POST /v1/rag/enable` with the installed embedding model ID.
- `POST /v1/documents/ingest` to retain and index a source.
- `POST /v1/documents/reindex` when a retained source needs rebuilding.

Activation metadata is persisted even before the first document is indexed.

If knowledge storage cannot initialize, the server keeps ordinary chat available
but rejects knowledge operations with `503`. It does not substitute a temporary
in-memory index or acknowledge imports it cannot persist. `/v1/rag/status` stays
available and reports `enabled: false`, `stats.storage_available: false`, and an
actionable error. Repair disk/access/database problems and restart; retain a
backup before any database recovery. Do not delete the database as a routine fix.

#### Document retention

Services advertising `knowledge-retention-v1` expose
`GET /v1/documents/retention?id=DOCUMENT_ID` and revision-checked `PUT` at the same
path. A policy has `version: 1`, `revision`, `delete_after` (UTC Unix seconds; `0`
means retain until manually deleted), and `legal_hold`. PUT requires all four
fields, including the current revision, and returns the next revision. Readers
may inspect sources they can access. Updating requires Knowledge management
authority and, for private collections, ownership. A reference grants no access.

A stale revision returns `409 document_retention_conflict`. Deleting a held source
returns `409 document_held`, rather than a misleading not-found response. Unknown
retention versions fail closed. Defaults do not expire existing documents.

The service checks expiry at startup and once per minute, processing at most 100
documents per sweep. An eligible source is removed transactionally with its
original, extracted text, index and related import payloads; stale workers cannot
republish it. A legal hold overrides expiry. Failed sweeps retry on the next tick;
RAG status exposes `stats.retention.error_code` without private document details.
The same maintenance pass reconciles OffGrid's offline-rebuild caches against
the live library. It removes cached sources that were deleted or replaced, while
preserving current sources and legal holds. Each pass visits at most eight
pipeline caches and deletes at most 100 sources per cache; subsequent passes and
restart continue cleanup. Invalid paths, unknown policies and failed writes
report maintenance failure rather than bypassing protection. Independent backup
archives are not rebuild caches and are never modified by this maintenance.
This is logical source deletion, not secure disk erasure. Backups and saved
answers have separate retention; deleting a source does not erase their bytes.

CLI: `offgrid kb retention ID` reads the policy. To update, supply all options:
`offgrid kb retention ID --revision N --delete-after UTC_UNIX_SECONDS --legal-hold true|false`.
Python uses `client.kb.retention(id)` and
`client.kb.set_retention(id, revision=N, delete_after=0, legal_hold=True)`.
Web/desktop Knowledge places the controls in each document's options menu for
administrators. Clients do not automatically replay failed policy updates; reload
the policy and inspect its current revision before another save.

`document_formats` is an additive extraction-readiness list, available even when
Knowledge is disabled. Each entry identifies extensions, runtime, extractor
revision, source-unit kinds, file/text limits, encrypted-file policy, limitations
and OCR availability/languages. `runtime_state` is `available` for built-in
extractors, `installed_unchecked` for a discovered PDF/OCR worker, or `unavailable`.
Presence is not a smoke test or format qualification; `qualification` currently
remains `unverified`. No worker is launched, dependency downloaded, or inference
performed by the status request. CLI `kb status --json` and Python `kb.status()`
preserve these fields. Older clients may ignore them.

`document-image-ocr-v1` advertises standalone PNG/JPEG document ingestion and
read-only raster previews; actual OCR readiness remains in `document_formats`.
The `image_document` entry covers PNG/JPEG. `document-tiff-ocr-v1` adds the `tiff`
readiness entry and `.tif`/`.tiff` document uploads. Image
documents are bounded to 24 MiB, 8192 pixels per side and 16 million pixels.
They share private attachment and Knowledge endpoints, independently of vision
inference. `page=1` on the source preview returns the verified upright PNG raster;
the JSON view reuses retained OCR text and does not rerun recognition. OCR geometry
uses original encoded pixel coordinates, while preview pixels apply EXIF and
white-background compositing. Other page numbers are rejected for single images.

Image preview units optionally include `image_geometry` with encoded `width`,
`height` and EXIF `orientation` (1–8), derived from the same original bytes. This
is a coordinate frame, not an OCR-confidence score. Clients may map retained
`original_encoded_pixels` OCR block bounds to the upright raster only after
checking the extraction's original hash, exact text spans and source unit.
Corrected/model text and ambiguous or missing geometry do not establish a visual
location. Older clients can ignore this additive field.

TIFF supports the classic main page chain, up to 100 pages and 200 million total
pixels, with the same per-page/file limits. BigTIFF, subimages, planar samples and
JPEG compression require conversion. `page=N` returns only that page's upright
PNG derivative. Retained structured spans preserve per-page OCR text, orientation
and original-pixel geometry, including partial review records. Missing or uncertain
pages remain incomplete; opening the reader never reruns OCR. Printed-text accuracy,
deskew, mixed-language pages and clean-install qualification remain separate.

### Offline OCR language setup

`GET /v1/documents/ocr-languages` requires Knowledge read permission and returns
`languages` plus `document_formats`. Chat clients can read the same catalog with
`GET /v1/document-ocr-languages` under Chat permission; that route cannot install
packs. Language entries contain `language`, `name`, `interface_locales`, `source_url`,
`bytes`, `sha256`, `state` (`missing`, `invalid`, `installed_verified`) and `qualification`.
They never include local paths or model bytes. PDF/image `ocr_state` distinguishes
`unavailable`, `language_missing`, `language_invalid` and `installed_unchecked`.
Installed bytes are not proof of qualified OCR accuracy.

`POST /v1/documents/ocr-languages?language=eng` requires Knowledge management
permission and an `application/octet-stream` body up to 32 MiB. It accepts only
one of the pinned language digests returned by the status endpoint. Data is
verified before atomic installation under the service workspace; requests cannot
name output paths or load executable code. An import takes its own immutable
language snapshot. Existing imports, model selections and indexes are unchanged;
retry a saved failed document import explicitly after setup. There is no automatic
download, cloud OCR or reindexing.

CLI: `offgrid kb ocr-languages` and
`offgrid kb import-ocr-language eng /path/to/eng.traineddata`.
Python: `client.kb.ocr_languages()` and
`client.kb.import_ocr_language("eng", path)`.
Web/desktop Knowledge exposes the same operation under **Read scanned documents**.
The catalog contains 25 language packs mapped explicitly to 26 interface locales;
Shona, Ndebele and Zulu have no pack in this pinned catalog. Pack presence does not
establish linguistic or OCR accuracy qualification. No related language is substituted.

New Chat uploads and reviewed collection imports accept `ocr_language=chi_sim`
(or another catalog identity). The saved choice is independent of interface language
and survives retries/restarts; copying an attachment to Knowledge retains it.
Omitting the parameter preserves the legacy `eng` default. Clients check service
capability `document-ocr-language-selection-v1` before sending an explicit choice
and reject mismatched receipts. Retries cannot change the saved language. Selection
currently accepts one pack per document; simultaneous packs and page-specific hints
remain open. Existing extracted text and citations are not rewritten by pack setup.

CLI: `offgrid kb import-collection ID REVISION PATH --ocr-language chi_sim`.
Python: `client.collections.import_file(ID, REVISION, path, ocr_language="chi_sim")`.
Low-confidence or ambiguous extraction remains partial and requires review.

Capability `document-ocr-page-recovery-v1` advertises durable page receipts for
private attachments and Knowledge imports. Their optional `ocr_completed_pages`
field reports saved pages, including uncertain OCR; it is not an extraction or
accuracy guarantee. Explicit retry reuses receipts after source, raster, worker
and language checks. Cancellation/restart preserves completed page writes. Removal
cascades to these derived records and stale import attempts cannot publish them.
Storage is bounded to 3 MiB per receipt, 32 MiB per source and the enclosing storage
quota. Knowledge discards temporary receipts in the same transaction as successful
publication; private sources retain them until source/conversation removal.

Preview records can also advertise `thumbnails_available`. Request a page with
`thumbnail=true` to obtain its bounded 192 by 256 pixel PNG (at most 256 KiB).
Both private and library previews return `X-OffGrid-Source-SHA256` and
`X-OffGrid-Preview: thumbnail-v1`. Access is rechecked before delivery. The
derivative never runs OCR or changes extraction, and retains `Cache-Control:
no-store`. Omit this parameter for the existing full-page preview.

## Agent profiles (development API)

Profile endpoints use the authenticated actor and current workspace; callers
cannot set ownership in the request. They configure the existing durable runner,
not a separate execution engine. The profile library and linked Chat UI are still
under implementation; these endpoints do not imply those interfaces are shipped.

| Resource | Purpose |
| --- | --- |
| `GET/POST /api/v2/agent-profiles` | List active owned profiles or create revision 1 |
| `GET/PUT /api/v2/agent-profiles/{id}` | Read or save an immutable revision |
| `GET /api/v2/agent-profiles/{id}?revision=N` | Inspect an owned historical revision |
| `POST /api/v2/agent-profiles/{id}/archive` | Archive using `expected_revision`; preserve historical work |
| `GET /api/v2/agent-profiles/resources` | Authorized tool identities, locations and computer eligibility; no credentials |
| `GET /api/v2/agent-profiles/{id}/effective` | Resource readiness, pinned identities and actionable issues |

Create with `{"settings":{"name":"Research","model":"INSTALLED_MODEL_ID",
"instructions":"Keep answers concise.","max_iterations":12}}`. An edit sends
the complete `settings` and `expected_revision`. Conflicts return `409`; missing
resources return `422` with `ready:false` and `issues` without inventing a saved
revision. Foreign profiles return `404`. Include `archived=true` in listing to
inspect archived profiles. See OpenAPI for limits and optional resource fields.

Tools reference `provider`, `tool`, `schema_revision` and `location` from the
authorized resources response. Knowledge references are document IDs. Legacy
workspace-admin connections remain administrator-owned, not personal credentials.
Instructions cannot confer access, install a model or change execution policy.
Ordinary Chat actors can inspect and control their own profile jobs, but not
legacy administrator tasks or another actor's work. They cannot attach computer
sessions or reconnect host access. Calculator/time tools need no external grant;
service filesystem, network and administrator-owned MCP tools remain restricted
until an applicable actor-use grant exists. Discovery and dispatch recheck
current actor authority, including disablement or role changes, independently
of the pinned profile and an older action approval.

The system identity advertises `agent-profiles-v1` and, when session coordination
is wired, `agent-conversations-v1`. Clients must check the latter before sending
additive profile fields to an older generation endpoint; never silently fall
back to ordinary Chat if the selected contract is unsupported.

Submit a profile job with `profile_id`, `profile_revision`, `prompt` and
`request_id` at `/api/v2/jobs`. Its installed model is selected from the revision;
an explicit conflicting model is rejected. Admission pins instructions, Knowledge,
tool identities and child-profile revisions. Later edits do not alter accepted
work. An identical retry observes that same job even if the profile was archived
after admission. Current tool authority is checked again before dispatch.

Profile turns also pin a document-name inventory for the effective Knowledge
selection and the attached agent names, roles and revisions. Model context keeps
this inventory distinct from relevance-ranked excerpts and persona/history.
An empty search result leaves the authorized inventory available but supplies no
content evidence; missing documents, unavailable Knowledge and retrieval errors
still reject admission. Plain Chat's existing retrieval contract is unchanged.

`delegates` selects up to four direct child profiles owned by the same actor.
Children cannot delegate or receive computer control. Their Knowledge and reviewed
low-risk read tools must be subsets of the parent's selections. Child iteration
reservations count against the parent's total budget; they are not extra budgets.
The delegation schema exposes only the effective child tool intersection. A
Knowledge-only child must submit an empty `tools` array and receives its retrieved
excerpts as bounded context. When a prompt explicitly names two attached
specialists, admission requires one complete delegation graph with the requested
dependency edges before the parent can answer. A completed dependent artifact is
forwarded with its headings, citations and stated length preserved; a parent
summary that drops those requirements is not a verified completion.

## Conversation input (preview)

Canonical admission is enabled by default in service configuration. Set
`OFFGRID_ENABLE_CONVERSATION_PREVIEW=false` (or the configuration field
`enable_conversation_preview: false`) to disable new input while retaining
inspection, controls and exact retries of accepted input. Canonical conversations
accept input without a mandatory profile through
`POST /api/v2/conversations/{id}/inputs`. The command envelope carries
`request_id`, `target_id`, `expected_revision`, `kind: submit_input` and
`payload.content`. Services advertising `conversation-input-options-v1` also accept
`payload.response_profile: "interactive" | "extended"` and `payload.max_tokens`
(0–4096), pinned before model qualification and retained for exact retries.
Omitted settings preserve existing canonical defaults. With
`conversation-source-inputs-v1`, an ordinary image/file message may have an empty
caption; corrections, new work and clarification answers require text.
Input is persisted independently of model availability;
the existing service runner handles delivery and ongoing work.

Inspect `/api/v2/conversations/{id}/inputs` or a specific input. Submit `stop`,
`continue` or `revalidate` to
`/api/v2/conversations/{id}/inputs/{input_id}/commands`, using the input identity
and the current conversation revision. Input Stop withdraws an unapplied request;
work Stop remains a separate work control. Continuation preserves the interrupted
attempt's identity and budget. Primary clarification answers use `intent: "answer"`
with the displayed `question_id` and focused work identity; host approvals retain
their existing access controls. See the [client contracts](../advanced/client-contracts.md)
and [OpenAPI source](../../pkg/api/openapi.yaml) for exact payloads, redaction,
retry rules and current limitations. Matching Chat and eligible CLI conversation
flows use these resources by default. Profile selection remains optional; model
coordination qualification is still required for ongoing work.

## Durable jobs and computer access

Desktop application discovery uses `computer_applications` followed by
`computer_find_applications` with a non-empty `query` and the catalog's saved
`catalog_step`. Lookup searches the full saved catalog, including omitted model
context entries and OS-registered aliases. Results include `resolution` (`unique`,
`ambiguous`, or `not_found`), `total_matches` and optional `next_offset`, with at
most 16 entries per page. Exact display-name/alias matches outrank fragments;
duplicate exact names remain ambiguous. IDs are host-issued, not executable paths.

Application launch must match the latest unique lookup. An unrelated ID receives
`computer_application_lookup_required` before dispatch, with bounded corrective
feedback. Catalog refresh, host-session replacement/revocation, a failed newer
lookup or a user correction invalidates the selection. Old saved tasks also need
a fresh lookup before a new launch. Already-dispatched launches retain their
verification/reconciliation boundary; this change never retries them. Name lookup
checks selection consistency, not whether the model perfectly understood prose.

First-party tasks use `/api/v2/jobs`, not a separate history or runner:

| Resource | Purpose |
| --- | --- |
| `GET/POST /api/v2/jobs` | List owner-scoped history or submit a saved task |
| `GET /api/v2/jobs/{id}` | Authoritative snapshot and event cursor |
| `GET /api/v2/jobs/{id}/events` | Ordered persisted activity and snapshot SSE |
| `POST /api/v2/jobs/{id}/input` | Attach independently consented computer access to a pending request |
| `POST /api/v2/jobs/{id}/{action}` | Approve, deny, pause, resume, cancel, take over, steer, reconnect, or reconcile as supported by the contract |
| `GET /api/v2/jobs/{id}/export` | Evidence export |
| `GET /api/v2/jobs/{id}/artifact` | Owner-authorized artifact download; parameters are defined in OpenAPI |
| `DELETE /api/v2/jobs/{id}` | Delete eligible history; not cancellation or undo |
| `POST /api/v2/jobs/{id}/archive` | Archive an inactive root from everyday Activity, preserving its outcome and recovery evidence; body `{}` |
| `POST /api/v2/jobs/{id}/restore` | Restore an archived root to Activity without resuming it; body `{}` |

`GET /api/v2/work?bucket=archived` pages archived records. Normal work buckets and
attention counts exclude these records; `counts.archived` reports them separately.
Archive and restore are owner-scoped and idempotent. Active workers, active children
and pending approvals block archival. Archival does not resolve unknown effects,
grant permission to delete protected records, or permit execution while archived.
When a chat attachment is unavailable, its owner can still organize the retained
Activity entry. The response then contains only the run and task IDs, status and
archive timestamp. Reading or exporting the saved reply still requires access
to its sources.

Submit with an installed model ID and a caller-generated request ID:

```bash
curl http://127.0.0.1:11611/api/v2/jobs \
  -H "Content-Type: application/json" \
  -d '{"prompt":"Calculate 25 * 47","model":"YOUR_MODEL_ID","request_id":"docs-example-0001"}'
```

This Bash example assumes loopback unauthenticated mode; protected services also
need authentication. Use a new request ID for new work. Reuse it only when
retrying the identical submission. Actor-scoped identical retries return the
original task; conflicting reuse returns `409`. A `202` acknowledges persistence,
not completion. Follow the returned `run_id` and `Location`.

Trusted built-in argument or path rejection before filesystem entry is recorded
as a rejected proposal with `effects: "none"`. The model has at most three
corrective attempts; unrelated reads cannot reset this budget. Exhaustion pauses
with the specific rejection, not a manual unknown-outcome requirement. This does
not cover failures after directory creation, partial writes, or remote/native
dispatch: those retain conservative uncertainty and are never automatically
repeated. Provider error text cannot declare its own call safe to retry.

Successful, typed native mutation results are journaled in the canonical task
before the authenticated companion reply is acknowledged. Recovery binds the
receipt to the actor, task, session, call, arguments and pinned capability.
If acknowledgment or checkpoint handoff is lost, a matching saved receipt becomes
an action step with `provenance: "companion_receipt"`; the job stays interrupted
with `computer_result_recovered` until explicit resume. This does not certify
the whole task, renew desktop consent or dispatch the action again. Missing,
conflicting, failed or uncertain receipts leave uncertainty unresolved. A screen
that merely resembles success is not proof that an external submission occurred.

Manual reconciliation preserves the original call arguments and records
`steps[].provenance: "human_reported"`. It does not independently verify declared
outcomes. The owning actor and step timestamp identify the report; entering
`done` cannot verify all task checks. Resume remains explicit.

Submissions can include `computer_approval_mode`: `ask_every_time`,
`scoped_changes`, or `full_task`. It is part of the request payload identity and
is returned as `requested_computer_approval_mode`. This records the user's
proposed policy, not a host grant. Attaching a locally consented session with a
different policy returns `409 computer_policy_mismatch` before reservation or
dispatch. Omit the field to preserve legacy local policy selection.

Task snapshots and history can report `outcome: "answer_only"` when a task-first
model returned text without executed external tool actions. Legacy status stays
`completed` for compatibility; that status alone is not proof of external task
completion. Absence of `outcome` makes no new verification claim. The current UI
labels answer-only work **Answered** and retains the text for review.

Computer setup is a durable interruption: `waiting_for_input` and
`pending_input` direct the user to local consent. Resolving that input attaches
an existing owner-scoped session; it does not grant OS permissions or invent a
target. The desktop bridge controls local selection/consent. See
[Computer Tasks](../guides/computer-tasks.md).

### Activity replay

Connect to `/api/v2/jobs/{id}/events` using `Last-Event-ID` to resume after a
persisted sequence. Keep IDs as decimal strings, not floating-point numbers.
The stream delivers `activity`, `snapshot`, and, when the cursor is expired or
ahead, an explicit `snapshot_recovery` with the current `event_cursor`.

Replace local state from that recovery snapshot; never resubmit the task.
The current retention window is 256 activity metadata entries per task; completed
snapshots remain. Persisted events precede delivery and slow/disconnected readers
do not authorize duplicate execution. Disconnect does not cancel a job. Terminal
or input-waiting snapshots may close the stream; reconnect after a lifecycle action.

Saved chat streaming has different semantics: the conversation section above
does **not** promise this job replay protocol.

### Approval and recovery

Approve/deny requests identify the exact pending `approval_id`. The durable
approval binds actor, run, invocation, canonical arguments, capability, and
expiry. Display `canonical_arguments` without lossy numeric conversion.
Stale, duplicate, or conflicting actions fail rather than resubmitting a prompt.
Computer session policies independently govern which typed actions may be
automatically approved; a client-provided blanket grant is not accepted.

A mutating call with no durable result may be `uncertain`. Inspect the target
and reconcile the exact `call_id` with an independently verified result.
Reconciliation records an outcome; it does not execute the action again.
Known read-only failures do not automatically imply uncertain side effects.
See [agent recovery](../guides/agents.md#restart-and-uncertain-outcomes).

Agent snapshots and replay events use transactional
`OFFGRID_DATA_DIR/agent-state.sqlite`. Legacy `agent_tasks` JSON files are
validated/imported with originals retained; they are not the current write
store. Corruption or failed persistence blocks task operations. Preserve the
workspace and follow [backup/migration recovery](../advanced/workspace-recovery.md).

### Compatibility routes

`/v1/agents/run`, `/v1/agents/tasks`, and their lifecycle endpoints remain for
older explicit-run clients. They reuse the durable runner. The old
`stream: true` run response is not a substitute for reconnectable v2 job events.
New clients should use the versioned job contract.

The implemented computer resources include `/api/v2/computer/capabilities`,
`/status`, `/sessions`, `/sessions/stop`, `/model-check`, `/stop`, and the
advanced `/pairing` endpoint. Check methods and fields in OpenAPI rather than
assuming the entire roadmap resource set exists. Public raw `/v1/computer`
mutation routes are retired; they do not bypass the job/consent flow.

Computer-model admission waits through the configured model-load/queue deadline
(five minutes by default), followed by a separate three-minute, two-call smoke
check. Cold loading does not consume the smoke-check budget. Optional managed
browser vision checking has its own 90-second bound. Current web clients allow
ten minutes for model checking and saved-job access attachment; deployments with
longer custom model-load limits need a corresponding client/proxy deadline.
These checks use synthetic observations and never dispatch computer actions.
For a saved task awaiting computer access, the harness reserves the check's
maximum 384 output tokens and three minutes against that task's durable local
inference budget before the check starts. An installed optional vision check
reserves another 128 tokens and 90 seconds when it runs. Stop cancels a check
in flight; interrupted or repeated checks do not regain their reservation.
If the remaining root budget cannot cover a required check, attachment stops
before model inference or computer input. An optional vision check can be
skipped while structured controls remain available. Standalone legacy checks
made before a job exists retain their own independent time/output limits.

Transient saved-job attachment failures return `503` with `retryable: true` and
retain the same pending input; incompatible tool output returns `422`.
Actionable codes distinguish `computer_model_admission_unavailable`,
`computer_model_check_timeout`, `computer_model_check_cancelled`, and other
`computer_model_check_unavailable` runtime failures. A timeout is not evidence
that a model lacks tool support. Retry the saved input, not a duplicate task.

## Tools and MCP

These administrator-managed surfaces configure the running service:

- `GET/PATCH /v1/agents/tools`: inspect/update enabled tools.
- `GET/POST /v1/agents/mcp`: list/save connections.
- `POST /v1/agents/mcp/test`: test a supported HTTP endpoint.
- `DELETE /v1/agents/mcp?name=URL_ENCODED_NAME`: remove a saved connection,
  including one currently offline.
- `GET /v1/capabilities`: inspect broader service capabilities.

A successful connection persists configuration; deletion persists removal
before detaching the runtime and tools. Failure is reported without claiming
removal. Neither operation erases remote data or undoes a request already sent.
See [MCP setup and troubleshooting](../guides/mcp.md).

Treat external tools and their responses as untrusted. Local model inference
does not keep tool arguments local when an external endpoint is selected.

## Experimental speech compatibility endpoints

For the user-facing workflow and model prerequisites, see [Voice](../guides/voice.md).

`GET /v1/audio/status` and `GET /v1/audio/models` include `profiles` for managed
speech packages alongside the legacy fields. Each profile provides `id`,
`revision`, `name`, `architecture`, `adapter`, `capabilities`, `languages`,
`voices`, `available`, `smoke_tested`, and an actionable `issue` when unavailable.
These are service runtime capabilities, not client microphone permission or
qualification. Streaming capabilities from a model manifest are not advertised
as implemented by these file/chunk endpoints.

When audio status advertises `transcription_preparation`, Talk can call
`POST /v1/audio/transcriptions/prepare?model=<id@revision>` for its selected
installed Whisper package. This chat-authorized request starts local preparation
during capture and returns 204. It takes no audio and spends no generation
budget. Actual transcription establishes whether the worker can recognize speech.

`POST /v1/audio/transcriptions` accepts multipart `file`, optional `model`,
`language`, and `response_format`. The request body is limited to 25 MiB.
`POST /v1/audio/speech` accepts `input`, optional `model`, `voice`, `speed`, and
`response_format`. WAV is the only currently encoded output; another requested
format returns `422 unsupported_audio_format`, never WAV labelled as MP3.
Qwen currently accepts speed 1; unsupported values fail explicitly.
Qwen ASR normalizes supported language codes (including `en`, `fr`, `ar`, `pt`)
and canonical language names before inference. Omitted language or `auto` requests
detection; detected languages are returned as codes when recognized. Unsupported
explicit languages fail without substitution. Qwen CustomVoice uses automatic
language handling. Kokoro uses declared numeric speaker IDs and a separately
prepared local sherpa-onnx/soundfile runtime (reviewed versions 1.12.20 and 2.0.0;
2.0.0 requires package lexicons). Its WAV adapter currently accepts
speed 1. Runtime availability does not establish language or acoustic quality.

Managed model selection accepts the installed ID, `id@revision`, exact display
name, or source repository ID. Omitted models select an available profile for
the requested capability; `whisper-1` and `tts-1` are default-capability aliases.
An explicit incompatible package fails instead of falling back to another model.
Legacy local model names continue through their matching legacy engine.

Web voice controls send `id@revision` for the selected managed model on each
transcription and synthesis request. A response pins one model/voice across its
chunks. Managed Piper `voice` values are validated numeric speaker IDs from the
selected package, not alternate model paths; the legacy voice-name path remains
compatible. Client preferences are browser-local, not a new server preference API.

Requests are bounded to five minutes including the speech queue. Disconnecting
cancels an owned managed inference process; no microphone data is replayed.
Request completion is not proof of transcription accuracy or acceptable voice
quality. Runtime packs, Talk WebSockets, and language/hardware qualification
remain separate delivery gates.

## Error handling

### Owned agent context resources

`agent-context-resources-v1` adds authenticated Chat-permission APIs. Ownership is
always derived from the authenticated actor and current workspace; requests
cannot nominate another owner or a service filesystem path.

- `GET/POST /api/v2/agent-skills` lists metadata or imports explicit files. Each
  file has a portable relative `path` and base64 `content` bytes. Bounds: 64 files,
  64 KiB each, 512 KiB total; UTF-8 `SKILL.md` is limited to 32 KiB.
- `GET /api/v2/agent-skills/{id}?revision=N&digest=SHA256` inspects the exact owned
  revision. `PUT` with `expected_revision` and `files` adds a revision without
  changing prior bytes. No automatic attachment or code execution occurs.
- `POST /api/v2/agent-skills/{id}/review` with `expected_revision` and `digest`
  copies an inspected draft into a new reviewed ID. Explicit profile attachment
  is still required. `ProfileSettings.skills` pins `{id, revision, digest}`.
- `GET /api/v2/agent-memory/{profile}` returns live consent and owned entries for
  user inspection, even with automatic use disabled. `PUT .../consent` requires
  `expected_revision` and explicit `enabled`; re-enable never authorizes old jobs.
- `POST /api/v2/agent-memory/{profile}` performs an explicit user edit using a
  stable `operation`, `expected_revision`, `label`, `content` and optional `id`.
  It does not enable automatic use. Entry CAS and payload-bound operation IDs
  reject stale updates or changed replays. Model tools instead derive provenance
  and operation identity from the canonical root job/call and recheck live consent.
- `DELETE /api/v2/agent-memory/{profile}/{id}?revision=N` clears live text and
  cached write responses. Historical task evidence/backups are not erased.

Context operations do not grant host, desktop, MCP or outbound-data authority.
Unknown fields and duplicate JSON fields are rejected. Foreign resources return
404, stale revisions/operation identities 409, stale model consent 403 and
unavailable storage 503. Old profiles/tasks acquire neither skills nor memory
consent automatically. See OpenAPI for additive schemas and exact response types.

New reviewed skill revisions may declare optional `response_contract` frontmatter
with `version: 1`, a `pattern` (RE2, at most 2,048 UTF-8 bytes) and `max_bytes`
(1–32,768). The pattern matches the complete answer, not a substring. Import
rejects unknown contract fields/versions, invalid patterns and excessive limits.
The parsed contract is exposed on skill/bundle metadata and pinned with the skill
revision. Old stored revisions with no reviewed contract metadata stay inert,
even if their original frontmatter used the same previously unknown key.

After a matching skill is successfully loaded, the runner checks its contract
after existing effect verification. A mismatch allows at most two persisted,
answer-only corrections within the original job budget. Tools are unavailable
and the dispatch boundary also rejects calls during correction. Exhaustion returns
`skill_response_contract_limit`; malformed pinned metadata returns
`skill_response_contract_invalid`. Earlier effects remain saved and are never
replayed to repair an answer. Draft streaming is provisional; only a validated
answer can become the completed result. A format pass does not verify factual
accuracy or grant permission to perform the checklist or workflow it describes.
The contract applies to the whole final answer once loaded, including clarification
or limitation answers. Reviewers must make the skill's instructions and pattern
consistent with those possibilities. It is not a conditional instruction inferred
from model prose. Canonical skill receipts retain the full file; the model-facing
view of a contracted `SKILL.md` presents its instruction body without validator
frontmatter. Supporting files and legacy skill views retain their complete content.

For v2 job errors, use the structured `error.code`, `message`, `retryable`,
and `request_id` envelope with its HTTP status. Older routes can retain their
legacy error shape; consult the contract and support both only where required.
Do not parse human-readable messages as machine codes.

A retryable transport/storage error is not permission to rerun an uncertain
side effect. Read the saved job or retry its identical submission with the
original request ID. Keep server logs private; omit tokens and private tool
data from issue reports.

## Owned calendar schedules (preview)

Services advertising `agent-schedules-v1` expose actor/workspace-owned Chat APIs:

- `GET /api/v2/agent-schedules` lists reviewed policy projections.
- `GET /api/v2/agent-schedules/preview?zone=Africa%2FHarare&hour=9&minute=0&weekdays=1,2,3,4,5`
  returns the canonical calendar, service-clock `as_of`, and three future UTC
  `occurrences`. Each query parameter is required exactly once. It uses the same
  DST rules as execution and requires Chat permission; responses are not cached.
  This read-only calculation creates no policy, occurrence claim, or job and
  does not establish resource readiness or authorize execution.
- `POST /api/v2/agent-schedules` creates a policy without creating a job.
- `GET /api/v2/agent-schedules/{id}?revision=N` inspects a current/historical revision.
- `PUT /api/v2/agent-schedules/{id}` performs a full live-resource review with
  `expected_revision`; stale writers return 409.
- `POST /api/v2/agent-schedules/{id}/disable` takes `expected_revision`, revokes
  dispatch first and stops only owned roots without concealing uncertain effects.
- `GET /api/v2/agent-schedules/{id}/occurrences` returns up to 128 most recent
  occurrence records, reasons and canonical `job_id` links; it cannot replay work.

`AgentScheduleWrite` contains `settings` (name, prompt, enabled and typed IANA
calendar), exact `profile_id`/`profile_revision`, optional approved `execution`
reference and bounded `max_iterations`. Creation uses absent/zero
`expected_revision`. Unknown/duplicate fields and caller-supplied actor, task
config, grant creation, due-time overrides or run-now flags are rejected.
Responses omit private runner context and runtime review epochs. Policy revisions
and occurrence identities remain durable; no credentials are stored in schedules.
Jobs expose additive `schedule` provenance. Existing APIs and ordinary jobs keep
their current behavior. See OpenAPI and the agent guide for concrete schemas and
missed/DST/revocation/overlap semantics. This is not an OS wake-up service.

## Knowledge original files

`GET /v1/documents/source?id=DOCUMENT_ID` continues to return extracted-text JSON.
Saved citations can additionally supply `start_byte`, `end_byte`, `source_sha256`,
`extractor_revision` and `content_hash` together. This returns only the exact
passage, including passages beyond the ordinary preview limit, after checking the
retained source and its revision. Offsets are UTF-8 bytes; passages are bounded to
800,000 bytes. A successful response includes `citation_verified: true`. Missing
fields return 400; changed/unavailable evidence returns 409 without substituting
the current document prefix. Existing Knowledge read permissions still apply.
New XLSX `KnowledgeSourceLocator` records include optional `cells` references
from worksheet XML. Only cells intersecting the cited byte range are included;
context truncation removes omitted references. Existing saved locators without
cells remain valid and are not upgraded by guessing from extracted text.
`format=original` returns the digest-checked original as an attachment with
`application/octet-stream`, `nosniff`, `Cache-Control: no-store` and an
`X-OffGrid-Source-SHA256` header for independent integrity checks. Both require
the same Knowledge read permission. Missing legacy originals and unreadable or
unknown-version records return 410; a deleted or newly inaccessible document
returns 404. Operational storage failures return 503 without source details.

The additive `Document.original_retained` field distinguishes original-file
presence from `source_retained` (extracted text). New multipart imports publish
the original and index in one storage transaction; JSON text imports and legacy
records do not fabricate binary originals. Reindexing preserves original bytes.
Deletion removes the original through the document foreign key. Backup retention
is separate. Original storage has a 50 MiB per-file and 2 GiB workspace limit;
exceeding it returns `document_storage_limit` without publishing a ready document.
Collection ACLs remain unfinished; published documents retain workspace policy.

## Structured extraction review

New Office extractions retain typed cell metadata in `DocumentBlock.cell`.
`value` is native source data; `display` may be a deterministic format projection.
`display_state=unrendered` retains the raw value and format code without claiming
original display fidelity. Formula/cache states do not imply recalculation.
Cell visibility, merge attributes and original coordinates remain distinct from
reviewer-edited text. Unit `metadata_omitted` discloses oversized merged-range
metadata excluded from the bounded response.

Presentation `figure` metadata identifies original-package parts and authored
descriptions; `unprocessed_visual` is not model interpretation. `table` styling
flags are not semantic header declarations. The `notes_for` relationship adds
speaker notes to selected slide evidence without recursively expanding every
other paragraph on that slide. Exact source spans and immutable revision/access
checks still govern delivery.

Services advertising `document-linked-evidence-v1` also expand structural context
after Knowledge ranking. `top_k` selects ranked anchors; `results` may contain
additional independently citable linked passages. Each bundle is bounded to 16
passages and 64 KiB of added text, with 256 KiB total added text per search.
Repeated linked passages are deduplicated. Document selection and current
collection access still govern expansion. A failed retained graph or saturated
reader limit fails retrieval explicitly; it does not silently drop this stage.

Search results and saved `KnowledgePassage` records can contain `evidence_receipt`:
`extraction_revision`, excerpt `block_ids`, anchor `group_id`, `required_chunks`,
`links_complete`, optional `limit_reached` and bounded `omitted_blocks`.
Block IDs describe that particular excerpt, including separately cited headers.
Known omitted block IDs are capped at 128. `required_chunks` identifies the
bundle's supplied passages; context truncation rechecks their presence and
completeness. `links_complete` is independent of extraction coverage and says
nothing about inferred/unsupported relationships or a full-document review.
Missing evidence remains explicit in model context and saved UI receipts.

Services advertise `document-structure-review-v1` and `document-navigation-v1` in `/api/v2/system`.
`GET /v1/documents/structure?id=ID` requires Knowledge read permission and current
collection access. Optional `revision` pins an immutable extraction; `unit` filters
by a returned unit ID. `offset`/`limit` page blocks (default 100, maximum 200).
Follow `next_offset` with the returned revision. Relationships touching that page
have a separate `relationship_offset`/`next_relationship_offset` cursor, at most
2,000 per response. Cursors are not durable across a revision change.

Navigation has its own `navigation_offset`/`next_navigation_offset` cursor,
with at most 100 entries and 256 UTF-8 bytes of retained text per title. Entries
identify headings, tables, figures and blocks with review warnings. Each has a
`unit_id` and `block_offset` **within that unit**; use both with the pinned
revision to open the exact block. The unit filter also filters navigation.
Unit projections report total `block_count`, `review_blocks` and `figure_blocks`
independently of loaded excerpts. These are extraction/navigation measurements,
not accuracy scores or complete-review guarantees. Older services can omit these
additive fields; clients must display navigation as unavailable rather than infer
that there are no headings or unresolved source units.

The response contains coverage, exact UTF-8 byte spans, units, blocks, relationships,
author/time for derived revisions and `can_correct`. Block previews are limited
to 32 KiB each and 256 KiB total, with separately bounded optional metadata.
`text_sha256` always hashes the full block; `truncated` or `metadata_omitted` blocks
are not editable through this projection. A true `editable` flag is advisory:
write permission and active revision are rechecked during publication.

`POST /v1/documents/corrections` requires Knowledge management permission and
collection write access. The 2 MiB JSON envelope contains `document_id`,
`expected_revision` and 1–256 `edits`, each with `block_id`,
`expected_text_sha256` and replacement `text` (at most 1 MiB per block).
Unknown fields, forged author fields, overlapping/structural edits and mismatched
full-block hashes are rejected. The reader does not offer edits for truncated
previews. This operation never downloads or switches embedding models.
It publishes a new attributed extraction and its index atomically; unchanged exact
chunks may reuse vectors only under the same embedding identity. Original files
and historical citations retain their identities subject to access and retention.

Success returns `success: true` and a `document` with a new `extraction_revision`.
Clients must validate that receipt and must not automatically replay a failed or
timed-out request. Read the active structure to inspect an uncertain outcome.
Errors include `document_not_found` (404), `document_extraction_conflict` (409),
`document_extraction_unavailable` (409), `document_correction_invalid` (400),
`document_index_unavailable` (409) and `document_review_unavailable` (503).
Reads and writes are `no-store`; collection permissions are rechecked for old
revisions. Missing legacy structure returns unavailable rather than fabricated
blocks. This API does not imply complete extraction, rich layout, or a complete
review workflow; correction text does not recalculate typed numeric cells.

## Durable Knowledge imports

Services advertise `document-imports-v1` in `/api/v2/system` when available.
All `/v1/documents/imports` operations require Knowledge management permission
and are scoped to the authenticated uploader, including administrators.

The CLI exposes partial page review as `offgrid kb review-import IMPORT_ID`;
the Python SDK provides `client.kb.review_import(import_id)`. Neither starts
extraction or publishes a document.

- `POST /v1/documents/imports` accepts a multipart `file` and returns `202` with
  an `accepted` record. It saves bytes before parsing and does not start extraction.
  An optional `Idempotency-Key` (1–128 bytes) reuses the same owner-scoped record
  for identical name/content; changed input returns `409`.
- `GET /v1/documents/imports` lists the most recent 100 owned records.
- `GET /v1/documents/imports?id=ID` reads one record without returning source bytes.
  Clients may poll this read-only endpoint for `queued`, `extracting` and
  `indexing` progress while an explicit retry is pending. Polling never dispatches
  work. Reader/import admission returns HTTP 503 with `document_busy` when full
  or after a 30-second queue wait; inspect the saved record before explicitly
  retrying. An unstarted import retains its original identity and bytes.
- `GET /v1/documents/imports?id=ID&view=extraction` explicitly reads retained
  partial PDF or image-document pages for owner review when `review_available` is true. Page text,
  source digest, extractor revision and readable/empty/OCR-needed states remain
  separate. This does not index, resume or approve partial content for answers.
  Retry clears obsolete review text; removing the import removes its review.
  The JSON is bounded to 32 MiB and shares the workspace original-storage quota.
- `POST /v1/documents/imports?id=ID&action=retry` explicitly processes the retained
  source. It returns only when processing ends. Successful publication returns
  `ready` and `document_id`; retrying an already ready import does not reindex it.
- `POST /v1/documents/imports?id=ID&action=cancel` revokes the current attempt and
  cancels its owned work. Pending bytes remain available for an explicit retry.
- `DELETE /v1/documents/imports?id=ID` removes the record/pending bytes. It does
  not delete a published document; document deletion uses the existing endpoint.

Services advertising `document-attachment-imports-v1` and `knowledge-collections-v1`
accept a saved Chat file through the reviewed collection-import endpoint with
`Content-Type: application/json`:

```json
{"attachment":{"session":"my-conversation","id":"file-0123456789abcdef0123456789abcdef","sha256":"<exact 64-character source digest>"}}
```

This explicitly copies the retained original into an import; it requires both
current access to that conversation source and Knowledge management permission.
The JSON reference is limited to 8 KiB. A changed digest returns `409`; an
unavailable source is not accepted. Without a caller-supplied idempotency key,
the service derives one from the exact source identity, so repeated acceptance
returns the same actor-owned record without starting extraction. Inspect its
state before explicitly indexing. Deleting either private attachment or pending
import does not delete the other copy. Publishing makes the copy subject to the
selected collection's access and retention policy; attaching alone never does.

Send this reference to `/v1/collections/imports?collection_id=ID&collection_revision=N`
after reviewing the current audience. The default idempotency identity includes
that destination and revision. Membership changes before acceptance or processing
return a conflict; they do not refresh consent. Legacy attachment requests without
a destination review return HTTP 426 with `collection_review_required` before
reading or copying the source. Multipart legacy imports retain their existing behavior.

The matching clients are `offgrid kb import-attachment SESSION FILE_ID SHA256 COLLECTION_ID REVIEWED_REVISION`
and `client.kb.import_attachment(session, attachment_id, sha256, collection_id=ID, collection_revision=N)`. Both accept
only; `retry-import` / `retry_import` explicitly starts indexing.

Private structured inspection is available at
`GET /v1/sessions/{name}/attachments/{id}/structure?revision=SOURCE_REVISION`.
The required revision is the attachment's `revision`; the response's `revision`
is its separate immutable `extraction_revision`. Optional `unit`, `offset`,
`limit` (1–200, default 100) and `relationship_offset` provide bounded pages.
Responses use `DocumentStructurePage` and `Cache-Control: no-store`, with
`can_correct: false`. This read verifies ownership, original bytes and the retained
graph, and never reparses or publishes the source to Knowledge. Sources without
retained structure return `attachment_unavailable`; their existing text reads
continue to work. Service capability: `session-attachment-structure-v1`.

Saved `AttachmentSelection` objects optionally include `extraction_revision`
and `linked_evidence`. The latter records `links_complete`, bounded
`required_spans`/`omitted_blocks`, and `limit_reached`. Complete links mean only
that retained explicit dependencies fit; they do not certify extraction,
exhaustive review or the model's answer. Missing dependencies appear in the web
and CLI independently of model prose. Interrupted structure files count against
a separate 256 MiB owner quota (32 MiB per graph); source loads allow at most
64 MiB of serialized graph data. Originals retain their existing limits.

Records expose ID, filename, digest, byte size, state, attempt number, timestamps
and bounded error code. States include `accepted`, `queued`, `extracting`,
`indexing`, `ready`, `needs_input`, `failed`, `cancelled`, `interrupted`, and
`deleted`. Missing or cross-owner identities return `404`; a conflicting active
attempt returns `409`. A processing error can still leave a saved record: inspect
it after a failed response. No mutation request is automatically replayed.

Restart changes in-flight imports to `interrupted`. Cancellation and deletion
invalidate the persisted attempt, so a late worker cannot publish it. Publication
atomically transfers the pending bytes into retained original/index storage.
Pending and published originals share the 2 GiB quota; the history limit is 4,096
records per workspace. Existing extracted-text records remain readable and do not
gain fabricated originals. The legacy multipart ingest endpoint remains
synchronous and now uses this durable path internally. JSON text and URL imports
keep their existing contracts.

## Saved worker changes

`GET /api/v2/work-items/{id}/changes` lists the owned work's retained proposals
and combined candidates. `after` is the last returned change ID; `limit` is
1–64 (default 32). Responses contain `items`, `next_cursor` and `has_more`.

`GET /api/v2/work-items/{id}/changes/{change_id}` accepts `view=files` (default),
`validation`, `integration`, `recovery`, `content`, or `preserved`, with a
nonnegative `offset`. File, check, receipt and recovery pages allow `limit`
1–64 (default 32). Recovery pagination counts integration steps; a page may have
no retained files and still include a `next_offset`. Content pages
require `hash` from a retained file version and allow 1–65,536 bytes (default
65,536). `next_offset` is absent on the final page. Content includes base64
`data`, complete `bytes`, `sha256` and the page's `offset`; clients must verify
the complete digest before treating concatenated pages as a verified file.

`recovery` lists files retained by an integration attempt, including after lost
receipts. Each entry has an `id`, original relative `path`, observed `sha256`,
`bytes`, and `role`. `displaced` means the observed contents match a recorded
displaced-file receipt. `unconfirmed` remains observation only: the file may be
a staged proposal or an original whose replacement receipt was lost. Unsupported
file types have a `limitation` and no downloadable digest.

`preserved` retrieves one listed entry using both `artifact=<id>` and its
observed `hash`. It uses the same bounded byte-page contract as `content`.
Each page rechecks source access and content integrity. Neither operation
restores files or settles an uncertain integration. Sealed proposal bytes
remain readable when a later integration is uncertain; an interrupted seal
without a recorded integration does not acquire that status.

If the backend rejects replacement before any file dispatch, the integration is
`abandoned` with `execution_unsupported`. Its sealed proposal remains reviewable
and downloadable. Retrying the command observes the recorded refusal; it cannot
start a new write attempt. This differs from `uncertain`, where dispatch or its
effects cannot be conclusively settled.

These reads use `Cache-Control: no-store` and never dispatch, integrate, approve
or resume work. Unknown or foreign work returns 404. Missing current source
authority returns 403 for details; the list retains `available: false` and
`limitation: source_unavailable`. Unavailable saved evidence returns 409.
Validation success, file integration and task completion remain separate facts.
Native grants, private paths and raw process commands are excluded.

## Changing the contract

`use_project_folder` is a conversation command with `payload.folder` containing
an existing `ExecutionReference`. A matching approved native host identifies the
folder and reads only `.offgrid/project.toml` (regular UTF-8 file, at most 64 KiB).
The service transaction creates or reuses the actor/workspace-owned project,
imports supported preferences/resource references, and records the conversation's
private folder reference. It does not create a grant, dispatch work, or rewrite
already-pinned work. Identical command retries return the recorded receipt even
after the host disconnects. Unknown files, hooks and credentials are not accepted
as project configuration.

Explicit service project edits take precedence over later file refreshes;
`configuration_source` and `configuration_digest` identify that choice.
`clear_project_folder` takes an empty payload, removes the conversation's saved
execution reference, and retains its project and work focus. Configuration GET
exposes `folder.session`, `folder.available` and an explanatory `folder.reason`;
it never rereads/imports project configuration or restores a grant. New work
resolves the selected reference against live access and existing restrictions.
An unavailable optional folder does not block an unrelated foreground reply.
Project instruction-file retrieval remains unavailable in this increment.

For canonical work, accepting an on-demand workspace input also saves its
project/folder binding when the approved host supports project metadata.
The input checkpoint, binding and events commit atomically before continuation.
This preserves the ongoing work's pinned configuration and budget. The
conversation's `context_revision` tracks folder/project choices separately
from ordinary messages: an approval prepared against an older choice cannot
replace a newer selection or explicit clear. Permission upgrades can refresh
the saved reference while that choice remains current. Invalid project files
return 422 without accepting access; stopped or correction-fenced work cannot
accept a late approval. Legacy hosts retain the existing access-input behavior.

Worker sessions can retain a `question` with its run, instruction and assignment
versions. `POST /api/v2/workers/{id}/commands` accepts `kind: "answer"` with
`payload.question_id` and bounded `payload.content`. It requires the current
worker revision and the exact pending question; Stop, a conversation correction
fence, or a superseded assignment rejects a new answer. Acceptance persists the
answer into the existing mailbox and makes the same run eligible for scheduling;
it neither creates a run nor resets its allowance. Inspect the returned message's
accepted/delivered/applied state separately from the question's `answered` state.
Identical retries recover the original receipt without resuming interrupted work.

With the private question-admission version enabled, a pending worker question
wakes its primary assistant through the existing runner. The review consumes
the same work allowance, preserves verification capacity, and can only answer
the question or request a user decision. A user decision appears as
`pending_input.kind: "worker_clarification"`; answering its exact worker question
atomically releases the parent and child waits. A worker question or clarification
is not a computer/workspace access request and cannot grant host access.

`GET /api/v2/conversations/{id}` projects an authorized `pending_question` from
the focused work. The ordinary composer and interactive CLI bind their reply to
that displayed identity. `submit_input` with `intent: "answer"` records the answer,
conversation history, worker mailbox and continuation state in one transaction,
without a classification call or a new run. The input's `worker_answer`
incorporation records answer acceptance; worker application remains separate.
The accepted answer also reaches the primary assistant's subsequent context,
after its pending tool receipt, including when the worker fails.
Saved question prose is withheld from history, receipts and context after its
source authority is revoked. Unidentified or stale answers cannot approve host
access or answer a replacement question. Existing answers remain available when
new conversation admission is disabled.

Question creation remains disabled in ordinary admission pending model
qualification. The protocol and recovery controls support retained questions
independently of that admission setting.
Agent schema 23 records review checkpoints and pins answer-command retries;
older binaries must reject that store rather than execute an unsupported review.

After editing `pkg/api/openapi.yaml`:

```bash
cd apps/web
npm run api:generate
npm run api:check
npm run check
```

Commit the contract, generated types, handler implementation, and tests
together. CI rejects generated-client drift.

## Mixed-language OCR selections

Document imports and Chat attachments accept up to three ordered pinned pack IDs
in `ocr_language`, for example `chi_sim+fra+eng`. Encode the plus signs as `%2B`
in URL queries. The first language is primary; repeated or unsupported IDs are
rejected before saving an import. The service advertises
`document-ocr-mixed-languages-v1`; clients must require it before uploading a mixed
selection. `/v1/document-ocr-languages` and `/v1/documents/ocr-languages` return
`selection_mode: ordered_languages` and `max_languages: 3`. Older catalogs may
still return `single_language`.

Every selected pack must be installed and pass its pinned digest. No language is
added from the interface locale or downloaded automatically. Import and attachment
receipts retain the exact ordered selection; retries and explicit attachment
publication cannot alter it. Page checkpoints bind all pack identities and order.
Structured source responses now include bounded `parsers` and `language_packs`
identities, with `provenance_omitted` when their projection exceeds its bounds.
Pack availability and exercised fixtures do not establish OCR accuracy or native
translation approval. Page-specific language hints remain unavailable.

### Private attachment corrections and historical reading

The capability `session-document-corrections-v1` advertises immutable private
attachment corrections and revision-preserving Knowledge publication.

- `GET /v1/sessions/{name}/attachments/{id}/revisions` returns the bounded,
  newest-first history after current source access and original identity checks.
- `POST /v1/sessions/{name}/attachments/{id}/corrections` requires the current
  attachment `expected_revision`, structured `extraction_revision` and leaf
  `edits` (block identity, expected text hash, replacement text). Only the
  conversation owner may write; administrative read access is insufficient.
- The structure query opts into current editability with `corrections=true`.
  Older clients and historical revisions remain read-only.
- Preview queries accept `revision` to retain old extracted text. Source pixels
  always represent the original file, including after a text correction.
- Explicit attachment imports include `attachment.revision`. Omitting it for
  a corrected source returns an upgrade-required response. Accepted history
  is verified and staged with the original, then published atomically with
  the index. Import receipts retain `extraction_revision` after staging is released.

Python: `client.sessions.attachment_revisions(name, attachment_id)` and
`client.sessions.correct_attachment(...)` expose the same contracts;
`client.kb.import_attachment(..., revision=...)` preserves selected evidence.
No mutation is automatically replayed after a timeout. Revocation/deletion
continues to govern historical source delivery.

### Deleting migrated conversations

`DELETE /v1/sessions/{name}` accepts `canonical_id` and `revision` together for
a conversation migrated to the canonical store. Read its current revision from
`GET /api/v2/conversations/{canonical_id}` after the user confirms deletion.
Legacy deletion without this explicit identity remains fenced; an identity
mismatch does not delete a different session with the same name.

Active work requires an explicit `work=retain` or `work=stop` choice. Accepted
inputs and unsettled holds must finish or be stopped through conversation
controls before deletion. Revision conflicts require a fresh explicit retry.
Deletion removes conversation text and its local source files; independent work
records and backups are retained. It does not claim to erase those domains.

For both migrated and legacy sessions, a per-job deletion conflict includes
`error.run_id` and, when available, `error.work_id`. A `409 conversation_has_work`
requests a choice about active work. A `409 task_stop_pending` means a worker or
its controls are still settling. A `409 conversation_work_unconfirmed` means an
earlier action has an unknown outcome. Explicit `work=retain` can remove the
conversation and keep that record available in Activity. Repeating a stop
preserves the original diagnostic and pending receipt. The service checks
linked jobs and their delegated work before sending cancellation.

The service commits a durable deletion marker before file cleanup. If cleanup
fails, reads remain fenced and retrying the same DELETE completes cleanup. A
404 from the conversation read alone is not proof that source cleanup finished.
The response is successful only after cleanup succeeds or the source is already
absent. The marker also prevents reimporting retained legacy files after restart.

### Native document details and lifecycle audit

Structured blocks add optional `form_field` and `revisions` metadata. Form fields
retain exact native values, labels, checkbox states, choice options and PDF
user-space bounds. Tracked Word alternatives retain kind, source ID, source
author/date and alternative text; they are distinct from the block current text.
These fields describe retained extraction, not verified authenticity or accuracy.
Bounded projections may omit metadata and set `metadata_omitted`.

The collection-owner audit endpoint also returns `extraction_corrected`,
`retention_updated`, `legal_hold_added`, `legal_hold_released`,
`document_deleted` and `document_expired`. Corrections identify the document and
new extraction in `subject` (`document-id@extraction-id`); retention events use
the new retention revision, and deletion uses the last document binding revision.
Expiry identifies its actor as `system:retention`. Private owners can still read
these records after the document is removed; global administration alone does
not grant access. Audit failure prevents the associated mutation.
