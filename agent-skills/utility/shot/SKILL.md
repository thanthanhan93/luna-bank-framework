---
name: shot
description: Analyse the screenshot on the clipboard (copy a region first with Cmd+Ctrl+Shift+4)
disable-model-invocation: true
argument-hint: [question about the image]
allowed-tools: Read
---
!`rm -f /tmp/agent-shot.png; osascript -e 'set f to open for access POSIX file "/tmp/agent-shot.png" with write permission' -e 'write (the clipboard as «class PNGf») to f' -e 'close access f' >/dev/null 2>&1; if [ -s /tmp/agent-shot.png ]; then pbcopy < /dev/null; echo "captured"; else echo "no clipboard image"; fi`

If the line above says "no clipboard image", tell the user to copy a region with Cmd+Ctrl+Shift+4 first, then stop.
Otherwise Read /tmp/agent-shot.png and answer: $ARGUMENTS
