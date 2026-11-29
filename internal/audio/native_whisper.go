package audio

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

const whisperPipeMagic uint32 = 0x3157474f

func nativeWhisperWAV(b []byte) bool {
	return len(b) >= 44 && string(b[:4]) == "RIFF" && string(b[8:16]) == "WAVEfmt " && binary.LittleEndian.Uint32(b[16:20]) == 16 && binary.LittleEndian.Uint32(b[20:24]) == 0x00010001 && binary.LittleEndian.Uint32(b[24:28]) == 16000 && binary.LittleEndian.Uint32(b[32:36]) == 0x00100002 && string(b[36:40]) == "data"
}

// A managed package lease owns this worker, including its model memory. Requests
// are serialized; cancellation kills and reaps only this child before reuse.
// PackageRuntime releases both native leases after its existing idle deadline.
type nativeWhisper struct {
	path   string
	gate   chan struct{}
	proc   *workerProcess
	closed bool
}

func newNativeWhisper(cli string) *nativeWhisper {
	if cli == "" {
		return nil
	}
	name := "offgrid-whisper-worker"
	if runtime.GOOS == "windows" {
		name += ".exe"
	}
	path := filepath.Join(filepath.Dir(cli), name)
	if info, err := os.Lstat(path); err != nil || !info.Mode().IsRegular() {
		return nil
	}
	return &nativeWhisper{path: path, gate: make(chan struct{}, 1)}
}

func (w *nativeWhisper) stop() {
	if w.proc == nil {
		return
	}
	p := w.proc
	w.proc = nil
	_ = p.stdin.Close()
	_ = p.cmd.Process.Kill()
	_ = p.cmd.Wait()
}
func (w *nativeWhisper) close() {
	w.gate <- struct{}{}
	defer func() { <-w.gate }()
	w.closed = true
	w.stop()
}

// Leave capacity for playback, the UI and the chat service. Both the CLI
// and the resident worker pass this same limit to Whisper and OpenBLAS.
func whisperThreads(available int) int {
	return max(1, min(available, 8, max(4, (available+1)/2)))
}

func availableWhisperThreads() int {
	return whisperThreads(min(runtime.NumCPU(), runtime.GOMAXPROCS(0)))
}

func (w *nativeWhisper) start(model string) error {
	threads := availableWhisperThreads()
	cmd := exec.Command(w.path, model, fmt.Sprint(threads))
	hideSpeechWindow(cmd)
	cmd.Env = append(os.Environ(), "OFFGRID_WHISPER_REUSE_LANGUAGE_ENCODER=1", "OPENBLAS_NUM_THREADS="+fmt.Sprint(threads), "LD_LIBRARY_PATH="+filepath.Dir(w.path)+":"+os.Getenv("LD_LIBRARY_PATH"))
	cmd.Stderr = io.Discard // Never copy private transcripts into logs.
	stdin, err := cmd.StdinPipe()
	if err != nil {
		return err
	}
	stdout, err := cmd.StdoutPipe()
	if err != nil {
		_ = stdin.Close()
		return err
	}
	if err = startSpeechProcess(cmd); err != nil {
		_ = stdin.Close()
		_ = stdout.Close()
		return err
	}
	w.proc = &workerProcess{cmd: cmd, stdin: stdin, reader: bufio.NewReader(stdout), model: model}
	return nil
}
func (w *nativeWhisper) transcribe(ctx context.Context, req TranscriptionRequest, model string) (*TranscriptionResponse, error) {
	ctx, cancel := context.WithTimeout(ctx, 5*time.Minute)
	defer cancel()
	select {
	case w.gate <- struct{}{}:
	case <-ctx.Done():
		return nil, ctx.Err()
	}
	defer func() { <-w.gate }()
	if err := ctx.Err(); err != nil {
		return nil, err
	}
	if w.closed {
		return nil, fmt.Errorf("speech runtime is closed")
	}
	if len(req.Language) > 32 || len(req.Prompt) > 16384 {
		return nil, fmt.Errorf("speech request exceeds protocol limits")
	}
	audio, err := io.ReadAll(io.LimitReader(req.File, (32<<20)+1))
	if err != nil {
		return nil, err
	}
	if len(audio) < 44 || len(audio) > 32<<20 || string(audio[:4]) != "RIFF" || string(audio[8:12]) != "WAVE" {
		return nil, fmt.Errorf("native speech worker requires WAV audio up to 32 MiB")
	}
	if w.proc != nil && w.proc.model != model {
		w.stop()
	}
	if w.proc == nil {
		if err := w.start(model); err != nil {
			return nil, err
		}
	}
	p := w.proc
	type result struct {
		response *TranscriptionResponse
		err      error
	}
	done := make(chan result, 1)
	go func() {
		var header bytes.Buffer
		for _, value := range []uint32{whisperPipeMagic, uint32(len(req.Language)), uint32(len(req.Prompt)), uint32(len(audio))} {
			_ = binary.Write(&header, binary.LittleEndian, value)
		}
		if _, err := io.Copy(p.stdin, io.MultiReader(&header, strings.NewReader(req.Language), strings.NewReader(req.Prompt), bytes.NewReader(audio))); err != nil {
			done <- result{err: err}
			return
		}
		response, err := readWhisperResponse(p.reader)
		done <- result{response, err}
	}()
	select {
	case <-ctx.Done():
		w.stop()
		<-done
		return nil, ctx.Err()
	case result := <-done:
		if result.err != nil {
			w.stop()
			return nil, fmt.Errorf("speech worker stopped or returned an invalid response: %w", result.err)
		}
		return result.response, nil
	}
}

func readWhisperResponse(reader io.Reader) (*TranscriptionResponse, error) {
	var header [3]uint32
	if err := binary.Read(reader, binary.LittleEndian, &header); err != nil {
		return nil, err
	}
	if header[0] != whisperPipeMagic || header[1] > 32 || header[2] > 8192 {
		return nil, fmt.Errorf("invalid speech frame")
	}
	language := make([]byte, header[1])
	if _, err := io.ReadFull(reader, language); err != nil {
		return nil, err
	}
	response := &TranscriptionResponse{Language: string(language)}
	var text strings.Builder
	total := uint32(0)
	for i := uint32(0); i < header[2]; i++ {
		var segment [3]uint32
		if err := binary.Read(reader, binary.LittleEndian, &segment); err != nil {
			return nil, err
		}
		if segment[2] > 1<<20 || total+segment[2] > 1<<20 || segment[1] < segment[0] {
			return nil, fmt.Errorf("invalid speech segment")
		}
		total += segment[2]
		body := make([]byte, segment[2])
		if _, err := io.ReadFull(reader, body); err != nil {
			return nil, err
		}
		clean := whisperSpeechText(string(body))
		if strings.TrimSpace(clean) == "" {
			continue
		}
		text.WriteString(clean)
		response.Segments = append(response.Segments, Segment{ID: int(i), Start: float64(segment[0]) / 1000, End: float64(segment[1]) / 1000, Text: clean})
	}
	response.Text = strings.TrimSpace(text.String())
	return response, nil
}
