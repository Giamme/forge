---
type: changed
breaking: false
audience: user
commits: 
---

A run's execution and its replay pass over the hours in which nothing ran, in the dashboard app and in forge-ui. A run
that was stopped overnight, or that waited hours for an answer or for a usage limit, showed all of its work as a few
ticks at both ends of an empty chart, and its replay played the night. Such a stretch is a narrow band now, which says
how long nothing ran, and the replay is through it in a moment.
