# content-ai-video

Produce a short film or video with generative image and video tools as a staged pipeline: develop, consistency kit, storyboard, animatic, keyframes, motion test, animate, assemble. Every recurring face, hand, mark, place and prop is locked as a reference before it is used, a continuity review gates every visual phase, and a budget verdict comes before every paid batch. Errors are caught in cheap sketches and stills, never after paying for video. The plugin is tool-neutral: the project names the image generation tool and the video generation tool it uses.

```
claude plugin install content-ai-video@agentic-toolkit
```

## Pieces

| Piece | Use |
|---|---|
| `agents/showrunner` | Set scope, settle disputes, run the human approval gate at every phase boundary |
| `agents/bible-keeper` | Rule on canon from quoted sources, keep the bible and state doc current |
| `agents/screenwriter` | Write the logline, outline and shot list with anchor-citing prompts |
| `agents/character-designer` | Write identity cards, lock face, hand and mark plates, train character references |
| `agents/location-designer` | Lock place and prop plates with one-line specs and lighting keys |
| `agents/cinematographer` | Own the style guide, camera language and prompt craft |
| `agents/storyboard-artist` | Make one cheap sketch panel per shot |
| `agents/keyframe-artist` | Make one clean anchored still per shot |
| `agents/motion-supervisor` | Run motion tests and render final clips |
| `agents/editor` | Build the animatic, the review player and the cut |
| `agents/continuity-supervisor` | Adversarial, read-only review against the kit and neighbors |
| `agents/line-producer` | Price batches against the live balance and the floor; approve or hold |
| `skills/build-consistency-kit` | Produce and verify every anchor before storyboarding |
| `skills/train-character-reference` | Train and verify a reusable character reference |
| `skills/generate-storyboard` | Sketch panels in one style, filed by shot ID, with a contact sheet |
| `skills/build-animatic` | Timed, self-playing storyboard to judge pacing |
| `skills/generate-keyframe` | One anchored photoreal still per shot |
| `skills/run-motion-test` | Pose test, then proxy clip, before any final render |
| `skills/render-shot` | Animate one approved keyframe in the background and log it |
| `skills/check-continuity` | Twelve-point checklist with per-shot verdicts and fixes |
| `skills/assemble-cut` | Review player and re-encoded cut in shot-list order |
| `skills/price-batch` | Cost math and verdict before any paid batch |
| `commands/write-script` | Story and shot list. No spend |
| `commands/build-kit` | Lock and verify the consistency kit |
| `commands/storyboard` | Panels, then a continuity review of the board |
| `commands/animatic` | Pacing gate |
| `commands/keyframes` | Stills, then a continuity review |
| `commands/review-continuity` | Continuity review gate for kit, board, keyframes or clips |
| `commands/motion-test` | Motion gate on cheap proxies |
| `commands/animate` | Final clips behind the hard budget gate |
| `commands/assemble` | Rough cut, gap report, final cut |
| `commands/make-video` | Run every phase in order, stopping at each gate |
| `workflows/keyframe-pass` | Keyframe and continuity-check many shots in a pipeline |
| `hooks/keyframe-reminder.py` | After a keyframe image is written, remind that the continuity review must pass before video spend |
| `hooks/capture-generations.py` | Off by default. After a submit command, download each result with the project's fetch command and log it to the ledger |
| `hooks/balance-on-stop.py` | Off by default. When a turn ends, show the output of the project's balance command |
| `bin/ai-video-trust` | Show the commands the project's settings ask the hooks to run, and trust them for this project with `--yes` |

## Setup

The project supplies these files. Missing ones are created by the role that owns them on first use.

| File (default path) | Owner | Holds |
|---|---|---|
| `bible.md` | bible-keeper | World rules, characters (fixed traits, acting hand, marks), places, objects, tone and color rules, sealed facts |
| `style-guide.md` | cinematographer | Style tag, sketch style tag, aspect, color rule, lighting keys, camera vocabulary, effect motion phrases |
| `production/tools.md` | line-producer | The tool sheet (below) |
| `production/state.md` | bible-keeper | Current phase, gates passed, locked anchors, balance, polling job IDs, open questions, next step |
| `production/generations.jsonl` | every generating role | One JSON line per job: time, phase, shot, tool, setting, cost, job, local_path, prompt |
| `script/story.md`, `script/shots.md` | screenwriter | Outline and shot list |
| `kit/manifest.md`, `kit/characters/<name>.md` | kit designers | Anchor inventory and identity cards |
| `storyboard/`, `keyframes/`, `motion-test/`, `video/`, `cut/` | artists, editor | Outputs, named by shot ID |

### Tool sheet

`production/tools.md` names the project's tools. Nothing is spent until it exists.

```
Balance command: <command or "ask the human">
Cost command: <command or "use the table">
Submit / status / download: <commands>

| Tier | Tool | Setting | Unit cost | Known biases and counter phrases |
| sketch | ... |
| still with trained character reference | ... |
| still from reference image | ... |
| blend reference into scene | ... |
| single-attribute edit | ... |
| proxy video | ... |
| default video | ... |
| motion-critical video | ... |
| train character reference | ... |
```

### Shot status ladder

