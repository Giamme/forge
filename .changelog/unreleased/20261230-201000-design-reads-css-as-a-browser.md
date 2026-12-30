---
type: fixed
breaking: false
audience: user
commits: 
---

**Design: the pane says what the browser shows, on any stylesheet.** Cascade layers, container queries, rules within rules, `@scope`,
`@supports`, `!important` and class names such as `md:w-1/2` are read as a browser reads them. A value that you change lands where it
shows, and no longer behind a stronger rule.
