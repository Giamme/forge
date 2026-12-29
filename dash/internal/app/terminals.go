package app

import (
	"fmt"
	"path/filepath"
	"slices"
	"strings"
	"time"
	"unicode"

	"github.com/Giamme/forge/dash/internal/notify"
	"github.com/Giamme/forge/dash/internal/term"
)

// terminalNews words what a terminal has to say to a user who does not look at it, for the bell.
func terminalNews(news term.News) notify.TerminalNews {
	s := news.Session
	who := firstOf(s.Name, s.Harness, s.Runs, s.Title)
	folder := folderName(firstOf(s.Folder, s.Dir))
	about := s.Said
	if saysNoMore(about, who, s.Harness, s.Title, folder) {
		about = ""
	}
	out := notify.TerminalNews{ID: s.ID, Meta: joined(folder, about), Lamp: "off"}
	switch news.Kind {
	case term.NewsYou:
		out.Title, out.Lamp, out.Waits = who+" waits for you", "hollow-red", true
	case term.NewsAsks:
		out.Title, out.Lamp, out.Waits = who+" asks you something", "hollow-red", true
	case term.NewsDone:
		out.Title, out.Meta = news.Text+" is done", joined(folder, "it took "+lasted(news.Took))
	case term.NewsEnded:
		out.Title, out.Lamp = who+" ended", "green"
		if s.ExitCode != nil && *s.ExitCode != 0 {
			out.Title, out.Lamp = fmt.Sprintf("%s ended with exit %d", who, *s.ExitCode), "red"
		}
	case term.NewsSays:
		out.Title, out.Meta = news.Text, joined(who, folder)
		if s.Turn == term.TurnYou || s.Turn == term.TurnAsks { // it says what it waits for
			out.Lamp, out.Waits = "hollow-red", true
		}
	case term.NewsRang:
		out.Title = who + " rang the bell"
	}
	return out
}

// saysNoMore says whether a title only repeats names the note has already: "Claude Code" of claude.
func saysNoMore(title string, names ...string) bool {
	known := []string{"code", "cli"}
	for _, name := range names {
		known = append(known, wordsOf(name)...)
	}
	for _, word := range wordsOf(title) {
		if !slices.Contains(known, word) {
			return false
		}
	}
	return true
}

func wordsOf(text string) []string {
	return strings.FieldsFunc(strings.ToLower(text), func(r rune) bool { return !unicode.IsLetter(r) && !unicode.IsNumber(r) })
}

func folderName(dir string) string { return filepath.Base(strings.TrimRight(dir, `/\`)) }

// lasted is how long something took, in two parts at most: "42 s", "2 min 10 s", "1 h 5 min".
func lasted(d time.Duration) string {
	seconds := int(d.Round(time.Second).Seconds())
	switch {
	case seconds < 60:
		return fmt.Sprintf("%d s", seconds)
	case seconds < 3600 && seconds%60 != 0:
		return fmt.Sprintf("%d min %d s", seconds/60, seconds%60)
	case seconds < 3600:
		return fmt.Sprintf("%d min", seconds/60)
	case seconds/60%60 != 0:
		return fmt.Sprintf("%d h %d min", seconds/3600, seconds/60%60)
	}
	return fmt.Sprintf("%d h", seconds/3600)
}

func joined(parts ...string) string {
	return strings.Join(slices.DeleteFunc(parts, func(p string) bool { return p == "" }), " · ")
}

func firstOf(values ...string) string {
	for _, value := range values {
		if value != "" {
			return value
		}
	}
	return ""
}
