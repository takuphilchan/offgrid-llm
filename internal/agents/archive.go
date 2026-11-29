package agents

import (
	"database/sql"
	"errors"
	"fmt"
	"time"
)

// Archival changes presentation, never the recorded effects or execution state.
func CanArchiveTask(t *Task) bool {
	if t == nil || t.DeletedAt != nil || t.ParentID != "" || t.AdmissionHeld || t.PendingApproval != nil {
		return false
	}
	switch t.Status {
	case TaskUncertain, TaskInterrupted, TaskCompleted, TaskFailed, TaskCancelled:
		return true
	}
	return false
}

func (r *Runner) Archive(id, actor string, archived bool) (*Task, error) {
	r.mu.Lock()
	defer r.mu.Unlock()
	if _, active := r.active[id]; active || r.closing {
		return nil, ErrRunConflict
	}
	m := r.manager
	m.mu.Lock()
	defer m.mu.Unlock()
	t := m.tasks[id]
	if t == nil || t.DeletedAt != nil || (t.Actor != actor && !(t.Actor == "" && actor == "local-admin")) {
		return nil, ErrTaskNotFound
	}
	if m.storageErr != nil {
		return nil, ErrRunStorage
	}
	if !CanArchiveTask(t) {
		return nil, ErrRunConflict
	}
	for _, link := range t.ChildHistory {
		if _, active := r.active[link.ID]; active {
			return nil, ErrRunConflict
		}
		if child := m.tasks[link.ID]; child != nil && child.DeletedAt == nil {
			root := *child
			root.ParentID = ""
			if !CanArchiveTask(&root) {
				return nil, ErrRunConflict
			}
		}
	}
	if (t.ArchivedAt != nil) == archived {
		return copyTask(t)
	}
	next := *t
	next.ArchivedAt = nil
	if archived {
		now := time.Now().UTC()
		next.ArchivedAt = &now
	}
	if m.dataDir != "" {
		if err := persistArchive(m.dataDir, &next); err != nil {
			return nil, err
		}
	}
	m.tasks[id] = &next
	return copyTask(&next)
}

// An Activity entry can outlive its conversation, inbox and profile. Change
// only its archive timestamp and replay receipt in the same transaction.
func persistArchive(dir string, next *Task) error {
	db, err := openTaskDatabase(dir)
	if err != nil {
		return fmt.Errorf("%w: %v", ErrRunStorage, err)
	}
	defer db.Close()
	tx, err := db.Begin()
	if err != nil {
		return fmt.Errorf("%w: %v", ErrRunStorage, err)
	}
	defer tx.Rollback()
	var stamp any
	if next.ArchivedAt != nil {
		stamp = next.ArchivedAt.Format(time.RFC3339Nano)
	}
	var snapshot []byte
	err = tx.QueryRow(`UPDATE agent_tasks
		SET snapshot=CAST(json_patch(CAST(snapshot AS TEXT),json_object('archived_at',?)) AS BLOB)
		WHERE id=? AND actor=? RETURNING snapshot`, stamp, next.ID, next.Actor).Scan(&snapshot)
	if errors.Is(err, sql.ErrNoRows) {
		return ErrTaskNotFound
	}
	if err == nil {
		err = appendTaskActivity(tx, next, snapshot)
	}
	if err == nil {
		err = tx.Commit()
	}
	if err != nil {
		return fmt.Errorf("%w: %v", ErrRunStorage, err)
	}
	return nil
}
