---
type: added
breaking: false
audience: internal
commits: eb592c0be, 8d7fb80ba
---

The app lives in `dash/`: a Go program with its page in React and TypeScript built in, and forge's data server behind it. `forge dash build` or `make -C dash` builds it, `make -C dash check` checks it, and in `dash/web` `npm run e2e` drives it in Chrome, `e2e:webkit` in the engine of its own window and `e2e:extensions` its extensions. On GitHub its checks run only when `dash/` changes. See [dash/README.md](https://github.com/Giamme/forge/blob/main/dash/README.md).
