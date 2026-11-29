package main

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"os"
	"time"

	"github.com/takuphilchan/offgrid-llm/internal/cli"
	"github.com/takuphilchan/offgrid-llm/internal/config"
	"github.com/takuphilchan/offgrid-llm/internal/resource"
	"github.com/takuphilchan/offgrid-llm/internal/serviceclient"
)

// The executable supplies OS capabilities; parsing, requests, and persistence
// remain in the internal CLI command.
func osInteractiveDependencies() cli.InteractiveDependencies {
	return cli.InteractiveDependencies{
		DownloadHF:     runModelDownload,
		EnsureServer:   ensureOffgridServerRunning,
		StartServer:    startOffgridServerInBackground,
		EnsureLlama:    ensureLlamaServerRunning,
		StartLlama:     startLlamaServerInBackground,
		ReadLlamaPort:  config.ReadLlamaPort,
		WaitModelReady: waitForModelReady,
		Wait: func(ctx context.Context, seconds int) error {
			timer := time.NewTimer(time.Duration(seconds) * time.Second)
			defer timer.Stop()
			select {
			case <-timer.C:
				return nil
			case <-ctx.Done():
				return ctx.Err()
			}
		},
		ReadDir:      os.ReadDir,
		ShouldUseTUI: shouldUseChatTUI,
		ModelPreparer: func(ctx context.Context, port int) (func(context.Context, string) error, error) {
			client, err := serviceclient.New(fmt.Sprintf("http://127.0.0.1:%d", port), os.Getenv("OFFGRID_API_KEY"), httpClientLong)
			if err != nil {
				return nil, err
			}
			identity, err := client.Identity(ctx)
			var legacy *serviceclient.Error
			if errors.As(err, &legacy) && legacy.Status == http.StatusNotFound {
				return nil, nil
			}
			if err != nil {
				return nil, err
			}
			if identity.Supports("selected-model-preparation-v1") {
				return client.PrepareSelectedModel, nil
			}
			return nil, nil
		},
		RunTUI: func(ctx context.Context, state *cli.InteractiveTUIState) error {
			runtime := &ChatRuntime{
				Prepare:          state.Prepare,
				StartFiles:       state.StartFiles,
				Files:            state.Files,
				ModelName:        state.ModelName,
				ResolvedModel:    state.ResolvedModel,
				ServerPort:       state.ServerPort,
				Client:           state.Client,
				UseKnowledgeBase: state.UseKnowledgeBase,
				Images:           state.Images,
				Messages:         state.Messages,
				SessionMgr:       state.SessionMgr,
				CurrentSession:   state.CurrentSession,
			}
			defer func() {
				state.Files = runtime.Files
				state.Messages = runtime.Messages
				state.Images = runtime.Images
				state.UseKnowledgeBase = runtime.UseKnowledgeBase
			}()
			return runChatTUI(ctx, runtime)
		},
		IsEmbeddingModel:   isLikelyEmbeddingModel,
		EmbeddingChatError: embeddingModelChatError,
		SyncOutput:         os.Stdout.Sync,
		DetectResources:    resource.DetectResources,
	}
}

type ChatMessage = cli.ChatMessage
type ChatCompletionRequest = cli.ChatCompletionRequest
type ChatCompletionChunk = cli.ChatCompletionChunk
