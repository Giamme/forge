# The dashboard app: `make` builds bin/forge-dash, the page included. Needs Go (see go.mod) and Node 22+.
#   make          the page (web/dist) and the binary, stamped with forge's version
#   make check    the page's type check, lint, tests and licences, and go vet and go test
#   make release  the programs a forge release carries, in release/: one per system, the page in each,
#                 and forge-dash-sha256.txt (`forge dash install` checks against it). No cgo, so one
#                 machine builds them all; the release workflow (npm-publish.yml) runs it
#   make dev      notes on running the page from Vite with live reload
#   make clean    remove the binary and the built page
VERSION := $(shell cat ../VERSION 2>/dev/null || echo dev)
EXE := $(if $(filter Windows_NT,$(OS)),.exe,)
BIN := bin/forge-dash$(EXE)
LDFLAGS := -s -w -X github.com/Giamme/forge/dash/internal/buildinfo.ForgeVersion=$(VERSION)

# What a release carries (scripts/forge-dash-install.py names them the same way).
TARGETS := darwin/arm64 darwin/amd64 linux/amd64 linux/arm64 windows/amd64

.PHONY: all web build release check dev clean

all: build

web/node_modules: web/package-lock.json
	cd web && npm ci
	@touch $@

web: web/node_modules
	cd web && npm run build

build: web
	go build -trimpath -ldflags '$(LDFLAGS)' -o $(BIN) .

release: web
	mkdir -p release
	for target in $(TARGETS); do \
	  os=$${target%/*}; arch=$${target#*/}; name=forge-dash-$$os-$$arch; \
	  if [ $$os = windows ]; then name=$$name.exe; fi; \
	  CGO_ENABLED=0 GOOS=$$os GOARCH=$$arch go build -trimpath -ldflags '$(LDFLAGS)' -o release/$$name . || exit 1; \
	done
	cd release && if command -v sha256sum >/dev/null; then sha256sum forge-dash-darwin-* forge-dash-linux-* forge-dash-windows-*; \
	  else shasum -a 256 forge-dash-darwin-* forge-dash-linux-* forge-dash-windows-*; fi > forge-dash-sha256.txt
	cat release/forge-dash-sha256.txt

check: web/node_modules
	cd web && npm run check
	go vet ./...
	go test ./...

dev:
	@echo 'Two terminals: (cd web && npm run dev), then: go run . serve --dev http://127.0.0.1:5173'
	@echo 'and open the link the second one prints. The page reloads as you edit web/src.'

clean:
	rm -rf bin
	cd web && node scripts/clean.mjs
