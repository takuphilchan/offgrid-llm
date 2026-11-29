package main

import (
	"bytes"
	"context"
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func TestNativeLogTail(t *testing.T) {
	f := filepath.Join(t.TempDir(), "server.log")
	for _, tc := range []struct {
		input string
		n     int
		want  string
	}{
		{"", 2, ""}, {"zero\r\none\r\ntwo\r\n", 2, "one\r\ntwo\r\n"},
		{"a\nb", 1, "b"}, {"a\n\nb", 2, "\nb"}, {strings.Repeat("x", 70000) + "\ny", 1, "y"},
	} {
		if err := os.WriteFile(f, []byte(tc.input), 0600); err != nil {
			t.Fatal(err)
		}
		var b bytes.Buffer
		if err := readServiceLog(context.Background(), f, tc.n, false, &b); err != nil || b.String() != tc.want {
			t.Fatal(err, b.String())
		}
	}
}
