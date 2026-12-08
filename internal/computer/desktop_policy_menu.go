package computer

import "regexp"

// Only the owned desktop host supplies menu placement and a presentation hint.
// The private request has no field for an answer, command, label or target HWND.
type DesktopPolicyMenu struct {
	Mode   ApprovalMode `json:"mode"`
	Locale string       `json:"locale"`
	X      *int32       `json:"x"`
	Y      *int32       `json:"y"`
}

var menuLocale = regexp.MustCompile(`^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$`)

func (m DesktopPolicyMenu) Valid() bool {
	return (m.Mode == "" || m.Mode.Valid()) && len(m.Locale) <= 35 &&
		(m.Locale == "" || menuLocale.MatchString(m.Locale)) && m.X != nil && m.Y != nil
}
