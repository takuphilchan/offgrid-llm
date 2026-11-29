package main

import (
	"context"
	"fmt"
	"os"
	"strings"

	"github.com/charmbracelet/bubbles/spinner"
	"github.com/charmbracelet/bubbles/textinput"
	"github.com/charmbracelet/bubbles/viewport"
	tea "github.com/charmbracelet/bubbletea"
	"github.com/charmbracelet/lipgloss"
	"github.com/charmbracelet/x/ansi"
	"github.com/takuphilchan/offgrid-llm/internal/cli"
)

type chatStreamMsg struct {
	token string
	err   error
	done  bool
}
type chatPreparedMsg struct{ err error }

type chatTUIModel struct {
	rt              *ChatRuntime
	input           textinput.Model
	viewport        viewport.Model
	spinner         spinner.Model
	lines           []string
	busy            bool
	width           int
	height          int
	statusText      string
	streamCh        <-chan chatStreamMsg
	streamLineIndex int
	streamText      string
	pendingInput    string
	preparing       bool
	history         []string
	historyIndex    int
}

var (
	chatTextColor  = lipgloss.AdaptiveColor{Light: terminalLightText, Dark: terminalDarkText}
	chatMutedColor = lipgloss.AdaptiveColor{Light: terminalLightMuted, Dark: terminalDarkMuted}
	chatFaintColor = lipgloss.AdaptiveColor{Light: terminalLightFaint, Dark: terminalDarkFaint}
	chatTitleStyle = lipgloss.NewStyle().Bold(true).Foreground(chatTextColor)
	chatMuteStyle  = lipgloss.NewStyle().Foreground(chatMutedColor)
	chatFaintStyle = lipgloss.NewStyle().Foreground(chatFaintColor)
	chatUserStyle  = lipgloss.NewStyle().Bold(true).Foreground(chatTextColor)
	chatAIStyle    = lipgloss.NewStyle().Bold(true).Foreground(chatTextColor)
	chatErrStyle   = lipgloss.NewStyle().Bold(true).Foreground(chatTextColor)
)

func newChatTUIModel(rt *ChatRuntime) chatTUIModel {
	ti := textinput.New()
	ti.Placeholder = ""
	ti.Prompt = iconChevron + " "
	ti.PromptStyle = lipgloss.NewStyle().Foreground(chatTextColor).Bold(true)
	ti.TextStyle = lipgloss.NewStyle().Foreground(chatTextColor)
	ti.Focus()
	ti.CharLimit = 8000
	ti.Width = 80

	sp := spinner.New()
	sp.Spinner = spinner.Dot

	m := chatTUIModel{
		rt:              rt,
		preparing:       rt.Prepare != nil,
		input:           ti,
		viewport:        viewport.New(80, 20),
		spinner:         sp,
		statusText:      "Ready",
		streamLineIndex: -1,
		historyIndex:    -1,
	}

	if len(rt.Messages) > 0 {
		m.appendSystem("Loaded previous conversation")
		for _, msg := range rt.Messages {
			if msg.Role == "user" {
				userText := msg.StringContent()
				m.appendUser(userText)
				if count := msg.ImageCount(); count > 0 {
					m.appendSystem(fmt.Sprintf("%d saved image(s) included in context", count))
				}
				m.addHistory(userText)
			} else {
				m.appendAssistant(msg.StringContent())
			}
		}
	}
	if len(rt.Images) > 0 {
		m.appendSystem(cli.ChatImagesSummary(rt.Images))
	}
	return m
}

func (m chatTUIModel) Init() tea.Cmd {
	if m.rt.Prepare != nil {
		rt := m.rt
		return tea.Batch(textinput.Blink, func() tea.Msg {
			err := rt.Prepare(rt.Context, rt.ResolvedModel)
			close(rt.prepared)
			return chatPreparedMsg{err}
		})
	}
	return textinput.Blink
}

