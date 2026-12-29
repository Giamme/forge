package app

import (
	"testing"
	"time"

	"github.com/Giamme/forge/dash/internal/term"
)

func TestWhatATerminalHasToSay(t *testing.T) {
	bad := 2
	claude := term.Info{ID: "t1", Title: "claude · payments-api · opus", Harness: "claude", Dir: "/home/me/code/payments-api"}
	with := func(info term.Info, change func(*term.Info)) term.Info {
		change(&info)
		return info
	}
	for _, c := range []struct {
		news              term.News
		title, meta, lamp string
		waits             bool
	}{
		{term.News{Kind: term.NewsYou, Session: with(claude, func(i *term.Info) { i.Said = "Fix the login tests" })},
			"claude waits for you", "payments-api · Fix the login tests", "hollow-red", true},
		{term.News{Kind: term.NewsYou, Session: with(claude, func(i *term.Info) { i.Said = "Claude Code" })},
			"claude waits for you", "payments-api", "hollow-red", true},
		{term.News{Kind: term.NewsAsks, Session: with(claude, func(i *term.Info) { i.Name = "Login work" })},
			"Login work asks you something", "payments-api", "hollow-red", true},
		{term.News{Kind: term.NewsDone, Text: "npm test", Took: 130 * time.Second, Session: term.Info{ID: "t2", Title: "zsh", Dir: "/x", Folder: "/x/web"}},
			"npm test is done", "web · it took 2 min 10 s", "off", false},
		{term.News{Kind: term.NewsEnded, Session: with(claude, func(i *term.Info) { i.ExitCode = &bad })},
			"claude ended with exit 2", "payments-api", "red", false},
		{term.News{Kind: term.NewsEnded, Session: claude}, "claude ended", "payments-api", "green", false},
		{term.News{Kind: term.NewsSays, Text: "The build is done", Session: term.Info{Title: "zsh", Runs: "make", Dir: "/x"}},
			"The build is done", "make · x", "off", false},
		{term.News{Kind: term.NewsSays, Text: "Claude needs your permission", Session: with(claude, func(i *term.Info) { i.Turn = term.TurnYou })},
			"Claude needs your permission", "claude · payments-api", "hollow-red", true},
		{term.News{Kind: term.NewsRang, Session: term.Info{Title: "zsh", Dir: "/x/"}}, "zsh rang the bell", "x", "off", false},
	} {
		got := terminalNews(c.news)
		if got.Title != c.title || got.Meta != c.meta || got.Lamp != c.lamp || got.Waits != c.waits || got.ID != c.news.Session.ID {
			t.Errorf("%s: %+v", c.news.Kind, got)
		}
	}
	for d, want := range map[time.Duration]string{42 * time.Second: "42 s", 2 * time.Minute: "2 min", 65 * time.Minute: "1 h 5 min", 3 * time.Hour: "3 h"} {
		if got := lasted(d); got != want {
			t.Errorf("%v lasted %q", d, got)
		}
	}
}
