package main

import (
	"bufio"
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"sync"

	"github.com/takuphilchan/offgrid-llm/internal/cli"
	"github.com/takuphilchan/offgrid-llm/internal/resource"
	"github.com/takuphilchan/offgrid-llm/internal/sessions"
	"github.com/takuphilchan/offgrid-llm/pkg/api"
)

type ChatRuntime struct {
	Prepare          func(context.Context, string) error
	prepared         chan struct{}
	Context          context.Context
	StartFiles       cli.FileConversationStarter
	fileWork         sync.WaitGroup
	Files            *cli.ServiceFileConversation
	ModelName        string
	ResolvedModel    string
	ServerPort       int
	Client           *http.Client
	UseKnowledgeBase bool
	Images           []api.SessionImage
	Messages         []ChatMessage
	SessionMgr       *sessions.SessionManager
	CurrentSession   *sessions.Session
}

func (rt *ChatRuntime) Stream(input string) <-chan chatStreamMsg {
	ch := make(chan chatStreamMsg, 1)
	ctx := rt.Context
	if ctx == nil {
		ctx = context.Background()
	}
	rt.fileWork.Add(1)
	go func() {
		defer rt.fileWork.Done()
		defer close(ch)
		if rt.prepared != nil {
			select {
			case <-rt.prepared:
			case <-ctx.Done():
				return
			}
		}
		err := rt.stream(ctx, input, ch)
		select {
		case ch <- chatStreamMsg{done: err == nil, err: err}:
		case <-ctx.Done():
		}
	}()
	return ch
}

func (rt *ChatRuntime) stream(ctx context.Context, input string, ch chan<- chatStreamMsg) error {
	if rt.Files != nil {
		return rt.streamFiles(input, ch)
	}
	if err := cli.ValidateChatImageBudget(rt.Messages, rt.Images); err != nil {
		return err
	}
	userContent := api.SessionContent(input, rt.Images)

	userMessage := ChatMessage{Role: "user", Content: userContent}
	requestMessages := append(append([]ChatMessage{}, rt.Messages...), userMessage)

	reqBody := ChatCompletionRequest{
		Model:            rt.ModelName,
		ReasoningEffort:  "none",
		Messages:         requestMessages,
		Stream:           true,
		UseKnowledgeBase: rt.UseKnowledgeBase,
	}

	jsonData, err := json.Marshal(reqBody)
	if err != nil {
		return err
	}

	apiURL := fmt.Sprintf("http://localhost:%d/v1/chat/completions", rt.ServerPort)
	req, err := http.NewRequestWithContext(ctx, "POST", apiURL, bytes.NewBuffer(jsonData))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	req.Header.Set("X-OffGrid-Response-Profile", "interactive")

	resp, err := rt.Client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	if resp.StatusCode != http.StatusOK {
		body, _ := io.ReadAll(io.LimitReader(resp.Body, 4096))
		msg := strings.TrimSpace(string(body))
		if msg == "" {
			msg = http.StatusText(resp.StatusCode)
		}
		return fmt.Errorf("request failed with status %d: %s", resp.StatusCode, msg)
	}

	scanner := bufio.NewScanner(resp.Body)
	scanner.Buffer(make([]byte, 64*1024), 8*1024*1024)
	var assistantMsg strings.Builder
	complete := false
	for scanner.Scan() {
		line := scanner.Text()
		if !strings.HasPrefix(line, "data: ") {
			continue
		}

		data := strings.TrimPrefix(line, "data: ")
		if data == "[DONE]" {
			complete = true
			break
		}

		var chunk ChatCompletionChunk
		if err := json.Unmarshal([]byte(data), &chunk); err != nil || len(chunk.Error) > 0 && string(chunk.Error) != "null" {
			return fmt.Errorf("invalid or failed response stream; pending images are retained")
		}
		if len(chunk.Choices) == 0 {
			continue
		}
		if token, ok := chunk.Choices[0].Delta.Content.(string); ok {
			assistantMsg.WriteString(token)
			select {
			case ch <- chatStreamMsg{token: token}:
			case <-ctx.Done():
				return ctx.Err()
			}
		}
	}
	if err := scanner.Err(); err != nil {
		return fmt.Errorf("stream interrupted: %w", err)
	}

	if !complete {
		return fmt.Errorf("stream ended before completion; pending images are retained")
	}
	assistantText := strings.TrimSpace(assistantMsg.String())
	if assistantText == "" {
		return fmt.Errorf("the model finished without returning reply text")
	}

	rt.Messages = append(rt.Messages, userMessage, ChatMessage{
		Role:    "assistant",
		Content: assistantText,
	})

	images := rt.Images
	rt.Images = nil
	if rt.CurrentSession != nil {
		rt.CurrentSession.AddMessage("user", input)
		rt.CurrentSession.Messages[len(rt.CurrentSession.Messages)-1].Images = append([]api.SessionImage(nil), images...)
		rt.CurrentSession.AddMessage("assistant", assistantText)
		if err := rt.SessionMgr.Save(rt.CurrentSession); err != nil {
			return fmt.Errorf("response received, but failed to save session: %w", err)
		}
	}

	return nil
}

func (rt *ChatRuntime) Clear() error {
	if rt.Files != nil {
		return fmt.Errorf("this conversation has retained sources; use /exit and start a new file conversation to keep its history intact")
	}
	rt.Messages = []ChatMessage{}
	rt.Images = nil
	if rt.CurrentSession != nil {
		rt.CurrentSession.Messages = []sessions.Message{}
		return rt.SessionMgr.Save(rt.CurrentSession)
	}
	return nil
}

func (rt *ChatRuntime) StatusText() string {
	var b strings.Builder
	fmt.Fprintf(&b, "Model: %s\n", rt.ResolvedModel)
	fmt.Fprintf(&b, "Messages: %d (%d user, %d assistant)\n", len(rt.Messages), (len(rt.Messages)+1)/2, len(rt.Messages)/2)
	if rt.CurrentSession != nil {
		fmt.Fprintf(&b, "Session: %s\n", rt.CurrentSession.Name)
	}
	if rt.UseKnowledgeBase {
		b.WriteString("RAG: enabled\n")
	} else {
		b.WriteString("RAG: disabled\n")
	}
	if sysInfo, err := resource.DetectResources(); err == nil {
		if sysInfo.GPUAvailable {
			fmt.Fprintf(&b, "GPU: %s\n", sysInfo.GPUName)
		} else {
			fmt.Fprintf(&b, "Device: CPU (%d cores)\n", sysInfo.CPUCores)
		}
	}
	return strings.TrimSpace(b.String())
}