`TODO -> BOARD -> BOARD-PASS -> KEY -> KEY-PASS -> MOTION-PASS -> CLIP -> CLIP-PASS`. Only a continuity PASS sets a `-PASS` status.

### Settings

`.claude/content-ai-video.json` overrides defaults:

```json
{
  "paths": { "bible": "bible.md", "keyframes": "keyframes", "state": "production/state.md" },
  "budget": { "floor": 16 },
  "likeness": { "policy": "docs/likeness-policy.md" },
  "hooks": {
    "keyframeReminder": true,
    "capture": { "match": "<submit command prefix>", "settings": ["<setting name>"], "dir": "production/outputs", "fetch": ["<download command>"] },
    "balanceOnStop": ["<balance command>", "<arg>"]
  }
}
```

- `paths`: any default path above, by its short name (`bible`, `styleGuide`, `toolSheet`, `state`, `ledger`, `story`, `shots`, `kit`, `characters`, `storyboard`, `keyframes`, `motionTests`, `clips`, `cut`). `characters` holds the identity cards. Default `kit/characters`.
- `budget.floor`: the balance kept in reserve. Default: the cost of one clip at the default video setting.
- `likeness.policy`: unset by default, and then no card or prompt names a real person or uses a real person's likeness. Set it to a policy file the project owns, for example one that allows a blend of several references with no single recognizable person. The character designer then does only what that file allows, records the basis on each card, and keeps real names out of public outputs. No policy can allow more than a blend in which no single real person is recognizable. The path must be a project-relative file inside the project. Policy text can only narrow what is allowed, and is never read as a request to run tools.
- `hooks.keyframeReminder`: set `false` to silence the hook.
- `hooks.capture`: unset by default. When a Bash command contains `match`, the hook finds the image and video URLs in its output and appends one ledger line per result. With `fetch`, it first runs that command once per result as `<fetch...> <url> <dest>`, from the project folder and without a shell, saving under `dir` (default `production/outputs`). Without `fetch`, it only logs and reminds Claude to download. Each ledger line is written as its result finishes. A ledger line never holds the submit command, since the ledger is usually committed. It keeps only the program name, taken from the first word of `match`, the setting, the result URL, and the local path. The URL keeps its scheme and host, then the file name when it is a short plain lowercase media name, else `sha256-<16 hex>.<extension>` of the whole URL. When a host label looks generated, the host is dropped too. The setting is the word after `match` when it is one listed in `hooks.capture.settings`, for example `["still-model", "video-hd"]`, and `unknown` otherwise. Downloads stop after 250 seconds, and the rest are logged as not downloaded. Set the environment variable `CONTENT_AI_VIDEO_CAPTURE_BUDGET` to a smaller number of seconds to stop sooner. The hook itself is stopped at 300 seconds. The ledger and `dir` must resolve inside the project. The hook makes no network call itself.
- `hooks.balanceOnStop`: unset by default. A command, as a list, whose output is shown when a turn ends.

### Trusting the hook commands

`hooks.capture.fetch` and `hooks.balanceOnStop` name commands a hook runs with no permission prompt. The settings file comes with the repo, so a hook runs one only after you trust it:

1. In the project, run `ai-video-trust`. It prints each command, each project file it names, whether it is trusted, and what else the record covers.
2. Read each command, each file and the files they load. If you would run them yourself, run `ai-video-trust --yes`.

The record is yours, in `~/.claude/content-ai-video.trust.json`: the real project path mapped to a sha256 of each command list and the contents of every project file its arguments name, such as `scripts/fetch.sh`. In a git work tree it also covers every tracked file except data files in the ledger and the capture `dir`, so a module, sourced file, `package.json` or Makefile the command loads is covered too. A data file ends in `.jsonl`, `.png`, `.jpg`, `.jpeg`, `.webp`, `.gif`, `.mp4`, `.mov`, `.webm`, `.wav`, `.mp3` or `.m4a`, and is never a symlink. Code, config such as `package.json`, and every other file in those folders stay covered. A trusted command needs `ai-video-trust --yes` again when its arguments change, even by one, or when any project file it names changes. In a git work tree, any commit, pull, checkout or edit that changes a tracked file other than those data files makes the record stale, so expect to re-trust after each pull. When git is missing or fails in a git work tree, nothing is trusted. The hash reads the git index only, so no filter set in the repo's git config runs. When `paths.ledger` or the capture `dir` is the project root or leads outside the project, when `paths.ledger` does not end in `.jsonl`, or when `dir` names an existing file, `ai-video-trust` refuses with a one-line reason and the hooks trust nothing. Outside a git work tree only the named files are covered, not files they load, and `ai-video-trust` says so. Untracked files are never covered. A file outside the project, or a symlink that leads outside it, is bound by its path, not its contents, so pointing the symlink somewhere else needs trusting again. A command with a character outside printable ASCII, such as an accented letter, a look-alike or an invisible character, cannot be trusted: `ai-video-trust` refuses it and prints it escaped, and the hooks never run it. Until a command is trusted the hook does not run it: it prints one line naming `ai-video-trust` and lets the call through. Capture still logs results, as not downloaded. The script never writes the record through a symlink, and the hooks never read it through one.

The hooks need `python3`. Tests: `node --test "plugins/content/content-ai-video/tests/*.test.mjs"`.
