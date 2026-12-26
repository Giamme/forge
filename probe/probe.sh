#!/bin/bash
# When the number of what waits stands on Forge's icon in the Dock: before the person was asked, asked, allowed, and after the
# program left the Dock for a moment, as it does while an update brings another window.
set -u
here=$PWD/probe
out=$RUNNER_TEMP/probe
mkdir -p "$out"
sw_vers | tail -2
say() { echo "[icon] $*"; }
launchctl load -w /System/Library/LaunchAgents/com.apple.notificationcenterui.plist
clang -framework ApplicationServices -Wno-everything -o "$out/press" "$here/press.c" || exit 1
python3 "$here/trace.py" dash/window "$out/traced" || exit 1
mkdir -p "$out/web/src" && cp -R dash/web/src/theme "$out/web/src/theme" 2>/dev/null
arch=$(uname -m | sed s/x86_64/amd64/)
(cd "$out/traced" && GOARCH=$arch CGO_ENABLED=0 go build -trimpath -tags 'purego production' -ldflags '-s -w -macsdk=26.6.0' -o "$out/window" .) || exit 1
cat > "$out/forge-dash" <<'APP'
#!/bin/sh
[ "$1" = --version ] && echo "forge-dash $(cat "$(dirname "$0")/version")" && exit
echo "forge dash: http://127.0.0.1:8821/?token=x"
APP
chmod +x "$out/forge-dash"; echo 0.25 > "$out/version"
log=$out/heard.log; : > "$log"
node "$here/serve.mjs" 8821 "$log" "$out/todo" & server=$!
sleep 0.5
shot() { screencapture -x "$out/$1.png"; base64 -i "$out/$1.png" | tr -d '\n' | fold -w 4000 | sed "s/^/P:mac-$1:/"; echo; echo "P:mac-$1:end"; }
label() { lsappinfo info -only StatusLabel Forge 2>&1 | tr '\n' ' ' | cut -c1-200; }
state() { sleep "${2:-2}"; say "$1: the Dock has $(label)"; shot "$1"; }
# act WHAT WORDS: does WHAT with the notification that has WORDS in it
act() {
  osascript - "$1" "$2" 2>&1 <<'SCRIPT' | tr '\n' ' ' | cut -c1-600
on run {doing, wanted}
  set seen to ""
  tell application "System Events" to tell process "NotificationCenter"
    repeat with one in windows
      repeat with part in (get entire contents of one)
        try
          if (subrole of part) starts with "AXNotificationCenter" then
            set told to ""
            repeat with inner in (get entire contents of part)
              try
                if (role of inner) is "AXStaticText" then set told to told & (name of inner) & " / " & (value of inner) & "; "
              end try
            end repeat
            set seen to seen & "[" & (subrole of part) & ": " & told & "] "
            if told contains wanted then
              repeat with one_act in actions of part
                if (description of one_act) is doing then
                  perform one_act
                  return "did: " & doing & " on " & told
                end if
              end repeat
            end if
          end if
        end try
      end repeat
    end repeat
  end tell
  return "not there: " & wanted & ". Seen: " & seen
end run
SCRIPT
  echo
}
# others: closes what the machine itself has to say, which stands before ours
others() {
  osascript 2>&1 <<'SCRIPT' | tr '\n' ' '
set told to ""
tell application "System Events" to tell process "NotificationCenter"
  repeat 6 times
    set closed_one to false
    repeat with one in windows
      repeat with part in (get entire contents of one)
        try
          if (subrole of part) starts with "AXNotificationCenter" then
            repeat with one_act in actions of part
              if (description of one_act) is in {"Close", "Clear All"} then
                perform one_act
                set closed_one to true
                exit repeat
              end if
            end repeat
          end if
        end try
        if closed_one then exit repeat
      end repeat
      if closed_one then exit repeat
    end repeat
    if not closed_one then exit repeat
    set told to told & "closed one. "
    delay 1
  end repeat
end tell
return told & "done"
SCRIPT
  echo
}
front() { osascript -e 'tell application "System Events" to name of first process whose frontmost is true' 2>&1; }
do_() { printf '%s' "$1" > "$out/todo"; sleep "${2:-2}"; }
up() { for _ in $(seq 60); do grep -q loaded "$log" && break; sleep 0.5; done; sleep 2; }
sleep 2; say "what the machine itself says is closed: $(others)"
echo "http://127.0.0.1:8821/?token=x" | FORGE_DASH_PROGRAM="$out/forge-dash" FORGE_DASH_VERSION=0.25 "$out/window" --state "$out/state" 2>> "$out/err" &
up
state 1-never-asked 1
do_ "say({ ask: true })" 3
state 2-asked 1
said=$(act Allow Forge); say "$said"
case "$said" in not*) others; sleep 2; say "$(act Allow Forge)" ;; esac
state 3-allowed 3
do_ "window._wails.invoke('trial:out')" 2; state 4-out-of-the-dock 1
do_ "window._wails.invoke('trial:in')" 2; state 5-back 2
do_ "window._wails.invoke('trial:again')" 1; state 6-the-same-number-said-again 1
do_ "window._wails.invoke('trial:anew')" 1; state 7-taken-off-and-said-again 1
plutil -p ~/Library/Preferences/com.apple.ncprefs.plist 2>&1 | grep -A14 giamme | cut -c1-160
grep -v "^state" "$log" | tail -12 | cut -c1-200
head -c 1200 "$out/err"
kill $server
exit 0
