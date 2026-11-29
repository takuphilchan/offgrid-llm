//go:build !windows

package models

import "os"

func publishStagedGGUF(root *os.Root, stage, name string) error {
	if err := root.Link(stage, name); err != nil {
		return err
	}
	return root.Remove(stage)
}
