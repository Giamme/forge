# Claude Code sources this before each command of a session forge dispatches (CLAUDE_ENV_FILE).
# It gives a command an empty input, but not one that holds a heredoc: a stray `cat > file` beside it
# then waits for input until the time limit, two to ten minutes (docs/bench-loop.md, iteration 25).
exec </dev/null
