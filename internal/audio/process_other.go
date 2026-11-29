//go:build !windows

package audio

import "os/exec"

func hideSpeechWindow(cmd *exec.Cmd)         {}
func startSpeechProcess(cmd *exec.Cmd) error { return cmd.Start() }
