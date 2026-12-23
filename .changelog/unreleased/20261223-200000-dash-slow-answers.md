---
type: fixed
breaking: false
audience: user
---

On a computer where forge's commands take seconds, the next page of the dashboard app no longer waits for the pages
before it. Going down a list of eight runs left fifty questions on their way, and a browser asks only six at a time.
Now the app lets go of what pages asked for that one has left, but for the last two, asks forge for the models once at a
time, and leaves most of those six to its own pages, however much extensions ask.
