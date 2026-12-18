// Synthesize text with edge-tts and play it through the system audio output.
// Usable standalone: `bun speak.js "你好" 1.5`
import { tmpdir } from "node:os"
import { join } from "node:path"
import { unlink } from "node:fs/promises"

export const DEFAULT_VOICE = "zh-CN-XiaoxiaoNeural"

// edge-tts rate is a percentage offset: +0% = 1x, +50% = 1.5x, +100% = 2x.
function rateArg(rate) {
  return `+${Math.round((rate - 1) * 100)}%`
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

export async function speak(text, { voice = DEFAULT_VOICE, rate = 1.5 } = {}) {
  const trimmed = String(text ?? "").trim()
  if (!trimmed) return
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
  })
}
