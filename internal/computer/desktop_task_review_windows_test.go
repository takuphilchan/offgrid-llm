//go:build windows && amd64

package computer

import (
	"context"
	"strings"
	"testing"
)

func TestDesktopTaskReviewUsesExplicitChoicesAndOneLineOfSavedText(t *testing.T) {
	for locale, policy := range policyMenuLocales {
		local, ok := taskReviewLocales[locale]
		if !ok || local.task == "" || local.full == "" || local.cancel == "" {
			t.Fatal("missing task review labels", locale)
		}
		for _, mode := range []ApprovalMode{ApprovalAskEveryTime, ApprovalScopedChanges, ApprovalFullTask} {
			items := desktopTaskReviewItems(locale, "Notepad\n\t&\u202e"+strings.Repeat("記", 100), mode)
			if len(items) != 7 || items[0].choice != "" || items[1].choice != "" || len([]rune(items[1].label)) != 50 ||
				strings.ContainsAny(items[1].label, "\n\t\u202e") || items[3].choice != "task" || items[3].label != local.task ||
				items[4].choice != "session" || items[4].label != policy.fullTitle || items[4].help != policy.full || items[6].choice != "dismissed" {
				t.Fatalf("unexpected task choices: %#v", items)
			}
		}
	}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if NativeDesktopTaskReview(ctx, "test", ApprovalFullTask) != "dismissed" || desktopTaskReviewItems("en", "\u0000", ApprovalFullTask) != nil {
		t.Fatal("dismissal or empty task allowed access")
	}
}

func TestDesktopTaskReviewKeepsKeyboardMenuOnOwnerMonitor(t *testing.T) {
	bounds := consentRect{-1000, -400, -200, 400}
	cursor := desktopMenuPoint{-700, 30}
	if desktopReviewPoint(cursor, true, bounds) != cursor {
		t.Fatal("did not anchor to the owner's click")
	}
	for _, point := range []desktopMenuPoint{{-200, 0}, {0, 0}, {-2000, -1500}} {
		if got := desktopReviewPoint(point, true, bounds); got != (desktopMenuPoint{-600, 200}) {
			t.Fatal("opened away from the focused OffGrid window", got)
		}
	}
}
