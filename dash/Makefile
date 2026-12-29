# The dashboard app: `make` builds bin/forge-dash, the page included, and bin/forge-dash-window, the
# app's own window (window/, a Go module of its own). Needs Go (see go.mod) and Node 22+.
#   make          the page (web/dist), the binary, stamped with forge's version, and the window
#   make window   the window only
#   make check    the page's type check, lint, tests and licences, and go vet and go test
#   make release  the programs a forge release carries, in release/: one per system, the page in each,
#                 and forge-dash-sha256.txt (`forge dash install` checks against it). No cgo, so one
#                 machine builds them all; the release workflow (npm-publish.yml) runs it
#   make dev      notes on running the page from Vite with live reload
#   make clean    remove the binary and the built page
VERSION := $(shell cat ../VERSION 2>/dev/null || echo dev)
EXE := $(if $(filter Windows_NT,$(OS)),.exe,)
BIN := bin/forge-dash$(EXE)
WINDOW := bin/forge-dash-window$(EXE)
LDFLAGS := -s -w -X github.com/Giamme/forge/dash/internal/buildinfo.ForgeVersion=$(VERSION)
# The window has no cgo either: purego loads the system's webview on Linux and macOS (-tags purego);
# production leaves the webview's developer tools out. On Windows it is a program with no console.
GOOS_HERE := $(shell go env GOOS)
window_tags = $(if $(filter windows,$(1)),production,purego production)
# A program for a Mac says for which system it was made, and WebKit keeps what came after that from its pages. The linker of
# Go 1.26 says macOS 12: no popover of an extension's page opened. It is said here on purpose, as it decides how the window
# looks too: from 26 on it has the round corners and the buttons of macOS 26, which the page leaves the room for (--corner in
# web/src/index.css). `forge dash build` and window/smoke.sh say the same.
MAC_SDK := 26.6.0
window_ldflags = -s -w$(if $(filter windows,$(1)), -H windowsgui,)$(if $(filter darwin,$(1)), -macsdk=$(MAC_SDK),)

# What a release carries (scripts/forge-dash-install.py names them the same way).
TARGETS := darwin/arm64 darwin/amd64 linux/amd64 linux/arm64 windows/amd64

.PHONY: all web build window release check dev clean

all: build window

web/node_modules: web/package-lock.json
	cd web && npm ci
	@touch $@

web: web/node_modules
	cd web && npm run build

build: web
	go build -trimpath -ldflags '$(LDFLAGS)' -o $(BIN) .

window:
	cd window && CGO_ENABLED=0 go build -trimpath -tags '$(call window_tags,$(GOOS_HERE))' \
	  -ldflags '$(call window_ldflags,$(GOOS_HERE))' -o ../$(WINDOW) .

release: web
	mkdir -p release
	for target in $(TARGETS); do \
	  os=$${target%/*}; arch=$${target#*/}; name=forge-dash-$$os-$$arch; \
	  if [ $$os = windows ]; then name=$$name.exe; fi; \
	  CGO_ENABLED=0 GOOS=$$os GOARCH=$$arch go build -trimpath -ldflags '$(LDFLAGS)' -o release/$$name . || exit 1; \
	  window=forge-dash-window-$$os-$$arch; tags='purego production'; ldflags='-s -w'; \
	  if [ $$os = windows ]; then window=$$window.exe; tags=production; ldflags='-s -w -H windowsgui'; fi; \
	  if [ $$os = darwin ]; then ldflags='-s -w -macsdk=$(MAC_SDK)'; fi; \
	  (cd window && CGO_ENABLED=0 GOOS=$$os GOARCH=$$arch go build -trimpath -tags "$$tags" -ldflags "$$ldflags" \
	    -o ../release/$$window .) || exit 1; \
	done
	cd release && files='forge-dash-darwin-* forge-dash-linux-* forge-dash-windows-* forge-dash-window-*'; \
	  if command -v sha256sum >/dev/null; then sha256sum $$files; else shasum -a 256 $$files; fi > forge-dash-sha256.txt
	cat release/forge-dash-sha256.txt

check: web/node_modules
	cd web && npm run check
	go vet ./...
	go test ./...
	cd window && CGO_ENABLED=0 go vet -tags '$(call window_tags,$(GOOS_HERE))' . && \
	  CGO_ENABLED=0 go test -tags '$(call window_tags,$(GOOS_HERE))' .

dev:
	@echo 'Two terminals: (cd web && npm run dev), then: go run . serve --dev http://127.0.0.1:5173'
	@echo 'and open the link the second one prints. The page reloads as you edit web/src.'

clean:
	rm -rf bin
	cd web && node scripts/clean.mjs
