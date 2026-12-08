package agents

import (
	"bytes"
	"context"
	"crypto/sha256"
	"database/sql"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/execution"
	"github.com/takuphilchan/offgrid-llm/internal/storage"
)

const taskDatabaseName = "agent-state.sqlite"
const taskSchemaVersion = 25

// The service owns the workspace lock. Connections are operation-scoped so
// stopped-workspace backup/restore never races an idle connection or leaked WAL.
func openTaskDatabase(directory string) (*sql.DB, error) {
	if err := os.MkdirAll(directory, 0700); err != nil {
		return nil, err
	}
	path := filepath.Join(directory, taskDatabaseName)
	if info, err := os.Lstat(path); err == nil && !info.Mode().IsRegular() {
		return nil, fmt.Errorf("agent database must be a regular file")
	} else if err != nil && !os.IsNotExist(err) {
		return nil, err
	}
	// Set permissions before SQLite creates a WAL using the database's mode.
	file, err := os.OpenFile(path, os.O_CREATE|os.O_RDWR, 0600)
	if err != nil {
		return nil, err
	}
	modeErr := file.Chmod(0600)
	closeErr := file.Close()
	if modeErr != nil {
		return nil, modeErr
	}
	if closeErr != nil {
		return nil, closeErr
	}
	return storage.OpenSQLite(path)
}

type taskImportFile struct {
	Name   string `json:"name"`
	SHA256 string `json:"sha256"`
	ID     string `json:"id"`
	Actor  string `json:"actor,omitempty"`
}

func validateTaskIdentityStatus(task *Task) error {
	if !validTaskID(task.ID) {
		return fmt.Errorf("invalid task identity")
	}
	switch task.Status {
	case TaskPending, TaskRunning, TaskWaiting, TaskInput, TaskConversationInput, TaskChildren, TaskCompleted, TaskFailed, TaskCancelled, TaskInterrupted, TaskUncertain:
	default:
		return fmt.Errorf("invalid task status for %s", task.ID)
	}
	return nil
}

