package server

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/Giamme/forge/dash/internal/command"
)

type fakeProjects struct{ opened, closed []string }

func (f *fakeProjects) Open(_ context.Context, folder string) (OpenedProject, error) {
	if folder != "/code/shop" {
		return OpenedProject{}, &command.Invalid{Detail: folder + " is not a folder on this computer"}
	}
	f.opened = append(f.opened, folder)
	return OpenedProject{ID: "0a1b2c3d", Root: folder, Name: "shop"}, nil
}

func (f *fakeProjects) Close(root string) error {
	f.closed = append(f.closed, root)
	return nil
}

func TestAFolderIsOpenedAndTakenOffTheList(t *testing.T) {
	projects := &fakeProjects{}
	f := newFixture(t, nil, func(o *Options) { o.Projects = projects; o.ReadOnly = true })
	headers := map[string]string{TokenHeader: token, "Content-Type": "application/json"}
	for _, step := range []struct {
		path, body string
		status     int
		answer     string
	}{
		{"/app/projects/open", `{"path": "/code/shop"}`, http.StatusOK, `{"id":"0a1b2c3d","root":"/code/shop","name":"shop"}`},
		{"/app/projects/open", `{"path": "/nowhere"}`, http.StatusBadRequest, `is not a folder on this computer`},
		{"/app/projects/open", `/code/shop`, http.StatusBadRequest, `send {\"path\": folder}`},
		{"/app/projects/close", `{"root": "/code/shop"}`, http.StatusOK, `{"closed":true}`},
		{"/app/projects/close", `[]`, http.StatusBadRequest, `send {\"root\": folder}`},
	} {
		response := f.do(t, http.MethodPost, step.path, headers, step.body)
		data, _ := io.ReadAll(response.Body)
		if response.StatusCode != step.status || !strings.Contains(string(data), step.answer) {
			t.Errorf("%s %s: %d %s", step.path, step.body, response.StatusCode, data)
		}
	}
	if strings.Join(projects.opened, " ") != "/code/shop" || strings.Join(projects.closed, " ") != "/code/shop" {
		t.Errorf("opened %v, closed %v", projects.opened, projects.closed)
	}
	if response := f.do(t, http.MethodPost, "/app/projects/open", map[string]string{"Content-Type": "application/json"}, `{"path": "/code/shop"}`); response.StatusCode < 400 {
		t.Errorf("without the token: %d", response.StatusCode)
	}
}
