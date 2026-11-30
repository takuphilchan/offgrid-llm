package server

import (
	"strings"
	"unicode"

	"github.com/takuphilchan/offgrid-llm/internal/agents"
)

func documentNameWords(value string) []string {
	words := strings.FieldsFunc(strings.ToLower(value), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsNumber(r) })
	if len(words) > 0 && words[len(words)-1] == "txt" {
		words = words[:len(words)-1]
	}
	return words
}

// Spoken names are selectors over verified saved files, never paths, UI
// addresses or grants. Do not reinterpret a destination ("save it as ...")
// or an unrelated task as a request to change the source document.
func documentReturnName(input string) (string, bool) {
	query := strings.Join(documentNameWords(input), " ")
	query = strings.TrimPrefix(query, "please ")
	for _, prefix := range []string{"could you ", "can you ", "would you "} {
		query = strings.TrimPrefix(query, prefix)
	}
	explicit := false
	for _, prefix := range []string{"take me back to ", "bring me back to ", "go back to ", "get back to ", "back to ", "return to ", "switch back to ", "switch to ", "bring back ", "resume working on ", "reopen ", "open ", "go to "} {
		if strings.HasPrefix(query, prefix) {
			query, explicit = strings.TrimPrefix(query, prefix), true
			break
		}
	}
	if !explicit && (strings.HasPrefix(query, "save ") || strings.HasPrefix(query, "rename ") || strings.HasPrefix(query, "create ")) {
		return "", false
	}
	for _, suffix := range []string{" please", " and read it back", " and read that back", " and read it aloud"} {
		query = strings.TrimSuffix(query, suffix)
	}
	if explicit {
		for _, next := range []string{" and add ", " and change ", " and replace ", " and remove ", " and read ", " then read ", " then add "} {
			if i := strings.Index(query, next); i > 0 {
				query = query[:i]
				break
			}
		}
	}
	for _, prefix := range []string{"the ", "my ", "file named ", "file called ", "document named ", "document called "} {
		query = strings.TrimPrefix(query, prefix)
	}
	return query, explicit
}

func (h *conversationHistory) selectNamedDocument(input string, config *agents.AgentConfig) {
	query, explicit := documentReturnName(input)
	if query == "" || (len(h.savedDocuments) == 0 && h.document == nil) {
		return
	}
	recency := ""
	for _, prefix := range []string{"newer ", "older ", "most recent ", "earliest "} {
		if strings.HasPrefix(query, prefix) {
			recency, query = prefix, strings.TrimPrefix(query, prefix)
			break
		}
	}
	wanted := strings.Fields(query)
	var exact, partial []verifiedNativeDocument
	for _, file := range h.savedDocuments {
		words := documentNameWords(file.name)
		if strings.Join(words, " ") == query {
			exact = append(exact, file)
			continue
		}
		if len(wanted) < 2 && !explicit {
			continue
		}
		// "workshop list" can identify "Workshop packing list". Requiring
		// complete words in order prevents arbitrary substring matches.
		i := 0
		for _, word := range words {
			if word == wanted[i] {
				i++
				if i == len(wanted) {
					partial = append(partial, file)
					break
				}
			}
		}
	}
	matches := exact
	if len(matches) == 0 {
		matches = partial
	}
	if len(matches) == 0 {
		// Returning to an app or an online subject remains an independent
		// request. Only an explicit unresolved file reference blocks dispatch.
		request := " " + strings.Join(documentNameWords(input), " ") + " "
		if !explicit || !(strings.Contains(request, " file ") || strings.Contains(request, " document ") || strings.Contains(strings.ToLower(input), ".txt") || wanted[len(wanted)-1] == "list") {
			return
		}
	}
	if len(matches) > 1 && recency != "" {
		selected, tied := matches[0], false
		latest := recency == "newer " || recency == "most recent "
		for _, file := range matches[1:] {
			if (latest && file.at.After(selected.at)) || (!latest && file.at.Before(selected.at)) {
				selected, tied = file, false
			} else if file.at.Equal(selected.at) {
				tied = true
			}
		}
		if !tied {
			matches = []verifiedNativeDocument{selected}
		}
	}
	if len(matches) != 1 {
		h.document, config.PreviousDocument = nil, nil
		config.DocumentReturnNeedsClarification = true
		return
	}
	chosen := matches[0]
	for _, read := range h.documentReads {
		if read.at.After(chosen.at) && chosen.ref.IdentifiesEditor(read.ref.Binding) {
			chosen.ref, chosen.at = read.ref, read.at
		}
	}
	h.document, h.documentAt = chosen.ref, chosen.at
}
