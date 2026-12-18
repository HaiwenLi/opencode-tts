import { afterAll, beforeEach, expect, mock, test } from "bun:test"
import { readFile, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const speakCalls = []

// The real @opencode/plugin/tui module needs the OpenCode TUI runtime. For this
// unit test, Plugin.define is an identity function.
mock.module("@opencode/plugin/tui", () => ({
  Plugin: { define: (definition) => definition },
}))

// Keep the tests offline: capture what would be spoken instead of calling TTS.
mock.module(resolve(import.meta.dir, "speak.js"), () => ({
  speak: async (text, options) => {
    speakCalls.push({ text, options })
  },
  DEFAULT_VOICE: "test",
  DEFAULT_LOCAL_VOICE: "test",
}))

const debugLog = join(tmpdir(), `opencode-tts-test-${process.pid}.log`)
process.env.OPENCODE_TTS_DEBUG_LOG = debugLog

const { default: plugin } = await import("./tui.js")

afterAll(async () => {
  mock.restore()
  await rm(debugLog, { force: true })
})

beforeEach(() => {
  speakCalls.length = 0
})

function makeHarness({ enabled = true, sessionID = "s1", rootOf = (id) => id, existingSettings } = {}) {
  const settings = existingSettings
    ? { ...existingSettings }
    : {
        enabled,
        rate: 2,
        mode: "summary",
        voice: "zh-CN-YunxiNeural",
        localVoice: "Microsoft Huihui Desktop",
        engine: "edge",
      }
  const messages = new Map()
  const handlers = new Map()
  const state = { route: { type: "session", sessionID } }
  const context = {
    storage: {
      store: () => [settings, async (mutation) => mutation(settings)],
    },
    data: {
      on: (type, handler) => {
        handlers.set(type, handler)
        return () => {}
      },
      session: {
        root: (id) => rootOf(id),
        message: {
          list: (id) => messages.get(id) ?? [],
          sync: async () => {},
        },
      },
    },
    ui: {
      router: { current: () => state.route },
      toast: { show: () => {} },
      dialog: { select: async () => undefined },
    },
    keymap: { layer: () => {} },
  }
  const stop = plugin.setup(context)
  return { settings, messages, handlers, state, stop }
}

function addAssistant(harness, sessionID, id, text) {
  const list = harness.messages.get(sessionID) ?? []
  list.push({ type: "assistant", id, content: [{ type: "text", text }] })
  harness.messages.set(sessionID, list)
}

async function fire(harness, sessionID) {
  harness.handlers.get("session.execution.succeeded")({
    type: "session.execution.succeeded",
    data: { sessionID },
  })
  await new Promise((resolve) => setTimeout(resolve, 20))
}

test("auto-speaks the latest assistant reply for a root session", async () => {
  const harness = makeHarness()
  addAssistant(harness, "s1", "a1", "完成。")
  await fire(harness, "s1")
  expect(speakCalls.map((call) => call.text)).toEqual(["完成。"])
})

test("auto-speaks a root session even when another session is focused", async () => {
  const harness = makeHarness({ sessionID: "focused" })
  addAssistant(harness, "other", "b1", "后台会话完成")
  await fire(harness, "other")
  expect(speakCalls.map((call) => call.text)).toEqual(["后台会话完成"])
})

test("ignores subagent session completions", async () => {
  const harness = makeHarness({ rootOf: (id) => (id === "sub" ? "parent" : id) })
  addAssistant(harness, "sub", "c1", "子代理完成")
  await fire(harness, "sub")
  expect(speakCalls).toHaveLength(0)
})

test("fills missing persisted settings from defaults without overwriting existing ones", () => {
  const harness = makeHarness({
    existingSettings: {
      enabled: false,
      rate: 1.5,
      mode: "full",
      voice: "old-voice",
      localVoice: "old-local-voice",
    },
  })
  expect(harness.settings).toMatchObject({
    enabled: false,
    rate: 1.5,
    mode: "full",
    voice: "old-voice",
    localVoice: "old-local-voice",
    engine: "edge",
  })
})

test("does not speak when auto-speak is disabled", async () => {
  const harness = makeHarness({ enabled: false })
  addAssistant(harness, "s1", "a1", "关闭时不读。")
  await fire(harness, "s1")
  expect(speakCalls).toHaveLength(0)
})

test("does not repeat a message in the same session", async () => {
  const harness = makeHarness()
  addAssistant(harness, "s1", "a1", "只读一次。")
  await fire(harness, "s1")
  await fire(harness, "s1")
  expect(speakCalls).toHaveLength(1)
})

test("returning to a previous session does not repeat its already-spoken reply", async () => {
  const harness = makeHarness()
  addAssistant(harness, "s1", "a1", "第一会话")
  addAssistant(harness, "s2", "b1", "第二会话")

  await fire(harness, "s1")
  harness.state.route = { type: "session", sessionID: "s2" }
  await fire(harness, "s2")
  harness.state.route = { type: "session", sessionID: "s1" }
  await fire(harness, "s1")

  expect(speakCalls.map((call) => call.text)).toEqual(["第一会话", "第二会话"])
})

test("debug logging writes to OPENCODE_TTS_DEBUG_LOG", async () => {
  const harness = makeHarness()
  addAssistant(harness, "s1", "a1", "日志。")
  await fire(harness, "s1")
  await new Promise((resolve) => setTimeout(resolve, 20))
  expect(await readFile(debugLog, "utf8")).toContain("execution.succeeded")
})
