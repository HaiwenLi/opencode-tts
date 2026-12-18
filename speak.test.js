import { expect, test } from "bun:test"
import { rateArg, speak } from "./speak.js"

test("rateArg produces signed edge-tts percentages", () => {
  expect(rateArg(0.8)).toBe("-20%")
  expect(rateArg(1)).toBe("+0%")
  expect(rateArg(1.5)).toBe("+50%")
  expect(rateArg(2)).toBe("+100%")
})

test.skipIf(process.platform !== "win32")("local engine rejects a voice that is not installed", async () => {
  await expect(speak("测试。", { engine: "local", localVoice: "This Voice Does Not Exist" })).rejects.toThrow()
})

test.skipIf(process.platform !== "win32")("edge engine rejects a synthesizer that writes no audio", async () => {
  const previous = process.env.OPENCODE_TTS_PYTHON
  process.env.OPENCODE_TTS_PYTHON = "C:\\Windows\\System32\\cmd.exe"
  try {
    await expect(speak("测试。", { engine: "edge" })).rejects.toThrow()
  } finally {
    if (previous === undefined) delete process.env.OPENCODE_TTS_PYTHON
    else process.env.OPENCODE_TTS_PYTHON = previous
  }
})