func (m chatTUIModel) Update(msg tea.Msg) (tea.Model, tea.Cmd) {
	var cmds []tea.Cmd

	switch msg := msg.(type) {
	case chatPreparedMsg:
		m.preparing = false
		if msg.err != nil && !m.busy {
			m.appendError(msg.err.Error())
		}
		return m, nil
	case tea.WindowSizeMsg:
		m.width = msg.Width
		m.height = msg.Height
		m.viewport.Width = max(1, msg.Width)
		m.input.Width = max(1, msg.Width-4)
		m.refreshViewport()

	case tea.KeyMsg:
		switch msg.String() {
		case "ctrl+c", "esc":
			return m, tea.Quit
		case "enter":
			if m.busy {
				return m, nil
			}
			input := strings.TrimSpace(m.input.Value())
			m.input.SetValue("")
			if input == "" && len(m.rt.Images) == 0 && (m.rt.Files == nil || len(m.rt.Files.Draft.Files) == 0) {
				return m, nil
			}
			m.addHistory(input)
			if strings.HasPrefix(input, "/") {
				cmd := strings.TrimPrefix(input, "/")
				return m.handleCommand(cmd)
			}
			m.appendUser(input)
			m.pendingInput = input
			m.streamText = ""
			m.streamLineIndex = -1
			m.viewport.GotoBottom()
			m.streamCh = m.rt.Stream(input)
			m.busy = true
			m.statusText = "Thinking"
			return m, tea.Batch(m.activityTick(), waitForStream(m.streamCh))
		case "pgup":
			m.viewport.PageUp()
			return m, nil
		case "pgdown":
			m.viewport.PageDown()
			return m, nil
		case "up":
			if !m.busy {
				m.previousHistory()
			}
		case "down":
			if !m.busy {
				m.nextHistory()
			}
		}

	case tea.MouseMsg:
		var cmd tea.Cmd
		m.viewport, cmd = m.viewport.Update(msg)
		return m, cmd
	case spinner.TickMsg:
		if m.busy && m.statusText != "Replying" {
			var cmd tea.Cmd
			m.spinner, cmd = m.spinner.Update(msg)
			return m, cmd
		}

	case chatStreamMsg:
		if msg.err != nil {
			m.busy = false
			m.statusText = "Ready"
			m.removeEmptyAssistantStream()
			m.appendError(msg.err.Error())
			if m.input.Value() == "" {
				m.input.SetValue(m.pendingInput)
			}
			m.streamLineIndex, m.streamCh, m.streamText, m.pendingInput = -1, nil, "", ""
			return m, nil
		}
		if msg.token != "" {
			m.streamText += cli.TerminalSafe(msg.token)
			if m.streamLineIndex >= 0 || strings.TrimSpace(m.streamText) != "" {
				m.statusText = "Replying"
				m.updateAssistantStream(m.streamText)
			}
		}
		if msg.done {
			m.busy = false
			m.statusText = "Ready"
			m.streamCh = nil
			m.streamLineIndex = -1
			m.streamText = ""
			m.pendingInput = ""
			return m, nil
		}
		return m, waitForStream(m.streamCh)
	case chatFileCommandMsg:
		m.busy = false
		m.statusText = "Ready"
		if msg.files != nil {
			if m.rt.Files == nil {
				m.appendSystem("Conversation preserved. Resume: offgrid session chat " + cli.TerminalSafe(msg.files.Name))
				m.rt.CurrentSession = msg.files.Saved
			}
			m.rt.Files = msg.files
			m.rt.Files.Draft = msg.draft
		}
		if msg.err != nil {
			m.appendError(msg.err.Error())
		} else {
			m.appendSystem(msg.message)
		}
		return m, nil
	}

	var cmd tea.Cmd
	m.input, cmd = m.input.Update(msg)
	cmds = append(cmds, cmd)
	return m, tea.Batch(cmds...)
}

