//go:build windows && amd64

package computer

import (
	"encoding/json"
	"os"
	"testing"
)

func TestPolicyMenuFocusMustBelongToTheLaunchingDesktop(t *testing.T) {
	parents := map[uint32]uint32{9: 8, 8: 7, 7: 6, 6: 1, 5: 1}
	if !policyMenuHostAncestor(9, 7, "OffGrid LLM Desktop.exe", parents) || !policyMenuHostAncestor(9, 7, "electron.exe", parents) {
		t.Fatal("main desktop window was not recognized")
	}
	if policyMenuHostAncestor(9, 5, "OffGrid LLM Desktop.exe", parents) || policyMenuHostAncestor(9, 6, "terminal.exe", parents) ||
		policyMenuHostAncestor(9, 0, "electron.exe", parents) {
		t.Fatal("unrelated window was recognized")
	}
}

func TestNativePolicyMenuUsesLocallyOwnedLabelsForEachDesktopLocale(t *testing.T) {
	raw, err := os.ReadFile("../../apps/desktop/language-registry.json")
	if err != nil {
		t.Fatal(err)
	}
	var locales map[string]struct{ Direction string }
	if err := json.Unmarshal(raw, &locales); err != nil {
		t.Fatal(err)
	}
	for locale, definition := range locales {
		w := policyMenuTranslation(locale)
		if w.heading == "" || w.ask == "" || w.scoped == "" || w.full == "" || w.settings == "" ||
			w.rtl != (definition.Direction == "rtl") || locale != "en" && w == policyMenuTranslation("en") {
			t.Fatalf("incomplete native policy text for %s", locale)
		}
	}
	for tag, base := range map[string]string{"en-CA": "en", "fr-CA": "fr", "pt-BR": "pt-br", "zh-TW": "zh-hant", "zh-CN": "zh-hans", "und": "en"} {
		if policyMenuTranslation(tag) != policyMenuTranslation(base) {
			t.Fatal("incorrect fallback for", tag)
		}
	}
}
