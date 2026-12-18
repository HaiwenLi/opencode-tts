# opencode-tts

A TUI plugin for [OpenCode](https://opencode.ai) that speaks a short summary of each
assistant reply using [edge-tts](https://github.com/rany2/edge-tts).

The full text always stays in the transcript. Only the spoken channel is compressed:
voice is for fast status updates and decisions, reading is for detail.

## How it decides what to say

1. If the reply contains a line starting with `🗣` (or `🔊`), that line is spoken.
2. Otherwise the plugin speaks a cleaned-up excerpt of the reply text: about 120
   characters in summary mode, up to 1500 in full mode. Code blocks are skipped.

Auto-speak fires when a root session execution succeeds; subagent sessions stay
silent, regardless of which tab is focused. The same reply is spoken once per session.

## Requirements

- OpenCode v2 TUI (plugins run on Bun)
- Python 3 with edge-tts: `pip install edge-tts`
- Playback: `ffplay` on PATH, or Windows PowerShell (MediaPlayer fallback)

## Install

1. Clone this repository somewhere, for example
   `~/.config/opencode/tui-plugins/opencode-tts`.
2. Add the path to the `plugins` array in `~/.config/opencode/cli.json`:

   ```json
   {
     "plugins": ["C:/Users/you/.config/opencode/tui-plugins/opencode-tts"]
   }
   ```

3. Config hot-reloads; no restart needed. Run `/voice` to check it loaded.

## Commands

| Command  | What it does |
| -------- | ------------ |
| `/voice` | Settings: auto-speak on/off, speed 1x/1.5x/2x/3x, summary/full mode, test sound |
| `/speak` | Speak the latest assistant reply now |

Settings persist across restarts through OpenCode's plugin storage.

## Configuration

Optional environment variables:

- `OPENCODE_TTS_PYTHON` - Python executable (default `python`)
- `OPENCODE_TTS_VOICE` - not used yet; set the voice through `/voice` storage
- `OPENCODE_TTS_DEBUG_LOG` - override the debug log path (default:
  `$XDG_STATE_HOME/opencode/tts-debug.log` or `~/.local/share/opencode/tts-debug.log`)

The plugin defaults to the `zh-CN-YunxiNeural` voice. Standalone `speak.js`
defaults to `zh-CN-XiaoxiaoNeural`; pass a voice argument to choose another one.

## Tests

```sh
bun run test
```

The tests use `--isolate` because the TUI test mocks modules and Bun shares a
module cache between test files without isolation.

## Standalone use

`speak.js` also works on its own:

```sh
bun speak.js "Hello from edge-tts" 1.5 zh-CN-XiaoxiaoNeural
```

## License

MIT
