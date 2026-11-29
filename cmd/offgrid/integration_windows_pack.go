package main

import (
	"os"
	"path/filepath"
)

// A pack follows the installed CLI when the drive letter or installation folder changes.
func windowsAgentPackEntry(id string) string {
	executable, err := os.Executable()
	if err != nil {
		return ""
	}
	return agentPackEntry(filepath.Join(filepath.Dir(executable), "agent-runtimes"), id)
}

func agentPackEntry(root, id string) string {
	var entry string
	switch id {
	case "hermes":
		entry = filepath.Join(root, id, "python", "python.exe")
	case "openclaw":
		entry = filepath.Join(root, id, "node_modules", "openclaw", "openclaw.mjs")
	default:
		return ""
	}
	if info, err := os.Stat(entry); err == nil && info.Mode().IsRegular() {
		return entry
	}
	return ""
}
