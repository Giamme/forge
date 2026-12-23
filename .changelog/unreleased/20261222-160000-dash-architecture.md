---
type: added
breaking: false
audience: user
commits: 
---
Architecture, a built-in extension of the dashboard app: the picked project as a map, read from its code at any commit without a checkout, from the whole down to the line where one part uses another. It knows almost fifty kinds of source files, the addresses one part answers and another calls, and the databases and services behind the packages. It compares two versions (branches, commits, runs, one task of a run, your files as they are now) and says in words what a change does to the architecture: new and gone parts and links, circles, and what goes against your layers and rules, each with its lines. Every run has it as a tab, with a mark in the list of runs and a note in the bell when a run went against the architecture. What is worth mending is listed with what it costs, and a press hands it to a run. The Architect works beside the map with 22 tools; names, descriptions, layers, rules and flows are one file of the project, `docs/architecture/map.json`, and each of its changes is one step you can take back. The `forge-architecture` skill tells an AI in a terminal to read the map before it changes code and to look afterwards at what it did. The map can be taken along as a picture, SVG, Mermaid or Markdown.