func validateStoredTask(task *Task) error {
	if err := validateStoredModelCorrections(task); err != nil {
		return err
	}
	if !validWorkerPolicy(task.Config.WorkerPolicy) || task.Config.ResultIdentityVersion < 0 || task.Config.ResultIdentityVersion > 1 {
		return fmt.Errorf("unsupported or invalid worker policy")
	}
	if err := validatePartialSynthesis(task); err != nil {
		return err
	}
	if err := validateWorkerQuestionReview(task); err != nil {
		return err
	}
	if err := validateWorkerQuestion(task); err != nil {
		return err
	}
	if err := validateConversationTurn(task); err != nil {
		return err
	}
	if err := validateConversationHold(task); err != nil {
		return fmt.Errorf("invalid conversation inbox fence: %w", err)
	}
	if config := task.Config.ConversationConfiguration; config != nil {
		if config.Version != 1 || task.Origin == nil || (task.Config.Profile == nil) != (config.Profile == nil) || config.Profile != nil && config.Profile.Digest != task.Config.Profile.Digest || !validAcceptedConversationModel(task, config.Model) {
			return fmt.Errorf("invalid accepted conversation configuration")
		}
	}
	if !validateAutomationPin(task) {
		return fmt.Errorf("invalid schedule provenance")
	}
	if task.Config.MemoryConsentRevision < 0 || task.Config.MemoryConsentRevision > 0 && (task.Config.Profile == nil || task.ParentID != "") {
		return fmt.Errorf("invalid memory consent pin")
	}
	if err := task.Config.validateExecution(); err != nil {
		return err
	}
	if task.Config.Execution != nil && (task.Config.Execution.Validate() != nil || task.ParentID != "" && (task.Checkpoint == nil || task.Checkpoint.WorkerEnvironment == nil) || task.Config.TextOnlyInference) {
		return fmt.Errorf("invalid stored execution reference")
	}
	if task.Checkpoint != nil && task.Checkpoint.WorkerEnvironment != nil {
		env := task.Checkpoint.WorkerEnvironment
		if task.ParentID == "" || task.Worker == nil || env.ParentRunID != task.ParentID || env.RequestID == "" || len(env.CopyID) != 64 || task.Config.Execution == nil {
			return fmt.Errorf("invalid stored worker environment")
		}
	}
	if err := validateTaskIdentityStatus(task); err != nil {
		return err
	}
	if task.Origin != nil && (!task.Origin.valid() || task.RequestID == "" || task.RequestDigest == "" || task.ParentID != "") {
		return fmt.Errorf("invalid conversation origin")
	}
	if task.AdmissionHeld && (task.Origin == nil || task.Status == TaskRunning || task.Checkpoint == nil || task.Checkpoint.Iteration != 0 || task.Checkpoint.ExecutingCall != "") {
		return fmt.Errorf("invalid held conversation admission")
	}
	if err := validateWorkflowEvidence(task.Workflow); err != nil {
		return err
	}
	if task.Config.ComputerStepOffset < 0 || task.Config.ComputerStepOffset > len(task.Steps) {
		return fmt.Errorf("invalid computer step boundary")
	}
	if cp := task.Checkpoint; cp != nil && cp.ReadOnlyCall != "" {
		if cp.ExecutingCall != cp.ReadOnlyCall || len(cp.Calls) == 0 || cp.Calls[0].ID != cp.ReadOnlyCall {
			return fmt.Errorf("read-only intent does not match executing call")
		}
		if !validReadOnlyIntent(cp) {
			return fmt.Errorf("invalid read-only intent tool")
		}
	}
	if cp := task.Checkpoint; cp != nil && cp.ReadOnlyCall == "" && cp.ReadOnlyCapability != nil {
		return fmt.Errorf("read-only descriptor without intent")
	}
	for _, archive := range task.ContextArchive {
		data, err := json.Marshal(archive.Messages)
		if err != nil {
			return err
		}
		digest := sha256.Sum256(data)
		if archive.ID != hex.EncodeToString(digest[:]) {
			return fmt.Errorf("archived task context digest mismatch")
		}
	}
	if task.Status == TaskChildren {
		if !validDelegationCheckpoint(task) {
			return fmt.Errorf("invalid delegated checkpoint")
		}
		specs := []ChildSpec{}
		for _, child := range task.Delegation.Children {
			if !validTaskID(child.ID) {
				return fmt.Errorf("invalid child identity")
			}
			specs = append(specs, child.Spec)
		}
		if err := validateChildSpecs(specs); err != nil {
			return err
		}
	}
	if task.Status == TaskInput {
		input, cp := task.PendingInput, task.Checkpoint
		if input == nil || input.ID == "" || input.Target == "" || cp == nil || cp.ExecutingCall != "" || !task.Config.TaskFirst {
			return fmt.Errorf("invalid task input checkpoint for %s", task.ID)
		}
		if input.Kind == "worker_clarification" {
			if !validWorkerClarificationInput(task) && !pendingWindowQuestion(task) {
				return ErrRunStorage
			}
		} else if input.Kind == "worker_question" {
			if task.WorkerQuestion == nil || task.WorkerQuestion.State != "pending" || input.ID != task.WorkerQuestion.ID || input.CallID == "" || len(cp.Calls) != 1 || cp.Calls[0].ID != input.CallID || cp.Calls[0].Function.Name != "worker_question" {
				return fmt.Errorf("invalid worker question checkpoint for %s", task.ID)
			}
		} else if input.Kind == "workspace" {
			_, ok := execution.AccessPermissions(input.Mode)
			if !ok || task.ParentID != "" || task.Config.ExecutionRequestVersion != execution.AccessRequestVersion || cp.ExecutionIntent != nil || input.CallID == "" || len(cp.Calls) != 1 || cp.Calls[0].ID != input.CallID || cp.Calls[0].Function.Name != execution.AccessRequestTool {
				return fmt.Errorf("invalid workspace input checkpoint for %s", task.ID)
			}
		} else {
			if input.Kind != "computer" || task.Config.ComputerSession != "" {
				return fmt.Errorf("invalid computer input checkpoint for %s", task.ID)
			}
			initialDesktop := input.Mode == "desktop" && input.CallID == "" && cp.Iteration == 0 && len(cp.Calls) == 0 && task.Config.RequestedComputerScope == "desktop" && task.Config.RequestedComputerApprovalMode != "" && task.ResolvedInputID == ""
			onDemandDesktop := input.Mode == "desktop" && task.Config.ComputerAccessOnDemand && task.Config.RequestedComputerScope == "desktop" && task.Config.RequestedComputerApprovalMode != ""
			if !initialDesktop && (input.CallID == "" || (input.Mode != "app" && input.Mode != "browser" && !onDemandDesktop) || len(cp.Calls) != 1 || cp.Calls[0].ID != input.CallID) {
				return fmt.Errorf("invalid task input checkpoint for %s", task.ID)
			}
		}
	}
	if a := task.PendingApproval; a != nil {
		if a.ID == "" || a.RunID != task.ID || a.Actor != task.Actor || a.CallID == "" || a.Tool == "" {
			return fmt.Errorf("invalid approval ownership or identity for %s", task.ID)
		}
		canonical, err := CanonicalArguments(a.Arguments)
		if err != nil || string(canonical) != a.ArgumentsJSON {
			return fmt.Errorf("invalid approval arguments for %s", task.ID)
		}
	}
	return nil
}

