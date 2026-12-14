---
type: added
breaking: false
audience: user
commits: 9e21026,3495d33
highlight: true
---
UI tasks are no longer reviewed blind. When the repo has `.forge/screenshots` and a task has a `## Screens` section, forge captures the attempt and its base before the review, outside every sandbox, and the reviewer gets the before/after images next to the brief's reference images (`reference: design/board.png — the mockup`, or a Markdown image). A codex reviewer gets them attached; other harnesses open the listed files. The reviewer says what it sees, and a finding about the look ends with `evidence=seen`. A claude or openclaude implementer can end its reply with `FORGE_CAPTURE: <screens>` once per attempt: forge captures its working tree and sends the images back in the same session. forge-ui shows the review's captures, the references and the implementer's capture on the task, and the plan table points out UI tasks whose brief talks about their look but has no `## Screens` section.
