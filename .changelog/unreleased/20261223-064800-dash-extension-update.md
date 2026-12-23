---
type: added
breaking: false
audience: developer
---
Extensions of the dashboard app change a stored value or a file safely with `forge.store.update` and
`forge.files.update`: they get what is there now, and are asked again when somebody else was faster. `store.get` and
`files.read` answer a `version`, and `store.set` and `files.write` with it are refused as `changed` once there is another.
The kit's `patch.js` has `merge`, which makes two changes of one text into one, and `Changes`, the ones that a file does not
have yet.
