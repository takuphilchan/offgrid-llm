package inference

import (
	"slices"
	"testing"
	"time"
)

func TestOwnershipSnapshotDuringSlowLifecycleWork(t *testing.T) {
	cache := &ModelCache{instances: map[string]*ModelInstance{"chat": {}}}
	cache.mu.Lock()
	cache.publishOwnedIDsLocked()
	read := make(chan []string, 1)
	go func() { read <- cache.LoadedModelIDs() }()
	select {
	case ids := <-read:
		if !slices.Equal(ids, []string{"chat"}) {
			cache.mu.Unlock()
			t.Fatal("lost owned instance")
		}
		ids[0] = "modified"
	case <-time.After(time.Second):
		cache.mu.Unlock()
		t.Fatal("status reader blocked on process lifecycle lock")
	}
	cache.mu.Unlock()
	if cache.LoadedModelIDs()[0] != "chat" {
		t.Fatal("reader mutated ownership")
	}
	cache.mu.Lock()
	cache.cleanupInstance("chat")
	cache.mu.Unlock()
	if len(cache.LoadedModelIDs()) != 0 {
		t.Fatal("retired instance remains in snapshot")
	}
}
