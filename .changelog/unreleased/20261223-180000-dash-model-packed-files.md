---
type: added
breaking: false
audience: user
commits: 
---
Model reads `.glb` files whose bodies are packed with Draco, as Blender and many tools for the web write them. A large
`.obj` no longer holds up the page while it is read, and a file with corners that are no numbers shows without them and
says so.
