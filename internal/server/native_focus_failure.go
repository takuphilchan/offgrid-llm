package server

import (
	"context"
	"errors"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
	"github.com/takuphilchan/offgrid-llm/internal/computer"
)

// For an explicit window focus, the native supervisor validates the target and
// grant before calling the OS. An ambiguous foreground transition has its own
// uncertain outcome. Never infer a result from transport loss or provider text.
func nativeFocusFailure(err error) *agents.ToolFailure {
	if errors.Is(err, computer.ErrUncertain) || errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return nil
	}
	failure := &agents.ToolFailure{Cause: err}
	switch {
	case errors.Is(err, computer.ErrFocusDenied):
		failure.Code, failure.Message = "computer_focus_denied", "Windows declined the request to bring the selected window to the front."
	case errors.Is(err, computer.ErrStaleObservation):
		failure.Code, failure.Message = "computer_stale_observation", "The selected window changed before OffGrid could bring it to the front."
	case errors.Is(err, computer.ErrControlScope):
		failure.Code, failure.Message = "computer_scope_violation", "OffGrid lost access to the selected window before it could bring it to the front."
	case errors.Is(err, computer.ErrControlApproval), errors.Is(err, computer.ErrProhibitedAction):
		failure.Code, failure.Message = "computer_focus_not_permitted", "The selected window could not be brought to the front with the current access."
	case errors.Is(err, computer.ErrInvalidControl):
		failure.Code, failure.Message = "computer_invalid_action", "OffGrid could not identify the selected window to bring it to the front."
	default:
		return nil
	}
	return failure
}
