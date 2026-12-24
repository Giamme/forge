package app

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"time"

	"github.com/Giamme/forge/dash/internal/chats"
	"github.com/Giamme/forge/dash/internal/forgefind"
	"github.com/Giamme/forge/dash/internal/notify"
	"github.com/Giamme/forge/dash/internal/server"
)

// program is this program's own path: a harness starts it as the tools server of an extension's chat.
func program() string {
	path, err := os.Executable()
	if err != nil {
		return ""
	}
	return path
}

// programEnv is what that server needs to find this app again: the folders its state is under, where the
// user moved them. A harness hands a server only the variables it is told to.
func programEnv() map[string]string {
	env := map[string]string{}
	for _, name := range []string{"XDG_STATE_HOME", "XDG_CONFIG_HOME", "XDG_DATA_HOME", "XDG_CACHE_HOME"} {
		if value := os.Getenv(name); value != "" {
			env[name] = value
		}
	}
	return env
}

// chatManager is Start a run's planning chat and the extensions' chats (internal/chats): `forge run
// chat` does the work. The bell tells of an answer, unless the user has the chat in front of them.
func chatManager(found forgefind.Result, hub *server.Hub, center *notify.Center) *chats.Manager {
	opts := chats.Options{Publish: hub.Publish, Gone: center.ChatGone,
		Answered: func(answer chats.Answer) {
			if hub.Subscribed()[chats.Looked+answer.Key] == 0 {
				center.ChatAnswered(notify.Answer(answer))
			}
		}}
	if reader, ok := newForgeReader(found); ok {
		opts.Forge = func(ctx context.Context, timeout time.Duration, stdin string, args ...string) (string, string, int, error) {
			out, errs, err := reader.outputIn(ctx, timeout, stdin, args...)
			var exit *exec.ExitError
			if errors.As(err, &exit) {
				return out, errs, exit.ExitCode(), nil
			}
			if err != nil {
				return out, errs, -1, err
			}
			return out, errs, 0, nil
		}
	}
	return chats.New(opts)
}
