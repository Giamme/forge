---
type: added
breaking: false
audience: user
---
A task of a run that has stopped can be answered, tried again, decided on or taken as it is, with `forge control` and in the dashboard app, which then starts the run again with it. Another try can carry a word on what to do differently (`forge control retry PLAN ID --steer TEXT`), and a decision can give a task the files its review asks for. When one review reads several tasks and cannot tell which of them has to change, the app asks you.
