# The dashboard app: `make` builds bin/forge-dash, the page included. Needs Go (see go.mod) and Node 22+.
#   make          the page (web/dist) and the binary, stamped with forge's version
#   make check    the page's type check, lint, tests and licences, and go vet and go test
#   make dev      notes on running the page from Vite with live reload
#   make clean    remove the binary and the built page
VERSION := $(shell cat ../VERSION 2>/dev/null || echo dev)
EXE := $(if $(filter Windows_NT,$(OS)),.exe,)
BIN := bin/forge-dash$(EXE)
LDFLAGS := -s -w -X github.com/Giamme/forge/dash/internal/buildinfo.ForgeVersion=$(VERSION)

.PHONY: all web build check dev clean

all: build

web/node_modules: web/package-lock.json
	cd web && npm ci
	@touch $@

web: web/node_modules
	cd web && npm run build

build: web
	go build -trimpath -ldflags '$(LDFLAGS)' -o $(BIN) .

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
