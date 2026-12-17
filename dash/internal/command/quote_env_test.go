package command

import (
	"reflect"
	"testing"
)

func TestProgramEnvTurnsGitBashGlobbingOffOnWindowsOnly(t *testing.T) {
	env := []string{"PATH=/bin", "Msys=winsymlinks:nativestrict", "HOME=/h"}
	if got := ProgramEnv(env, "linux"); !reflect.DeepEqual(got, env) {
		t.Errorf("linux: %q", got)
	}
	cases := []struct {
		env  []string
		want []string
	}{
		{[]string{"PATH=/bin"}, []string{"PATH=/bin", "MSYS=noglob"}},
		// The user's own MSYS options are kept, and the last value of the name is the one it had.
		{env, []string{"PATH=/bin", "HOME=/h", "MSYS=winsymlinks:nativestrict noglob"}},
		{[]string{"MSYS=glob", "MSYS="}, []string{"MSYS=noglob"}},
	}
	for _, c := range cases {
		if got := ProgramEnv(c.env, "windows"); !reflect.DeepEqual(got, c.want) {
			t.Errorf("windows %q: %q, want %q", c.env, got, c.want)
		}
	}
}