func readLegacyTasks(directory string) ([]*Task, []taskImportFile, error) {
	root := filepath.Join(directory, "agent_tasks")
	if info, err := os.Lstat(root); err == nil && !info.IsDir() {
		return nil, nil, fmt.Errorf("legacy agent_tasks must be a directory, not a link or file")
	}
	entries, err := os.ReadDir(root)
	if os.IsNotExist(err) {
		return []*Task{}, []taskImportFile{}, nil
	}
	if err != nil {
		return nil, nil, err
	}
	tasks, manifest := []*Task{}, []taskImportFile{}
	for _, entry := range entries {
		if !strings.HasSuffix(entry.Name(), ".json") {
			continue
		}
		info, err := entry.Info()
		if err != nil {
			return nil, nil, err
		}
		if !info.Mode().IsRegular() || info.Size() > 32<<20 {
			return nil, nil, fmt.Errorf("invalid legacy task file %s", entry.Name())
		}
		data, err := os.ReadFile(filepath.Join(root, entry.Name()))
		if err != nil {
			return nil, nil, err
		}
		var task Task
		if err = json.Unmarshal(data, &task); err != nil {
			return nil, nil, fmt.Errorf("invalid legacy task %s: repair or restore the original snapshot before retrying", entry.Name())
		}
		if err = validateStoredTask(&task); err != nil {
			return nil, nil, fmt.Errorf("%s: %w", entry.Name(), err)
		}
		if entry.Name() != task.ID+".json" {
			return nil, nil, fmt.Errorf("legacy task filename/identity mismatch: %s", entry.Name())
		}
		digest := sha256.Sum256(data)
		manifest = append(manifest, taskImportFile{Name: entry.Name(), SHA256: hex.EncodeToString(digest[:]), ID: task.ID, Actor: task.Actor})
		tasks = append(tasks, &task)
	}
	return tasks, manifest, nil
}

// Migration is staged inside one transaction. No task becomes active unless
// every source and ownership record validates. Original JSON is never modified.
func initializeTaskDatabase(db *sql.DB, directory string) error {
	ctx := context.Background()
	tx, err := db.BeginTx(ctx, nil)
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if _, err = tx.Exec(`CREATE TABLE IF NOT EXISTS agent_schema (singleton INTEGER PRIMARY KEY CHECK(singleton=1), version INTEGER NOT NULL, recovery_manifest BLOB NOT NULL)`); err != nil {
		return err
	}
	var version int
	err = tx.QueryRow(`SELECT version FROM agent_schema WHERE singleton=1`).Scan(&version)
	if err == nil {
		if version == 1 {
			if err := tx.Rollback(); err != nil {
				return err
			}
			if err := migrateTaskActivity(db, directory); err != nil {
				return err
			}
			return migrateTaskInputs(db, directory)
		}
		if version == 2 {
			if err := tx.Rollback(); err != nil {
				return err
			}
			return migrateTaskInputs(db, directory)
		}
		if version >= 3 && version < taskSchemaVersion {
			if err := tx.Rollback(); err != nil {
				return err
			}
			return migrateTaskVersion(db, directory, version, taskSchemaVersion)
		}
		if version != taskSchemaVersion {
			return fmt.Errorf("agent schema %d is incompatible; use a matching OffGrid version", version)
		}
		if _, err = tx.Exec(controlSchema); err != nil {
			return err
		}
		return tx.Commit()
	}
	if err != sql.ErrNoRows {
		return err
	}
	tasks, manifest, err := readLegacyTasks(directory)
	if err != nil {
		return err
	}
	_, err = tx.Exec(`CREATE TABLE agent_tasks (id TEXT PRIMARY KEY, actor TEXT NOT NULL, snapshot BLOB NOT NULL, event_floor INTEGER NOT NULL DEFAULT 0);
CREATE TABLE agent_task_events (sequence INTEGER PRIMARY KEY AUTOINCREMENT, task_id TEXT NOT NULL REFERENCES agent_tasks(id), status TEXT NOT NULL, recorded_at TEXT NOT NULL, payload BLOB);
CREATE INDEX agent_task_event_order ON agent_task_events(task_id,sequence);
CREATE TABLE agent_migrations(version INTEGER PRIMARY KEY, manifest BLOB NOT NULL)`)
	if err != nil {
		return err
	}
	if _, err = tx.Exec(controlSchema); err != nil {
		return err
	}
	for _, task := range tasks {
		if err = putTaskTransaction(tx, task); err != nil {
			return err
		}
	}
	var count int
	if err = tx.QueryRow(`SELECT COUNT(*) FROM agent_tasks`).Scan(&count); err != nil {
		return err
	}
	if count != len(tasks) {
		return fmt.Errorf("agent migration count mismatch")
	}
	var integrity string
	if err = tx.QueryRow(`PRAGMA integrity_check`).Scan(&integrity); err != nil {
		return err
	}
	if integrity != "ok" {
		return fmt.Errorf("agent migration integrity check failed")
	}
	recovery, err := json.Marshal(struct {
		Format          int              `json:"format"`
		Created         time.Time        `json:"created_at"`
		Sources         []taskImportFile `json:"sources"`
		LegacyOwnership string           `json:"legacy_ownership"`
	}{1, time.Now().UTC(), manifest, "Unowned records remain local-admin only; originals retained in agent_tasks."})
	if err != nil {
		return err
	}
	if _, err = tx.Exec(`INSERT INTO agent_schema VALUES(1, ?, ?)`, taskSchemaVersion, recovery); err != nil {
		return err
	}
	return tx.Commit()
}

