#!/usr/bin/env bash
# tests.sh WORDS...: tests/run_tests.py WORDS, with settings.
here="$(cd "$(dirname "$0")" && pwd)"
ssh-keygen -q -t ed25519 -N '' -C zoe@example.invalid -f "$here/id"
printf 'zoe@example.invalid %s\n' "$(cut -d' ' -f1,2 "$here/id.pub")" > "$here/signers"
sed "s#@HERE@#$here#g; s#@KEYGEN@#$(command -v ssh-keygen)#g" "$here/settings" > "$here/gitconfig"
export HOSTILE="$here/gitconfig" GIT_CONFIG_GLOBAL="$here/gitconfig"
git --version
git config --list | grep -c .
exec python3 tests/run_tests.py "$@"
