# Recorded answers of the update checks

What each channel answers when the app asks for a harness's newest version (check.go), for the tests in
check_test.go.

- `npm-codex-latest.json` and `npm-claude-code-latest.json` were recorded from
  `https://registry.npmjs.org/<package>/latest` on 2026-12-17, then trimmed to the package's own fields
  (the publishers' names and addresses left out).
- `github-codex-release-latest.json` (`https://api.github.com/repos/<owner>/<name>/releases/latest`),
  `brew-cask-codex.json` (`https://formulae.brew.sh/api/cask/<token>.json`) and
  `brew-formula-opencode.json` (`https://formulae.brew.sh/api/formula/<name>.json`) follow those APIs'
  documented shape, with the fields the app reads and a few around them: those hosts could not be
  reached from where the others were recorded.
