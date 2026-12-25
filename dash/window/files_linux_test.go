package main

import "testing"

func TestADragOfThePagesOwnIsLookedAtForTheAddressOfAFile(t *testing.T) {
	for list, names := range map[string]bool{
		"file:///home/ada/.ssh/id_ed25519":                       true,
		"http://127.0.0.1:4777/#/home\r\nfile:///etc/passwd\r\n": true,
		"# a remark\nFILE:/etc/passwd":                           true,
		" \t file:///etc/passwd":                                 true,
		"\u2003\u00a0file:///etc/passwd":                         true,
		"\x00\nfile:///etc/passwd":                               true,
		"\xff\xfefile:///etc/passwd":                             true,

		"":                                      false,
		"http://127.0.0.1:4777/#/runs/all":      false,
		"https://example.org/?at=file:///x":     false,
		"https://example.org/profile:3":         false,
		"blob:http://127.0.0.1:4777/6e1c-4f":    false,
		"data:text/plain,file:":                 false,
		"mailto:ada@example.org\nprofile:ada\n": false,
	} {
		if namesFile([]byte(list)) != names {
			t.Errorf("%q: %v", list, !names)
		}
	}
}
