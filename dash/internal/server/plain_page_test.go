package server

import (
	"io"
	"net/http"
	"os"
	"regexp"
	"runtime"
	"strings"
	"testing"
	"testing/fstest"
)

// opened is what a browser gets that opens address, with the app's token or none.
func opened(t *testing.T, address, with string) (int, string) {
	t.Helper()
	request, err := http.NewRequest(http.MethodGet, address, nil)
	if err != nil {
		t.Fatal(err)
	}
	request.Header.Set("Sec-Fetch-Mode", "navigate")
	if with != "" {
		request.Header.Set(TokenHeader, with)
	}
	response, err := http.DefaultClient.Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	body, err := io.ReadAll(response.Body)
	if err != nil {
		t.Fatal(err)
	}
	return response.StatusCode, string(body)
}

func TestAPageThatIsRefusedSaysHowToOpenTheApp(t *testing.T) {
	f := newFixture(t, nil)
	for path, want := range map[string]string{
		"/app/status":    "with the link <code>" + opensBy(runtime.GOOS) + "</code> prints",
		"/?token=an-old": "run <code>" + opensBy(runtime.GOOS) + "</code> for a new one",
	} {
		status, page := opened(t, f.http.URL+path, "")
		if status != http.StatusUnauthorized || !strings.Contains(page, want) || !strings.Contains(page, "<title>Forge</title>") {
			t.Errorf("%s: %d\n%s", path, status, page)
		}
	}
}

func TestABinaryWithoutItsPageSaysHowToBuildIt(t *testing.T) {
	f := newFixture(t, fstest.MapFS{})
	status, page := opened(t, f.http.URL, token)
	if !strings.Contains(page, "<h1>The page is not built into this binary</h1>") || !strings.Contains(page, "<code>make -C dash</code>") {
		t.Errorf("%d\n%s", status, page)
	}
}

// The plain pages have the Forge theme's colours by hand, since they come without its style sheet.
func TestThePlainPagesHaveTheThemesColours(t *testing.T) {
	tokens, err := os.ReadFile("../extensions/kit/forge-kit-tokens.css")
	if err != nil {
		t.Fatal(err)
	}
	names := map[string]string{"desk": "desk", "sheet": "module", "line": "tile-line", "strong": "ink-strong", "text": "ink-2"}
	page := plainPage("", "")
	for own, name := range names {
		theirs := regexp.MustCompile(`--fd-`+name+`: (#[0-9a-f]{6});`).FindAllStringSubmatch(string(tokens), 2)
		ours := regexp.MustCompile(`--`+own+`:(#[0-9a-f]{6})`).FindAllStringSubmatch(page, -1)
		if len(theirs) != 2 || len(ours) != 2 {
			t.Fatalf("%s: %v and %v", name, theirs, ours)
		}
		for i, theme := range []string{"dark", "light"} {
			if ours[i][1] != theirs[i][1] {
				t.Errorf("%s, %s: %s here and %s in the theme", name, theme, ours[i][1], theirs[i][1])
			}
		}
	}
}
