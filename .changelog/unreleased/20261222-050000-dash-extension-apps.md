---
type: added
breaking: false
audience: user
---
A dashboard app extension can be an app of its own. With `app` in its manifest it gets a tile in the
Extensions area, a page that opens as a whole (its main view, a detail pane, a drawer), its keys in the
page's header, menus and dialogs drawn by the app, its own commands and unsaved mark, and a place on the
bar when you pin it. `forge dash ext new NAME --template app` (or **An app** in New extension) writes a
working one: a notes app with undo, a section on a run's page, a chat and tools for AIs. The kit grew with
it: trees, tabs, sliders, a colour picker, resizable panes, a canvas to pan and zoom, undo history and 383
icons. An extension may also declare what its pages need (WebAssembly, workers, the GPU, full screen, the
clipboard, large files), and its card says so.
