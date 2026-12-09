---
description: Capture a running page as a timed sequence of screenshots, network and console snapshots, and report what the user sees change over time.
argument-hint: "<url> [--interval=1s] [--duration=150s] [--reload]"
---

Trace the page at `$ARGUMENTS` over time. Use this for bugs a single screenshot misses: a loader that returns, layout that shifts, content that loads then unloads, a late request that fires at second 15.

Defaults: interval 1 second, duration 150 seconds, reuse the open tab. `--reload` navigates fresh.

1. Check for a browser automation MCP server with navigate, screenshot-to-file, network and console tools. Load their schemas. If none is available, say so and stop.
2. Turn off any network or CPU throttling. Trace at real speed unless the user asked for throttling.
3. Create the capture folder `uxtrace-<YYYYMMDD-HHMMSS>` in the session's scratch or temp directory. Give the absolute path in the reply.
4. Navigate to the URL, or reload with `--reload`. The clock starts now.
5. Capture for the full duration:
   - Every interval, save a screenshot to a file named by second, zero-padded: `000s.png`, `001s.png`. Always save to a file. Never return images into the conversation.
   - At the start, at the midpoint and at every visible state change, save the network request list and the console errors and warnings as `network-T<sec>.json` and `console-T<sec>.json`.
   - Do not analyze during capture. Capture everything first.
   - Pace with the screenshot tool's own latency or one shell loop. Do not call a sleep command once per frame.
6. Write `manifest.json`: URL, start time, interval, frame list, snapshot list.
7. Walk the frames. Sample at 0, 2, 5, 10, 15, 30, 60, 120 seconds and the end, then look closer around any change. Look for:
   - Loader, then content, then loader again.
   - Layout shifts and blank periods.
   - Content that unmounts and remounts.
   - Counts that climb, then reset.
8. Cross-reference each change with requests and console messages in the same window.

## Rules

- Never call a page fine from one screenshot.
- Any state that goes backwards (a count drops, a loader returns, content disappears) is the bug. Flag it.
- State what was observed, in time order. Do not generalize.
- The screenshot tool caps speed at about one frame per second. Do not promise faster.

## Report

```
Capture: <absolute path> (<n> frames, <interval>, <duration>)
T=0s    <what is on screen>
T=4s    <change> | <request or console line in this window>
T=33s   <change> | <second fetch of the same resource: why?>
Backwards states: <none | list with times>
Likely cause: <one line, marked as hypothesis>
Next: <one check that would confirm it>
```