func (m chatTUIModel) View() string {
	width := m.width
	if width <= 0 {
		width = 80
	}
	header := "OffGrid Chat"
	if m.rt.UseKnowledgeBase {
		header += " + Knowledge"
	}
	header = chatTitleStyle.Render(header)
	if model := strings.Join(strings.Fields(cli.TerminalSafe(m.rt.ResolvedModel)), " "); model != "" {
		header += "  " + chatMuteStyle.Render(model)
	}
	parts := []string{ansi.Truncate(header, width, "…"), ""}
	if len(m.lines) > 0 {
		parts = append(parts, m.viewport.View())
	}
	if m.busy {
		if m.statusText != "Replying" {
			status := m.statusText
			if m.preparing {
				status = "Preparing model"
			}
			if m.animate() {
				status = m.spinner.View() + " " + status
			}
			parts = append(parts, "", chatMuteStyle.Render(ansi.Truncate(status, width, "…")))
		}
		// Keep a new draft visible as soon as the user types during a reply.
		if m.input.Value() != "" {
			parts = append(parts, "", m.input.View())
		}
		return strings.Join(parts, "\n")
	}
	footer := "/help commands   Ctrl+C exit"
	if m.preparing {
		footer = "Preparing model"
	} else if m.viewport.TotalLineCount() > m.viewport.Height && width >= 50 {
		footer += "   PgUp/PgDn scroll"
	}
	if len(m.lines) > 0 {
		parts = append(parts, "")
	}
	parts = append(parts, m.input.View(), chatMuteStyle.Render(ansi.Truncate(footer, width, "…")))
	return strings.Join(parts, "\n")
}

func (m chatTUIModel) animate() bool {
	return os.Getenv("OFFGRID_ANIMATIONS") != "0" && os.Getenv("TERM") != "dumb"
}

func (m chatTUIModel) activityTick() tea.Cmd {
	if m.animate() {
		return m.spinner.Tick
	}
	return nil
}

func (m chatTUIModel) handleCommand(cmd string) (tea.Model, tea.Cmd) {
	if isFileChatCommand(cmd) {
		m.busy = true
		m.statusText = "Preparing files..."
		return m, tea.Batch(m.activityTick(), m.rt.fileCommand(cmd))
	}
	if handled, message, err := cli.ChatImageCommand(cmd, &m.rt.Images); handled {
		if err != nil {
			m.appendError(err.Error())
		} else {
			m.appendSystem(message)
		}
		return m, nil
	}
	switch strings.ToLower(strings.TrimSpace(cmd)) {
	case "exit", "quit", "q":
		return m, tea.Quit
	case "help", "?":
		m.appendSystem("Commands: /help, /status, /clear, /rag, /image PATH, /images, /remove-image [N|all], /exit")
		if m.rt.Files != nil || m.rt.StartFiles != nil {
			m.appendSystem("Files: /attach PATH, /attachments, /preview-attachment N [unit], /attachment-text-only N, /remove-attachment N|all, /retry-attachment N, /use-attachment ID")
		}
	case "status":
		m.appendSystem(m.rt.StatusText())
	case "clear":
		if err := m.rt.Clear(); err != nil {
			m.appendError(fmt.Sprintf("failed to clear session: %v", err))
		} else {
			m.lines = nil
			m.appendSystem("Conversation cleared")
		}
	case "rag":
		m.rt.UseKnowledgeBase = !m.rt.UseKnowledgeBase
		if m.rt.UseKnowledgeBase {
			m.appendSystem("Knowledge Base enabled")
		} else {
			m.appendSystem("Knowledge Base disabled")
		}
	default:
		m.appendError("unknown command: /" + cmd)
	}
	return m, nil
}

func (m *chatTUIModel) appendUser(text string) {
	m.appendLine(chatUserStyle.Render(iconChevron) + " " + cli.TerminalSafe(text))
}

func (m *chatTUIModel) appendAssistant(text string) {
	m.appendLine(chatAIStyle.Render("OffGrid") + "\n" + cli.TerminalSafe(text))
}

