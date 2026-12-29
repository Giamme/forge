package main

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func TestReadGroundTakesAColourAndNothingElse(t *testing.T) {
	for raw, want := range map[string]ground{
		"forge:ground:#ebeeeb":        {Colour: "#ebeeeb"},
		"forge:ground:#090c0b:system": {Colour: "#090c0b", System: true},
	} {
		if got, ok := readGround(raw); !ok || got != want {
			t.Errorf("%q: %+v, %v", raw, got, ok)
		}
	}
	for _, raw := range []string{"", "wails:drag", "forge:ground:", "forge:ground:red", "forge:ground:#ebe", "forge:ground:#EBEEEB",
		"forge:ground:#ebeeeb:else", "forge:ground:#ebeeeb\n", "forge:ground:url(#ebeeeb)"} {
		if got, ok := readGround(raw); ok {
			t.Errorf("%q: read as %+v", raw, got)
		}
	}
}

func TestTheWindowOpensInTheColourThePageHadLast(t *testing.T) {
	light, dark := ground{Colour: groundLight, System: true}, ground{Colour: groundDark, System: true}
	own := ground{Colour: "#3a2f55"}
	followed := ground{Colour: "#3a2f55", System: true}
	for _, c := range []struct {
		name        string
		kept        ground
		dark, known bool
		want        ground
	}{
		{"a theme that is always dark", own, false, true, own},
		{"a theme that goes with the system, which is as it was", followed, true, true, followed},
		{"one whose system turned light since", followed, false, true, light},
		{"one whose system turned dark since", light, true, true, dark},
		{"one whose system does not say", light, false, false, light},
		{"the first time, on a light system", ground{}, false, true, light},
		{"the first time, on a dark one", ground{}, true, true, dark},
		{"the first time, where the system does not say", ground{}, false, false, dark},
	} {
		if got := c.kept.opening(c.dark, c.known); got != c.want {
			t.Errorf("%s: %+v, want %+v", c.name, got, c.want)
		}
	}
	if c := light.rgba(); c.Red != 0xeb || c.Green != 0xee || c.Blue != 0xeb || c.Alpha != 255 {
		t.Errorf("%+v", c)
	}
}

// The system draws its dialogs beside the page as light or as dark as that is, and is told so only when it turns.
func TestTheSystemsPartsGoWithThePage(t *testing.T) {
	w := tryDesktop("darwin")
	w.size.Ground = ground{Colour: groundDark} // the window opened in it, and nothing is said of the system's parts yet
	for _, c := range []struct{ says, does string }{
		{"#090c0b", "dark"},
		{"#090c0b", ""},
		{"#101418", "paint #101418"}, // another theme, and dark too
		{"#ebeeeb", "light | paint #ebeeeb"},
		{"#ebeeeb:system", "light as the system"},
		{"#090c0b:system", "dark as the system | paint #090c0b"}, // the system has turned
		{"#090c0b", "dark"},
	} {
		w.hear(messageGround+c.says, nil)
		if did := w.done(); did != c.does {
			t.Errorf("%s: %q, want %q", c.says, did, c.does)
		}
	}
}

// The window cannot read the page's theme before the page is there, so it has the two grounds of the app's
// own theme by heart.
func TestTheGroundsAreThoseOfTheAppsOwnTheme(t *testing.T) {
	data, err := os.ReadFile(filepath.Join("..", "web", "src", "theme", "tokens.json"))
	if err != nil {
		t.Fatal(err)
	}
	var tokens struct {
		Color struct {
			Tokens []struct {
				Name  string          `json:"name"`
				Value json.RawMessage `json:"value"`
			} `json:"tokens"`
		} `json:"color"`
	}
	if err := json.Unmarshal(data, &tokens); err != nil {
		t.Fatal(err)
	}
	var desk struct{ Dark, Light string }
	for _, token := range tokens.Color.Tokens {
		if token.Name == "desk" {
			if err := json.Unmarshal(token.Value, &desk); err != nil {
				t.Fatal(err)
			}
		}
	}
	if desk.Dark != groundDark || desk.Light != groundLight {
		t.Errorf("--fd-desk is %q and %q, and the window opens in %q and %q", desk.Dark, desk.Light, groundDark, groundLight)
	}
}
