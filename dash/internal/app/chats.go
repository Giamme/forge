package app

import (
	"context"
	"errors"
	"os/exec"
	"time"

	"github.com/Giamme/forge/dash/internal/chats"
	"github.com/Giamme/forge/dash/internal/forgefind"
	"github.com/Giamme/forge/dash/internal/server"
)

// chatManager is Start a run's planning chat (internal/chats): `forge run chat` does the work.
func chatManager(found forgefind.Result, hub *server.Hub) *chats.Manager {
	opts := chats.Options{Publish: hub.Publish}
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
