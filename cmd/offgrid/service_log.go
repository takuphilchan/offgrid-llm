package main

import (
	"bytes"
	"context"
	"io"
	"os"
	"time"
)

// Locate the last N lines in blocks, preserving the file's original bytes.
func readServiceLog(ctx context.Context, path string, lines int, follow bool, out io.Writer) error {
	file, err := os.Open(path)
	if err != nil {
		return err
	}
	defer file.Close()
	end, err := file.Seek(0, io.SeekEnd)
	if err != nil {
		return err
	}
	buf := make([]byte, 32*1024)
	offset := end
	for offset > 0 && lines > 0 {
		if err := ctx.Err(); err != nil {
			return err
		}
		n := int(min(int64(len(buf)), offset))
		offset -= int64(n)
		if _, err = file.ReadAt(buf[:n], offset); err != nil {
			return err
		}
		part := buf[:n]
		if offset+int64(n) == end {
			part = bytes.TrimSuffix(part, []byte{'\n'})
		}
		for len(part) > 0 {
			last := bytes.LastIndexByte(part, '\n')
			if last < 0 {
				break
			}
			lines--
			if lines == 0 {
				offset += int64(last + 1)
				break
			}
			part = part[:last]
		}
	}
	if _, err = file.Seek(offset, io.SeekStart); err != nil {
		return err
	}
	for {
		if _, err = io.Copy(out, file); err != nil {
			return err
		}
		if !follow {
			return nil
		}
		select {
		case <-ctx.Done():
			return ctx.Err()
		case <-time.After(250 * time.Millisecond):
		}
		info, err := file.Stat()
		if err != nil {
			return err
		}
		pos, err := file.Seek(0, io.SeekCurrent)
		if err != nil {
			return err
		}
		if pos > info.Size() {
			if _, err = file.Seek(0, io.SeekStart); err != nil {
				return err
			}
		}
	}
}
