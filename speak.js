// Synthesize text with edge-tts and play it through the system audio output.
// Usable standalone: `bun speak.js "你好" 1.5`
import { tmpdir } from "node:os"
import { join } from "node:path"
import { unlink } from "node:fs/promises"

export const DEFAULT_VOICE = "zh-CN-XiaoxiaoNeural"
export const DEFAULT_LOCAL_VOICE = "Microsoft Huihui Desktop"
export const DEFAULT_PIPER_BIN = process.env.OPENCODE_TTS_PIPER ?? "d:/models/piper/piper.exe"
export const DEFAULT_PIPER_MODEL = process.env.OPENCODE_TTS_PIPER_MODEL ?? "d:/models/piper-voices/zh_CN-huayan-medium.onnx"

// edge-tts rate is a percentage offset: +0% = 1x, +50% = 1.5x, +100% = 2x.
function rateArg(rate) {
  return `+${Math.round((rate - 1) * 100)}%`
}

// SAPI Rate is -10..10, roughly 3 steps per doubling of speed.
function sapiRate(rate) {
  return Math.max(-10, Math.min(10, Math.round((rate - 1) * 4)))
}

function localScript(text, voiceName, rate) {
  const b64 = Buffer.from(text, "utf8").toString("base64")
  const voice = String(voiceName).replace(/'/g, "''")
  return [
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

async function playFile(file) {
  const ffplay = Bun.which("ffplay")
  if (ffplay) {
    const play = Bun.spawn([ffplay, "-nodisp", "-autoexit", "-loglevel", "quiet", file], {
      stdout: "ignore",
      stderr: "ignore",
    })
    await play.exited
  } else {
    const play = Bun.spawn(["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", playbackScript(file)], {
      stdout: "ignore",
      stderr: "ignore",
    })
    await play.exited
  }
}

// Runs piper once. The 2023 binary uses --length_scale while the Python
// package uses --length-scale, so the caller retries with the other spelling.
async function runPiper(piperBin, model, wav, lengthScale, text) {
  const proc = Bun.spawn(
    [piperBin, "-m", model, "-f", wav, `--length-scale`, String(lengthScale)],
    {
      stdin: new TextEncoder().encode(text),
      stdout: "ignore",
      stderr: "pipe",
      // The Python piper decodes stdin with the locale encoding otherwise,
      // which mangles Chinese on a GBK Windows console.
      env: { ...process.env, PYTHONUTF8: "1" },
    },
  )
  const code = await proc.exited
  const stderr = code === 0 ? "" : await new Response(proc.stderr).text()
  return { code, stderr }
}

export async function speak(
  text,
  {
    voice = DEFAULT_VOICE,
    rate = 1.5,
    engine = "edge",
    localVoice = DEFAULT_LOCAL_VOICE,
    piperBin = DEFAULT_PIPER_BIN,
    piperModel = DEFAULT_PIPER_MODEL,
  } = {},
) {
  const trimmed = String(text ?? "").trim()
  if (!trimmed) return

  if (engine === "local") {
    const play = Bun.spawn(
      ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", localScript(trimmed, localVoice, rate)],
      { stdout: "ignore", stderr: "ignore" },
    )
    await play.exited
    return
  }

  if (engine === "piper") {
    const wav = join(tmpdir(), `opencode-tts-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.wav`)
    // Piper length_scale: lower is faster; 1 / rate approximates the speed factor.
    const lengthScale = Math.max(0.3, Math.min(2, 1 / rate))
    let result = await runPiper(piperBin, piperModel, wav, lengthScale, trimmed)
    if (result.code !== 0 && /unrecognized|unknown/i.test(result.stderr)) {
      const proc = Bun.spawn(
        [piperBin, "-m", piperModel, "-f", wav, "--length_scale", String(lengthScale)],
        {
          stdin: new TextEncoder().encode(trimmed),
          stdout: "ignore",
          stderr: "pipe",
          env: { ...process.env, PYTHONUTF8: "1" },
        },
      )
      const code = await proc.exited
      result = { code, stderr: code === 0 ? "" : await new Response(proc.stderr).text() }
    }
    if (result.code !== 0) {
      throw new Error(`piper exited ${result.code}: ${result.stderr.trim().slice(0, 300)}`)
    }
    try {
      await playFile(wav)
    } finally {
      await unlink(wav).catch(() => {})
    }
    return
  }

  const file = join(tmpdir(), `opencode-tts-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.mp3`)
  const python = process.env.OPENCODE_TTS_PYTHON ?? "python"

  const synth = Bun.spawn(
    [python, "-m", "edge_tts", "--text", trimmed, "--voice", voice, `--rate=${rateArg(rate)}`, "--write-media", file],
    { stdout: "ignore", stderr: "pipe" },
  )
  const code = await synth.exited
  if (code !== 0) {
    const stderr = await new Response(synth.stderr).text()
    throw new Error(`edge-tts exited ${code}: ${stderr.trim().slice(0, 300)}`)
  }

  try {
    await playFile(file)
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
