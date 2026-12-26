// Package paths resolves the folders forge and the app keep things in, the way forge resolves them.
package paths

import (
	"errors"
	"os"
	"path/filepath"
)

// xdg is $name when it holds an absolute path, else ~/<fallback>. The XDG spec says a relative value
// is invalid and must be ignored, and forge's own readers (forge_registry.registry_dir) do the same.
func xdg(name, fallback string) (string, error) {
	if value := os.Getenv(name); value != "" && filepath.IsAbs(value) {
		return value, nil
	}
	home, err := os.UserHomeDir()
	if err != nil {
		return "", err
	}
	if home == "" || !filepath.IsAbs(home) {
		return "", errors.New("the home directory is not an absolute path")
	}
	return filepath.Join(home, fallback), nil
}

// StateDir is where the app keeps its server record, log and lock: <state home>/forge/dash, beside
// forge-ui's <state home>/forge/ui.
func StateDir() (string, error) {
	base, err := xdg("XDG_STATE_HOME", filepath.Join(".local", "state"))
	if err != nil {
		return "", err
	}
	return filepath.Join(base, "forge", "dash"), nil
}

// RegistryDir is forge's run registry, <config home>/forge/runs (scripts/forge_registry.py).
func RegistryDir() (string, error) {
	base, err := xdg("XDG_CONFIG_HOME", ".config")
	if err != nil {
		return "", err
	}
	return filepath.Join(base, "forge", "runs"), nil
}

// DataDir is where a downloaded app binary goes: <data home>/forge/dash.
func DataDir() (string, error) {
	base, err := xdg("XDG_DATA_HOME", filepath.Join(".local", "share"))
	if err != nil {
		return "", err
	}
	return filepath.Join(base, "forge", "dash"), nil
}

// SetupFile is where `forge setup` keeps its answers, <config home>/forge/setup.json (scripts/forge_prefs.py).
func SetupFile() (string, error) {
	base, err := xdg("XDG_CONFIG_HOME", ".config")
	if err != nil {
		return "", err
	}
	return filepath.Join(base, "forge", "setup.json"), nil
}

// ConfigDir is where the app keeps the user's settings (theme, layouts): <config home>/forge/dash.
func ConfigDir() (string, error) {
	base, err := xdg("XDG_CONFIG_HOME", ".config")
	if err != nil {
		return "", err
	}
	return filepath.Join(base, "forge", "dash"), nil
}
