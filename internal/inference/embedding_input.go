package inference

import (
	"fmt"
	"strings"
)

// parseInput converts the input (string or []string) to a slice of strings
func (e *EmbeddingEngine) parseInput(input interface{}) ([]string, error) {
	switch v := input.(type) {
	case string:
		// Single string
		return []string{v}, nil
	case []interface{}:
		// Array of mixed types - convert to strings
		texts := make([]string, len(v))
		for i, item := range v {
			str, ok := item.(string)
			if !ok {
				return nil, fmt.Errorf("input array must contain only strings, got %T at index %d", item, i)
			}
			texts[i] = str
		}
		return texts, nil
	case []string:
		// Array of strings (shouldn't happen with JSON unmarshaling, but handle it)
		return v, nil
	default:
		return nil, fmt.Errorf("input must be a string or array of strings, got %T", input)
	}
}

// ValidateInput validates that input texts are within reasonable limits
func (e *EmbeddingEngine) ValidateInput(texts []string) error {
	const maxTextLength = 8192 // Max tokens per text

	for i, text := range texts {
		// Clean the text
		text = strings.TrimSpace(text)
		if text == "" {
			return fmt.Errorf("text at index %d is empty", i)
		}

		// Check length (rough approximation: 1 token ≈ 4 chars)
		if len(text) > maxTextLength*4 {
			return fmt.Errorf("text at index %d exceeds maximum length (%d chars)", i, maxTextLength*4)
		}
	}

	return nil
}
