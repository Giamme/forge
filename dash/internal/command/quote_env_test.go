package command

import (
	"reflect"
	"testing"
)

// Git Bash keeps its own way of reading a command line, which the runner's quoting is written for:
// noglob comes out of MSYS, and the user's other options stay.
func TestProgramEnvKeepsGitBashsOwnParsingOnWindowsOnly(t *testing.T) {
	env := []string{"PATH=/bin", "Msys=winsymlinks:nativestrict noglob", "HOME=/h"}
	if got := ProgramEnv(env, "linux"); !reflect.DeepEqual(got, env) {
		t.Errorf("linux: %q", got)
	}
	cases := []struct {
		env  []string
		want []string
	}{
		{[]string{"PATH=/bin"}, []string{"PATH=/bin"}},
		{env, []string{"PATH=/bin", "HOME=/h", "MSYS=winsymlinks:nativestrict"}},
		// The last value of the name is the one the process would see.
		{[]string{"MSYS=winsymlinks", "MSYS=NOGLOB"}, nil},
		{[]string{"MSYS=noglob", "MSYS=enable_pcon"}, []string{"MSYS=enable_pcon"}},
	}
	for _, c := range cases {
		got := ProgramEnv(c.env, "windows")
		if len(got) == 0 && len(c.want) == 0 {
			continue
		}
		if !reflect.DeepEqual(got, c.want) {
			t.Errorf("windows %q: %q, want %q", c.env, got, c.want)
		}
	}
}