func putTaskTransaction(tx *sql.Tx, task *Task) error {
	if err := validateStoredTask(task); err != nil {
		return err
	}
	data, err := json.Marshal(task)
	if err != nil {
		return err
	}
	if err = reserveTaskWriter(tx); err != nil {
		return err
	}
	if err = rejectDeletedProfile(tx, task.Config); err != nil {
		return err
	}
	var previous []byte
	err = tx.QueryRow(`SELECT snapshot FROM agent_tasks WHERE id=?`, task.ID).Scan(&previous)
	if err != nil && err != sql.ErrNoRows {
		return err
	}
	if _, err = tx.Exec(`INSERT INTO agent_tasks(id,actor,snapshot) VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET actor=excluded.actor,snapshot=excluded.snapshot`, task.ID, task.Actor, data); err != nil {
		return err
	}
	if err = syncControlWork(tx, task); err != nil {
		return err
	}
	if err = syncControlWorker(tx, task); err != nil {
		return err
	}
	if err = syncConversationTurn(tx, task); err != nil {
		return err
	}
	if err = syncControlResult(tx, task); err != nil {
		return err
	}
	if err = syncControlChanges(tx, task); err != nil {
		return err
	}
	if !bytes.Equal(previous, data) {
		return appendTaskActivity(tx, task, data)
	}
	return err
}

// reserveTaskWriter starts a write transaction before reading the previous
// snapshot. A deferred read followed by another connection's commit cannot be
// promoted to a writer in WAL mode, even with busy_timeout. The UPDATE reserves
// the writer without matching rows: rewriting an existing task merely to lock
// the database duplicates large snapshot writes and fires UPDATE triggers.
func reserveTaskWriter(tx *sql.Tx) error {
	_, err := tx.Exec(`UPDATE agent_tasks SET id=id WHERE 0`)
	return err
}

func persistTask(directory string, task *Task) error {
	db, err := openTaskDatabase(directory)
	if err != nil {
		return err
	}
	defer db.Close()
	tx, err := db.Begin()
	if err != nil {
		return err
	}
	defer tx.Rollback()
	if err = putTaskTransaction(tx, task); err != nil {
		return err
	}
	return tx.Commit()
}

func loadTaskDatabase(directory string) ([]*Task, error) {
	db, err := openTaskDatabase(directory)
	if err != nil {
		return nil, err
	}
	defer db.Close()
	if err = initializeTaskDatabase(db, directory); err != nil {
		return nil, err
	}
	if err = validateTaskActivityDatabase(db); err != nil {
		return nil, err
	}
	rows, err := db.Query(`SELECT id, actor, snapshot FROM agent_tasks ORDER BY id`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	tasks := []*Task{}
	for rows.Next() {
		var id, actor string
		var data []byte
		if err = rows.Scan(&id, &actor, &data); err != nil {
			return nil, err
		}
		var task Task
		if err = json.Unmarshal(data, &task); err != nil {
			return nil, fmt.Errorf("invalid agent snapshot %s", id)
		}
		if err = validateStoredTask(&task); err != nil {
			return nil, err
		}
		if task.ID != id || task.Actor != actor {
			return nil, fmt.Errorf("agent snapshot ownership mismatch: %s", id)
		}
		tasks = append(tasks, &task)
	}
	return tasks, rows.Err()
}
