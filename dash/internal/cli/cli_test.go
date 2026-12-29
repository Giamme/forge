package cli

import (
	"bytes"
	"io"
	"os"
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

func TestTheIconsOptionsThatDoNotGoTogether(t *testing.T) {
	for _, args := range [][]string{{"icon", "--once", "--remove"}, {"icon", "here"}, {"icon", "--away"}, {"open", "--keep", "--force"}} {
		var out, errs bytes.Buffer
		if code := Main(args, &out, &errs); code != 2 || errs.Len() == 0 {
			t.Errorf("%q: exit %d, %q", args, code, errs.String())
		}
	}
}

func TestNobodyIsAskedWithoutATerminal(t *testing.T) {
	null, err := os.Open(os.DevNull) // a desktop shortcut's input, and a device, as a terminal is
	if err != nil {
		t.Fatal(err)
	}
	defer null.Close()
	file, err := os.CreateTemp(t.TempDir(), "answers")
	if err != nil {
		t.Fatal(err)
	}
	defer file.Close()
	for _, in := range []*os.File{null, file} {
		if asker(in, io.Discard) != nil {
			t.Errorf("%s: a question goes to nobody", in.Name())
		}
	}
}
