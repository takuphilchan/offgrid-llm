//go:build !windows || !amd64

package computer

import "context"

func NativeDesktopPanelHost() bool { return false }

func NativeDesktopPolicyMenu(context.Context, DesktopPolicyMenu) (string, error) {
	return "", ErrControlScope
}

func NativeDesktopTaskReview(context.Context, string, ApprovalMode) string {
	return "dismissed"
}
