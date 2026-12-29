package server

import (
	"errors"
	"slices"
	"testing"
)

// The pages are told which questions are open whenever that changes. One window's answer counts, and a change that
// does not start leaves its question open.
func TestAnAIsQuestionIsOpenUntilOneWindowAnswers(t *testing.T) {
	var told []string
	var asks toolAsks
	asks.tell = func(open []ToolAsk) {
		ids := ""
		for _, ask := range open {
			ids += ask.ID
		}
		told = append(told, ids)
	}
	first, second := asks.open("a", &ToolAsk{ID: "a"}), asks.open("b", &ToolAsk{ID: "b"})
	live := asks.open("c", nil) // a live tool's call, which asks nobody
	never := func(ToolAsk) error {
		t.Error("the change was started")
		return nil
	}

	if ok, err := asks.confirm("a", "1", func(ToolAsk) error { return errors.New("no such program") }); !ok || err == nil {
		t.Errorf("a change that does not start: %v %v", ok, err)
	}
	if ok, err := asks.confirm("a", "2", func(ask ToolAsk) error {
		if again, _ := asks.confirm("a", "3", never); again || asks.answer("a", toolReply{}) {
			t.Error("another window's answer counted while the change started")
		}
		return nil
	}); !ok || err != nil {
		t.Errorf("confirmed: %v %v", ok, err)
	}
	if reply := <-first; reply.command != "2" {
		t.Errorf("the first call got %+v", reply)
	}
	if again, _ := asks.confirm("a", "4", never); again {
		t.Error("an answered question took another answer")
	}
	if !asks.answer("b", toolReply{}) || (<-second).command != "" {
		t.Error("the second question could not be declined")
	}
	if ok, _ := asks.confirm("c", "5", never); ok {
		t.Error("a live tool's call was taken for a question")
	}
	if !asks.answer("c", toolReply{}) {
		t.Error("the live tool's call took no answer")
	}
	<-live
	if want := []string{"a", "ab", "b", ""}; !slices.Equal(told, want) {
		t.Errorf("the pages were told %q, want %q", told, want)
	}
}
