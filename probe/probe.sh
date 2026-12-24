#!/bin/bash
# The notifications of the app's window on a Mac: allowed, shown, pressed, taken back, one that starts the app, and what an update does.
set -u
here=$PWD/probe
out=$RUNNER_TEMP/probe
mkdir -p "$out"
register=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
sw_vers | tail -2
# GitHub's Macs have the notification centre switched off, which draws the notifications and asks for the permission.
launchctl load -w /System/Library/LaunchAgents/com.apple.notificationcenterui.plist
clang -framework ApplicationServices -Wno-everything -o "$out/press" "$here/press.c" || exit 1
clang -fobjc-arc -framework AppKit -framework UserNotifications -Wno-everything -o "$out/ask" "$here/ask.m" || exit 1
arch=$(uname -m | sed s/x86_64/amd64/)
(cd dash/window && GOARCH=$arch CGO_ENABLED=0 go build -trimpath -tags 'purego production' -ldflags '-s -w -macsdk=26.6.0' -o "$out/window" .) || exit 1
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
away() { osascript -e 'tell application "Finder" to activate'; sleep 1; echo "in front: $(front)"; }
do_() { printf '%s' "$1" > "$out/todo"; sleep "${2:-2}"; }
news() { tail -n +$((${seen:-0} + 1)) "$log" | cut -c1-260; seen=$(wc -l < "$log"); }
open_() { # opens the window from a terminal, as `forge dash open` does
  : > "$log"; seen=0
  echo "http://127.0.0.1:8821/?token=x" | FORGE_DASH_PROGRAM="$out/forge-dash" FORGE_DASH_VERSION=$(cat "$out/version") "$out/window" --state "$out/state" 2>> "$out/err" &
  up
}
up() { for _ in $(seq 60); do grep -q loaded "$log" && break; sleep 0.5; done; sleep 2; }
quit() { pkill -f "$out/state/Forge.app/Contents/MacOS/Forge"; sleep 1; }

echo "=== the signature, as the system takes it"
(cd dash/window && CGO_ENABLED=0 go test -count=1 -v -tags 'purego production' -run TheSystemTakesTheSignature . 2>&1 | tail -12)
echo "=== what the machine itself says is closed: $(sleep 2; others)"
echo "=== asked and allowed"
open_; news
do_ "say({ ask: true })" 3
shot 1-ask
said=$(act Allow Forge); echo "$said"
usernoted_ours() { log show --last 25s --info --style compact --predicate 'process == "usernoted" OR process == "usernotificationsd" OR process == "NotificationCenter"' 2>/dev/null | grep -i "giamme" | cut -c1-330 | tail -20; }
echo "--- the system on it"; usernoted_ours
case "$said" in not*) others; sleep 2; shot 1b-ask; act Allow Forge ;; esac
sleep 2; news
echo "on the system's list: $("$register" -dump | grep -c "io.github.giamme.forge")"

echo "=== shown while another app is in front, and pressed"
away
do_ "show('a', 'Planning needs an answer', 'payments · the first of three questions')"
shot 2-note
act press "Planning needs"; sleep 2; echo "in front: $(front)"; news
shot 3-pressed

echo "=== taken back"
away
do_ "show('b', 'The checks failed', 'payments · 2 of 40')"
act nothing "The checks"
do_ "say({ gone: ['b'] })"
act nothing "The checks"; shot 4-taken-back

echo "=== pressed while the window is closed and Forge is only in the Dock"
osascript -e 'tell application "System Events" to tell process "Forge" to click (first button of window 1 whose subrole is "AXCloseButton")' 2>&1 | cut -c1-200
sleep 1; echo "windows: $(osascript -e 'tell application "System Events" to count windows of process "Forge"' 2>&1)"
away
do_ "show('d', 'Two runs wait for you', 'payments and ledger')"
act press "Two runs wait"; sleep 2; echo "in front: $(front), windows: $(osascript -e 'tell application "System Events" to count windows of process "Forge"' 2>&1)"; news
away

echo "=== one that starts the app"
do_ "show('c', 'A plan is ready', 'payments · for your approval')"
quit; echo "the window's program: $(pgrep -f "$out/state/Forge.app" | wc -l | tr -d ' ') of them"
sleep 7
act press "A plan is ready"
"$out/press" click 980 12; sleep 2; shot 5-centre
: > "$log"; seen=0
act press "A plan is ready"; up; sleep 2; news; echo "in front: $(front)"
shot 6-started
tail -5 "$out/state/window.log"

echo "=== an update"
quit; echo 0.26 > "$out/version"; open_; news
codesign -dvv "$out/state/Forge.app" 2>&1 | grep -i "cdhash\|identifier"
plutil -p ~/Library/Preferences/com.apple.ncprefs.plist 2>&1 | grep -B3 -A14 giamme | cut -c1-200
do_ "say({ settings: true })" 7; shot 7-settings
osascript -e 'tell application "System Settings" to quit' 2>/dev/null
echo "--- what the window said"; head -c 1500 "$out/err"

register=/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister
# usernoted: what the program that keeps the notifications has said of WORDS since the last SECONDS
usernoted() { log show --last "$2" --info --style compact --predicate 'process == "usernoted" OR process == "usernotificationsd" OR process == "NotificationCenter"' 2>/dev/null | grep -i "$1" | cut -c1-330 | tail -"${3:-14}"; }
# small KIND KNOWN SIGNED: a small app with a name of its own, on the system's list or not, asks; it is updated, and says what it still may
small() {
  local kind=$1 known=$2 signed=$3 app id
  go() { # started from the terminal, or by its icon
    [ "$known" = opened ] || { "$app/Contents/MacOS/Probe" "$@"; return; }
    : > "$out/$kind.said"; open -n -W --stdout "$out/$kind.said" "$app" --args "$@"; cat "$out/$kind.said"
  }
  app=$out/$kind/Probe.app; id=io.github.giamme.probe.$kind
  echo "--- a small app, $kind"
  mkdir -p "$app/Contents/MacOS"; cp "$out/ask" "$app/Contents/MacOS/Probe"
  sign() {
    printf '<?xml version="1.0" encoding="UTF-8"?><plist version="1.0"><dict><key>CFBundleIdentifier</key><string>%s</string><key>CFBundleExecutable</key><string>Probe</string><key>CFBundleName</key><string>Probe %s</string><key>CFBundlePackageType</key><string>APPL</string><key>CFBundleVersion</key><string>%s</string></dict></plist>' "$id" "$kind" "$1" > "$app/Contents/Info.plist"
    if [ "$signed" = named ]; then codesign --force --sign - -r="designated => identifier \"$id\"" "$app"; else codesign --force --sign - "$app"; fi 2>&1 | grep -v replacing
    codesign -d -r- "$app" 2>&1 | tail -1
    [ "$known" = known ] && "$register" -f "$app"
  }
  sign 1
  go ask & asked=$!
  sleep 5; shot "small-$kind"; act Allow "Probe $kind"; wait $asked
  usernoted "$id" 30s
  sign 2; echo "after an update:"; go
  echo "asks again:"; go ask & asked=$!
  sleep 5; act Allow "Probe $kind"; wait $asked
}
echo "=== small apps: is it the system's list of programs, and what may be after an update"
small unknown not plain
small opened opened plain
small plain known plain
small named known named
kill $server
exit 0