func (m *chatTUIModel) updateAssistantStream(text string) {
	if m.streamLineIndex < 0 {
		m.streamLineIndex = len(m.lines)
		m.lines = append(m.lines, "")
	}
	m.lines[m.streamLineIndex] = chatAIStyle.Render("OffGrid") + "\n" + text
	m.refreshViewport()
}

func (m *chatTUIModel) removeEmptyAssistantStream() {
	if strings.TrimSpace(m.streamText) != "" {
		return
	}
	if m.streamLineIndex < 0 || m.streamLineIndex >= len(m.lines) {
		return
	}
	m.lines = append(m.lines[:m.streamLineIndex], m.lines[m.streamLineIndex+1:]...)
	m.streamLineIndex = -1
	m.streamText = ""
	m.refreshViewport()
}

func (m *chatTUIModel) appendSystem(text string) {
	m.appendLine(chatMuteStyle.Render(cli.TerminalSafe(text)))
}

func (m *chatTUIModel) appendError(text string) {
	m.appendLine(chatErrStyle.Render("Error: " + cli.TerminalSafe(text)))
}

func (m *chatTUIModel) appendLine(text string) {
	m.lines = append(m.lines, text)
	m.refreshViewport()
}

func (m *chatTUIModel) refreshViewport() {
	follow := m.viewport.AtBottom()
	m.viewport.SetContent(ansi.Wrap(strings.Join(m.lines, "\n\n"), max(1, m.viewport.Width), ""))
	m.viewport.Height = max(1, min(m.viewport.TotalLineCount(), m.height-5))
	if follow {
		m.viewport.GotoBottom()
	} else {
		m.viewport.SetYOffset(m.viewport.YOffset)
	}
}

func (m *chatTUIModel) addHistory(input string) {
	if len(m.history) == 0 || m.history[len(m.history)-1] != input {
		m.history = append(m.history, input)
	}
	m.historyIndex = len(m.history)
}

func (m *chatTUIModel) previousHistory() {
	if len(m.history) == 0 {
		return
	}
	if m.historyIndex < 0 || m.historyIndex > len(m.history) {
		m.historyIndex = len(m.history)
	}
	if m.historyIndex > 0 {
		m.historyIndex--
	}
	m.input.SetValue(m.history[m.historyIndex])
	m.input.CursorEnd()
}

func (m *chatTUIModel) nextHistory() {
	if len(m.history) == 0 || m.historyIndex < 0 {
		return
	}
	if m.historyIndex < len(m.history)-1 {
		m.historyIndex++
		m.input.SetValue(m.history[m.historyIndex])
		m.input.CursorEnd()
		return
	}
	m.historyIndex = len(m.history)
	m.input.SetValue("")
}

func waitForStream(ch <-chan chatStreamMsg) tea.Cmd {
	return func() tea.Msg {
		msg, ok := <-ch
		if !ok {
			return chatStreamMsg{done: true}
		}
		return msg
	}
}

func runChatTUI(ctx context.Context, rt *ChatRuntime) error {
	ctx, cancel := context.WithCancel(ctx)
	defer func() { cancel(); rt.fileWork.Wait() }()
	rt.Context = ctx
	if rt.Prepare != nil {
		rt.prepared = make(chan struct{})
	}
	if rt.Files != nil {
		rt.Files.Context = ctx
	}
	program := tea.NewProgram(newChatTUIModel(rt), tea.WithAltScreen(), tea.WithContext(ctx))
	_, err := program.Run()
	return err
}

func shouldUseChatTUI() bool {
	if os.Getenv("OFFGRID_PLAIN") == "1" || os.Getenv("TERM") == "dumb" || strings.EqualFold(os.Getenv("OFFGRID_TUI"), "0") {
		return false
	}
	stdin, err := os.Stdin.Stat()
	if err != nil || stdin.Mode()&os.ModeCharDevice == 0 {
		return false
	}
	stdout, err := os.Stdout.Stat()
	return err == nil && stdout.Mode()&os.ModeCharDevice != 0
}
