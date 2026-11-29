package main

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"strconv"
	"strings"
	"testing"
	"time"

	tea "github.com/charmbracelet/bubbletea"
	"github.com/charmbracelet/x/ansi"
)

func TestChatLayoutFitsNarrowTerminalAndKeepsExactModelInStatus(t *testing.T) {
	modelID := "日本語-model-with-a-very-long-exact-identity-012345678901234567890123456789"
	for _, width := range []int{20, 32, 60, 100} {
		m := newChatTUIModel(&ChatRuntime{ResolvedModel: modelID, UseKnowledgeBase: true})
		updated, _ := m.Update(tea.WindowSizeMsg{Width: width, Height: 30})
		m = updated.(chatTUIModel)
		for _, line := range strings.Split(m.View(), "\n") {
			if ansi.StringWidth(line) > width {
				t.Errorf("width %d overflow: %q", width, line)
			}
		}
		if m.rt.ResolvedModel != modelID {
			t.Fatal("display abbreviated the selected model identity")
		}
		if len(strings.Split(m.View(), "\n")) > 30 {
			t.Errorf("height overflow at %d", width)
		}
	}
}

func TestChatTranscriptFollowsContentAndKeepsReadingPosition(t *testing.T) {
	m := newChatTUIModel(&ChatRuntime{ResolvedModel: "local"})
	updated, _ := m.Update(tea.WindowSizeMsg{Width: 40, Height: 18})
	m = updated.(chatTUIModel)
	m.appendUser("hello")
	m.busy = true
	m.statusText = "Thinking"
	waiting := ansi.Strip(m.View())
	if strings.Count(waiting, "\n") >= 8 || strings.Contains(waiting, "\nOffGrid\n") || !strings.Contains(waiting, "Thinking") || strings.Count(waiting, iconChevron) != 1 {
		t.Fatal(waiting)
	}
	updated, _ = m.Update(chatStreamMsg{token: "one "})
	m = updated.(chatTUIModel)
	lines := strings.Split(ansi.Strip(m.View()), "\n")
	for i := range lines {
		lines[i] = strings.TrimRight(lines[i], " ")
	}
	if !strings.Contains(strings.Join(lines, "\n"), "OffGrid\none") || m.statusText != "Replying" {
		t.Fatal(m.View())
	}
	updated, _ = m.Update(chatStreamMsg{token: strings.Repeat("line of useful text\n", 40)})
	m = updated.(chatTUIModel)
	if !m.viewport.AtBottom() {
		t.Fatal("long answer did not follow")
	}
	updated, _ = m.Update(tea.KeyMsg{Type: tea.KeyPgUp})
	m = updated.(chatTUIModel)
	offset := m.viewport.YOffset
	updated, _ = m.Update(chatStreamMsg{token: "last"})
	m = updated.(chatTUIModel)
	if m.viewport.YOffset != offset || m.viewport.AtBottom() {
		t.Fatal("stream displaced reader")
	}
	if len(strings.Split(m.View(), "\n")) > 18 {
		t.Fatal("footer overflow")
	}
}

func TestChatExitCancelsAnOrdinaryPendingReply(t *testing.T) {
	started, stopped := make(chan struct{}), make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		_, _ = io.Copy(io.Discard, r.Body)
		w.WriteHeader(http.StatusOK)
		w.(http.Flusher).Flush()
		close(started)
		select {
		case <-r.Context().Done():
		case <-time.After(8 * time.Second):
		}
		close(stopped)
	}))
	defer server.Close()
	_, rawPort, _ := strings.Cut(server.URL[strings.LastIndex(server.URL, "/")+1:], ":")
	port, err := strconv.Atoi(rawPort)
	if err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	rt := &ChatRuntime{Context: ctx, Client: server.Client(), ServerPort: port}
	ch := rt.Stream("hello")
	select {
	case <-started:
	case <-time.After(5 * time.Second):
		t.Fatal("request not received")
	}
	cancel()
	select {
	case <-stopped:
	case <-time.After(5 * time.Second):
		t.Fatal("request continued after exit")
	}
	rt.fileWork.Wait()
	for reply := range ch {
		if reply.done {
			t.Fatal("cancelled reply marked complete")
		}
	}
}
