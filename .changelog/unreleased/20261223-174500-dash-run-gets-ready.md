---
type: added
breaking: false
audience: user
---
The run page says when a run is still getting ready: forge makes its copy of the repository and sets it up (`.forge/setup`, `npm ci` say) before the first task starts, and for a minute or more the page had shown nothing at work. It can be stopped there too, and a run stopped so says how many tasks are to go instead of "ended before its first task".
