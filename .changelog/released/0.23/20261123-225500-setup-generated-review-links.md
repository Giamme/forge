---
type: fixed
breaking: false
audience: user
commits:
---
Reviewers can now run checks that need files your setup command generates, such as a code-generation directory, and not only installed packages. Forge links the ignored files that setup created (plus any paths listed in `.forge/review-links`) into every review checkout, never links secrets such as `.env`, and tells the reviewer up front what it could not provide.
