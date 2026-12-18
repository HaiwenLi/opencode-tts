# opencode-tts

A TUI plugin for [OpenCode](https://opencode.ai) that speaks a short summary of each
assistant reply using [edge-tts](https://github.com/rany2/edge-tts).

The full text always stays in the transcript. Only the spoken channel is compressed:
voice is for fast status updates and decisions, reading is for detail.

## How it decides what to say

1. If the reply contains a line starting with `🗣` (or `🔊`), that line is spoken.
2. Otherwise the plugin speaks a cleaned-up excerpt of the reply text: about 120
   characters in summary mode, up to 1500 in full mode. Code blocks are skipped.

Auto-speak fires when a session execution succeeds, and only for the session you
are currently viewing.

## Requirements

- OpenCode v2 TUI (plugins run on Bun)
- Python 3 with edge-tts: `pip install edge-tts`
- Playback: `ffplay` on PATH, or Windows PowerShell (MediaPlayer fallback)
- Optional offline neural engine: [Piper](https://github.com/rhasspy/piper) with a
  Chinese voice model (see `OPENCODE_TTS_PIPER` / `OPENCODE_TTS_PIPER_MODEL`)

Three engines are available from `/voice`: online edge, local Windows SAPI, and
offline Piper.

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

## Prebuilt assets

Binary assets are published on the
[v0.1.0 release](https://github.com/HaiwenLi/opencode-tts/releases/tag/v0.1.0):

| asset | purpose |
| ----- | ------- |
| `piper_windows_amd64.zip` | Piper binary for Windows |
| `zh_CN-huayan-medium.onnx` + `.json` | Chinese voice, works with that binary |
| `zh_CN-chaowen-medium.onnx` + `.json` | Chinese voice, needs Piper 1.5+ |
| `chaowen.mp3`, `huayan.mp3`, `xiao_ya.mp3` | voice samples |

Download one asset directly, for example:

```text
https://github.com/HaiwenLi/opencode-tts/releases/download/v0.1.0/zh_CN-huayan-medium.onnx
```

Licenses: the Piper binary is MIT (`rhasspy/piper`). `huayan` comes from the
PlayVoice/HuaYan_TTS dataset (license unknown). `chaowen` is CC0
(`OHF-Voice/voice-datasets`). Check the upstream terms before redistributing.

## Piper (offline neural engine)

Two ways to run Piper on Windows:

**Standalone binary** (older, 2023.11.14 build):

1. Download `piper_windows_amd64.zip` from
   <https://github.com/rhasspy/piper/releases>.
2. Extract it, for example to `d:\models\piper`.
3. The plugin uses `OPENCODE_TTS_PIPER` (default `d:/models/piper/piper.exe`).

**Python package** (newer, supports current voices):

```sh
python -m pip install --user --upgrade piper-tts
python -m piper --help
```

Voice models come from the `rhasspy/piper-voices` Hugging Face repository
(`zh/zh_CN/<voice>/medium/...`). The `scripts/download-piper-voices.ps1`
helper downloads them, using `hf-mirror.com` by default:

```powershell
./scripts/download-piper-voices.ps1 -Voices huayan,chaowen
```

Known Chinese voices:

| voice | notes |
| ----- | ----- |
| `huayan` | works with the 2023 binary |
| `chaowen` | requires Piper 1.5 or newer; first run downloads g2pW data |
| `xiao_ya` | requires the Python Piper 1.4+; non-commercial license |

The plugin lists every `.onnx` file in the directory of the configured model
(`/voice` → 音色), so put all models in one folder.

## Configuration

Optional environment variables:

- `OPENCODE_TTS_PYTHON` - Python executable (default `python`)
- `OPENCODE_TTS_PIPER` - Piper executable (default `d:/models/piper/piper.exe`)
- `OPENCODE_TTS_PIPER_MODEL` - default Piper voice model
- `OPENCODE_TTS_VOICE` - not used yet; set the voice through `/voice` storage

## Standalone use

`speak.js` also works on its own:

```sh
bun speak.js "Hello from edge-tts" 1.5 zh-CN-XiaoxiaoNeural
```

## License

MIT
