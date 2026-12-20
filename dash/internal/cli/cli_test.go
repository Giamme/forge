package cli

import (
	"bytes"
	"strings"
	"testing"
)

func TestEveryCommandAnswersHelp(t *testing.T) {
	for _, args := range [][]string{{"--help"}, {"open", "--help"}, {"stop", "-h"}, {"theme", "check", "--help"}, {"serve", "--help"}} {
		var out, errs bytes.Buffer
		if code := Main(args, &out, &errs); code != 0 || errs.Len() != 0 {
			t.Errorf("%q: exit %d, %q", args, code, errs.String())
		}
		if strings.Contains(out.String(), `\n`) {
			t.Errorf("%q: a literal \\n in the help: %q", args, out.String())
		}
		want := "usage: forge dash"
		if args[0] == "serve" {
			want = "usage: forge-dash serve"
		}
		if !strings.HasPrefix(out.String(), want) {
			t.Errorf("%q: %q", args, out.String())
		}
	}
}
