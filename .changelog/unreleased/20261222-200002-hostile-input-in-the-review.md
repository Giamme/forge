---
type: changed
breaking: false
audience: user
commits: 
---
The reviewer of the `balanced` and `lite` profiles always tries what a hostile sender would send first: input that is nested a thousand deep, broken or contradicting itself. It looks for checks that the project's other code of the same kind makes and the change does not. A hole that was there before the change is closed too, when the change lets a hostile sender reach it.
