package audio

import (
	"bufio"
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

// The pinned Piper CLI already supports multiple JSON requests on stdin. Keep
// one model resident under the package lease instead of reopening it per chunk.
type nativePiper struct {
	path   string
	gate   chan struct{}
	proc   *workerProcess
	closed bool
}

func newNativePiper(path string) *nativePiper {
	var pack struct {
		PiperPipe int `json:"piper_pipe"`
	}
	data, err := os.ReadFile(filepath.Join(filepath.Dir(filepath.Dir(path)), "speech-pack.json"))
	if err != nil || json.Unmarshal(data, &pack) != nil || pack.PiperPipe != 1 {
		return nil
	}
	return &nativePiper{path: path, gate: make(chan struct{}, 1)}
}

func (w *nativePiper) stop() {
	if w.proc == nil {
		return
	}
	p := w.proc
	w.proc = nil
	_ = p.stdin.Close()
	_ = p.cmd.Process.Kill()
	_ = p.cmd.Wait()
	_ = os.RemoveAll(p.dir) // Only the private directory created below.
}
func (w *nativePiper) close() {
	w.gate <- struct{}{}
	defer func() { <-w.gate }()
	w.closed = true
	w.stop()
}
func (w *nativePiper) start(args []string, key string) error {
	dir, err := os.MkdirTemp("", "offgrid-piper-*")
	if err != nil {
		return err
	}
	ok := false
	defer func() {
		if !ok {
			_ = os.RemoveAll(dir)
		}
	}()
	cmd := exec.Command(w.path, append(args, "--json-input")...)
	hideSpeechWindow(cmd)
	cmd.Env = append(os.Environ(), "LD_LIBRARY_PATH="+filepath.Dir(w.path)+":"+os.Getenv("LD_LIBRARY_PATH"))
	cmd.Stderr = io.Discard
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
	w.proc = &workerProcess{cmd: cmd, stdin: stdin, reader: bufio.NewReader(stdout), model: key, dir: dir}
	ok = true
	return nil
}
func (w *nativePiper) speak(ctx context.Context, args []string, text string) (io.Reader, error) {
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
	identity, _ := json.Marshal(args)
	key := string(identity)
	if w.proc != nil && w.proc.model != key {
		w.stop()
	}
	if w.proc == nil {
		if err := w.start(args, key); err != nil {
			return nil, err
		}
	}
	p := w.proc
	file, err := os.CreateTemp(p.dir, "reply-*.wav")
	if err != nil {
		return nil, err
	}
	output := file.Name()
	_ = file.Close()
	defer os.Remove(output)
	request, _ := json.Marshal(map[string]string{"text": text, "output_file": output})
	type result struct {
		audio []byte
		err   error
	}
	done := make(chan result, 1)
	go func() {
		if _, err := p.stdin.Write(append(request, '\n')); err != nil {
			done <- result{err: err}
			return
		}
		scanner := bufio.NewScanner(p.reader)
		scanner.Buffer(make([]byte, 4096), 32768)
		if !scanner.Scan() {
			err := scanner.Err()
			if err == nil {
				err = io.ErrUnexpectedEOF
			}
			done <- result{err: err}
			return
		}
		if strings.TrimSuffix(scanner.Text(), "\r") != output {
			done <- result{err: fmt.Errorf("invalid Piper reply identity")}
			return
		}
		// Upstream emits the acknowledgement immediately before closing its WAV
		// stream. Allow its final buffered bytes to flush, never read a partial WAV.
		deadline := time.Now().Add(time.Second)
		for {
			data, err := readPiperOutput(output)
			if err == nil && len(data) >= 44 && string(data[:4]) == "RIFF" && string(data[8:12]) == "WAVE" && uint64(binary.LittleEndian.Uint32(data[4:8]))+8 == uint64(len(data)) {
				done <- result{audio: data}
				return
			}
			if ctx.Err() != nil || time.Now().After(deadline) {
				done <- result{err: fmt.Errorf("Piper returned an incomplete WAV")}
				return
			}
			time.Sleep(time.Millisecond)
		}
	}()
	select {
	case <-ctx.Done():
		w.stop()
		<-done
		return nil, ctx.Err()
	case result := <-done:
		if result.err != nil {
			w.stop()
			return nil, result.err
		}
		return bytes.NewReader(result.audio), nil
	}
}

func readPiperOutput(path string) ([]byte, error) {
	file, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer file.Close()
	data, err := io.ReadAll(io.LimitReader(file, (64<<20)+1))
	if len(data) > 64<<20 {
		return nil, fmt.Errorf("Piper output exceeds the speech limit")
	}
	return data, err
}
