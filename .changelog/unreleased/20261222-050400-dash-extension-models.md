---
type: added
breaking: false
audience: user
---
A dashboard app extension can bring a small model that runs on your computer, in its own sandboxed page, on
the GPU when there is one. Its card names each file with its size, its licence and where it comes from.
Nothing is fetched until you press Get; each file is checked against its SHA-256, kept once however many
extensions use it, and deleted from the extension's page when you are done with it. One heavy job works at a
time, with its progress and its Stop in the status bar.
