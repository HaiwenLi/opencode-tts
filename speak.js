// Synthesize text with edge-tts and play it through the system audio output.
// Usable standalone: `bun speak.js "你好" 1.5`
import { tmpdir } from "node:os"
import { join } from "node:path"
import { stat, unlink } from "node:fs/promises"

export const DEFAULT_VOICE = "zh-CN-XiaoxiaoNeural"
export const DEFAULT_LOCAL_VOICE = "Microsoft Huihui Desktop"

// edge-tts rate is a percentage offset: +0% = 1x, +50% = 1.5x, +100% = 2x.
export function rateArg(rate) {
  const percent = Math.round((Number(rate) - 1) * 100)
  return `${percent >= 0 ? "+" : ""}${percent}%`
}

// SAPI Rate is -10..10, roughly 3 steps per doubling of speed.
function sapiRate(rate) {
  return Math.max(-10, Math.min(10, Math.round((rate - 1) * 4)))
}

function localScript(text, voiceName, rate) {
  const b64 = Buffer.from(text, "utf8").toString("base64")
  const voice = String(voiceName).replace(/'/g, "''")
  return [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName System.Speech",
    `$text = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('${b64}'))`,
    "$s = New-Object System.Speech.Synthesis.SpeechSynthesizer",
    `$s.SelectVoice('${voice}')`,
    `$s.Rate = ${sapiRate(rate)}`,
    "$s.Speak($text)",
    "$s.Dispose()",
  ].join("; ")
}

function playbackScript(file) {
  const quoted = file.replace(/'/g, "''")
  return [
    "$ErrorActionPreference = 'Stop'",
    "Add-Type -AssemblyName presentationCore",
    "$p = New-Object System.Windows.Media.MediaPlayer",
    `$p.Open([uri]'${quoted}')`,
    "$n = 0",
    "while (-not $p.NaturalDuration.HasTimeSpan -and $n -lt 50) { Start-Sleep -Milliseconds 100; $n++ }",
    "$p.Play()",
    "if ($p.NaturalDuration.HasTimeSpan) { Start-Sleep -Milliseconds ([int]$p.NaturalDuration.TimeSpan.TotalMilliseconds + 300) } else { Start-Sleep -Seconds 5 }",
    "$p.Close()",
  ].join("; ")
}

async function waitFor(proc) {
  const [code, stderr] = await Promise.all([proc.exited, new Response(proc.stderr).text()])
  return { code, stderr: stderr.trim() }
}

export async function speak(text, { voice = DEFAULT_VOICE, rate = 1.5, engine = "edge", localVoice = DEFAULT_LOCAL_VOICE } = {}) {
  const trimmed = String(text ?? "").trim()
  if (!trimmed) return

  if (engine === "local") {
    const play = Bun.spawn(
      ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", localScript(trimmed, localVoice, rate)],
      { stdout: "ignore", stderr: "pipe" },
    )
    const result = await waitFor(play)
    if (result.code !== 0) {
      throw new Error(`local TTS exited ${result.code}: ${result.stderr.slice(0, 300) || "no stderr"}`)
    }
    return
  }

  const file = join(tmpdir(), `opencode-tts-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.mp3`)
  const python = process.env.OPENCODE_TTS_PYTHON ?? "python"

  try {
    const synth = Bun.spawn(
      [python, "-m", "edge_tts", "--text", trimmed, "--voice", voice, `--rate=${rateArg(rate)}`, "--write-media", file],
      { stdout: "ignore", stderr: "pipe" },
    )
    const synthesized = await waitFor(synth)
    if (synthesized.code !== 0) {
      throw new Error(`edge-tts exited ${synthesized.code}: ${synthesized.stderr.slice(0, 300) || "no stderr"}`)
    }
    const audio = await stat(file).catch(() => null)
    if (!audio || audio.size === 0) {
      throw new Error("edge-tts finished without writing audio")
    }

    const ffplay = Bun.which("ffplay")
    if (ffplay) {
      const play = Bun.spawn([ffplay, "-nodisp", "-autoexit", "-loglevel", "error", file], {
        stdout: "ignore",
        stderr: "pipe",
      })
      const played = await waitFor(play)
      if (played.code !== 0) {
        throw new Error(`ffplay exited ${played.code}: ${played.stderr.slice(0, 300) || "no stderr"}`)
      }
    } else {
      const play = Bun.spawn(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", playbackScript(file)], {
        stdout: "ignore",
        stderr: "pipe",
      })
      const played = await waitFor(play)
      if (played.code !== 0) {
        throw new Error(`playback exited ${played.code}: ${played.stderr.slice(0, 300) || "no stderr"}`)
      }
    }
  } finally {
    await unlink(file).catch(() => {})
  }
}

// Standalone entry: bun speak.js "text" [rate] [voice]
if (import.meta.main) {
  const [text, rate, voice] = process.argv.slice(2)
  await speak(text ?? "语音测试。", {
    rate: rate ? Number(rate) : 1.5,
    voice: voice || DEFAULT_VOICE,
    engine: process.env.OPENCODE_TTS_ENGINE ?? "edge",
  })
}
