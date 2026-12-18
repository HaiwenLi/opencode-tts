// opencode-tts - TUI plugin: speaks a short summary of each assistant reply.
//
// Text stays complete in the transcript; only the spoken channel is compressed.
// A reply can pin its spoken line with a line starting "🗣"; otherwise the
// plugin speaks a trimmed plain-text excerpt (summary mode) or more of the
// reply (full mode).
//
// Commands:
//   /speak        speak the latest assistant reply now
//   /voice        voice settings: auto on/off, speed 1x/1.5x/2x/3x, mode, test
import { Plugin } from "@opencode/plugin/tui"
import { speak, DEFAULT_PIPER_MODEL } from "./speak.js"
import { appendFile } from "node:fs/promises"
import { readdirSync } from "node:fs"
import { basename, dirname, join } from "node:path"

const DEBUG_LOG = `${process.env.USERPROFILE ?? "."}\\.local\\share\\opencode\\tts-debug.log`
function debug(...parts) {
  const line = `${new Date().toISOString()} ${parts.join(" ")}\n`
  return appendFile(DEBUG_LOG, line).catch(() => {})
}

const SPOKEN_MARKER = /^[🗣🔊]\s*(.+)$/mu

function stripMarkdown(markdown) {
  return markdown
    .replace(/```[\s\S]*?```/g, " 代码略。 ")
    .replace(/`([^`]+)`/g, "$1")
    .replace(/!\[[^\]]*\]\([^)]*\)/g, "")
    .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
    .replace(/^#{1,6}\s+/gm, "")
    .replace(/[*_]{1,3}([^*_]+)[*_]{1,3}/g, "$1")
    .replace(/^\s*[-*]\s+/gm, "")
    .replace(/\s+/g, " ")
    .trim()
}

function clip(text, max) {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const stop = Math.max(
    cut.lastIndexOf("。"), cut.lastIndexOf("！"), cut.lastIndexOf("？"),
    cut.lastIndexOf("；"), cut.lastIndexOf(". "), cut.lastIndexOf("; "),
  )
  return stop > max * 0.5 ? cut.slice(0, stop + 1) : cut
}

export default Plugin.define({
  id: "local.tts",
  setup(context) {
    const defaults = {
      enabled: true,
      rate: 2,
      mode: "summary",
      voice: "zh-CN-YunxiNeural",
      localVoice: "Microsoft Huihui Desktop",
      engine: "edge",
      piperModel: DEFAULT_PIPER_MODEL,
    }
    const [settings, updateSettings] = context.storage.store("settings", { initial: defaults })
    // Persisted settings from an older plugin version lack newer fields;
    // storage does not merge `initial` into an existing value, so fill gaps.
    const patch = Object.fromEntries(Object.entries(defaults).filter(([key]) => settings[key] === undefined))
    if (Object.keys(patch).length > 0) {
      void updateSettings((draft) => Object.assign(draft, patch))
    }

    let queue = Promise.resolve()
    let lastSpoken = ""
    void debug("setup", JSON.stringify(settings))

    function enqueue(text) {
      const trimmed = String(text ?? "").trim()
      if (!trimmed) return
      debug("enqueue", `len=${trimmed.length}`, `rate=${settings.rate}`)
      queue = queue
        .then(async () => {
          const started = Date.now()
          await speak(trimmed, {
            rate: settings.rate,
            voice: settings.voice,
            localVoice: settings.localVoice,
            engine: settings.engine,
            piperModel: settings.piperModel,
          })
          debug("spoken", `ms=${Date.now() - started}`)
        })
        .catch((error) => {
          debug("speak-error", error.message)
          context.ui.toast.show({ message: `语音失败: ${error.message}`, variant: "error" })
        })
    }

    function latestAssistant(sessionID) {
      const messages = context.data.session.message.list(sessionID) ?? []
      for (let i = messages.length - 1; i >= 0; i--) {
        if (messages[i].type === "assistant") return messages[i]
      }
    }

    function spokenText(message) {
      const text = (message.content ?? [])
        .filter((part) => part.type === "text")
        .map((part) => part.text)
        .join("\n")
        .trim()
      const marked = text.match(SPOKEN_MARKER)
      if (marked) return marked[1]
      const clean = stripMarkdown(text)
      return clip(clean, settings.mode === "full" ? 1500 : 120)
    }

    async function speakLatest(sessionID, { force = false } = {}) {
      if (!sessionID) return
      await context.data.session.message.sync(sessionID)
      const message = latestAssistant(sessionID)
      debug("speakLatest", sessionID, message ? `msg=${message.id}` : "no-message")
      if (!message) return
      if (!force && message.id === lastSpoken) return
      lastSpoken = message.id
      enqueue(spokenText(message))
    }

    const stop = context.data.on("session.execution.succeeded", (event) => {
      const sessionID = event.data.sessionID
      // The router may point at another tab than the one that just ran, so
      // match on the event's own session. Root-only keeps subagents silent.
      const isRoot = context.data.session.root(sessionID) === sessionID
      debug("execution.succeeded", `event=${sessionID}`, `root=${isRoot}`, `enabled=${settings.enabled}`)
      if (!settings.enabled || !isRoot) return
      void speakLatest(sessionID).catch((error) => debug("auto-error", error.message))
    })

    const EDGE_VOICES = [
      "zh-CN-XiaoxiaoNeural",
      "zh-CN-XiaoyiNeural",
      "zh-CN-YunxiNeural",
      "zh-CN-YunjianNeural",
      "zh-CN-YunyangNeural",
      "zh-TW-HsiaoChenNeural",
      "zh-HK-HiuGaaiNeural",
    ]
    const LOCAL_VOICES = [
      "Microsoft Huihui Desktop",
      "Microsoft Huihui",
      "Microsoft Kangkang",
      "Microsoft Yaoyao",
      "Microsoft Hanhan Desktop",
      "Microsoft Hanhan",
      "Microsoft Yating",
      "Microsoft Zhiwei",
    ]
    const ENGINE_LABELS = { edge: "在线 edge", local: "本地 SAPI", piper: "Piper 离线" }

    function engineLabel(engine) {
      return ENGINE_LABELS[engine] ?? ENGINE_LABELS.edge
    }

    function piperModels() {
      try {
        const dir = dirname(settings.piperModel ?? DEFAULT_PIPER_MODEL)
        return readdirSync(dir)
          .filter((file) => file.endsWith(".onnx"))
          .map((file) => join(dir, file))
      } catch {
        return []
      }
    }

    function currentVoiceLabel() {
      if (settings.engine === "piper") return basename(settings.piperModel ?? DEFAULT_PIPER_MODEL)
      if (settings.engine === "local") return settings.localVoice ?? defaults.localVoice
      return settings.voice ?? defaults.voice
    }

    async function pickVoice() {
      if (settings.engine === "piper") {
        const models = piperModels()
        if (models.length === 0) {
          context.ui.toast.show({ message: "没有找到 Piper 模型", variant: "warning" })
          return
        }
        const current = models.find((model) => basename(model) === basename(settings.piperModel ?? "")) ?? models[0]
        const choice = await context.ui.dialog.select({
          title: "音色 (Piper)",
          current,
          options: models.map((model) => ({ title: basename(model), value: model, category: "Piper" })),
        })
        if (!choice) return
        await updateSettings((draft) => { draft.piperModel = choice })
        context.ui.toast.show({ message: `音色: ${basename(choice)}`, variant: "success" })
        return
      }
      const local = settings.engine === "local"
      const voices = local ? LOCAL_VOICES : EDGE_VOICES
      const current = local ? (settings.localVoice ?? LOCAL_VOICES[0]) : (settings.voice ?? EDGE_VOICES[0])
      const choice = await context.ui.dialog.select({
        title: `音色 (${local ? "本地" : "在线 edge"})`,
        current,
        options: voices.map((voice) => ({ title: voice, value: voice, category: local ? "本地" : "在线" })),
      })
      if (!choice) return
      await updateSettings((draft) => {
        if (local) draft.localVoice = choice
        else draft.voice = choice
      })
      context.ui.toast.show({ message: `音色: ${choice}`, variant: "success" })
    }

    async function pickEngine() {
      const choice = await context.ui.dialog.select({
        title: "引擎",
        current: settings.engine,
        options: [
          { title: "在线 edge（音质最好，需联网）", value: "edge", category: "在线" },
          { title: "本地 SAPI（离线，机器音）", value: "local", category: "离线" },
          { title: "Piper 离线（离线，更自然）", value: "piper", category: "离线" },
        ],
      })
      if (!choice) return
      await updateSettings((draft) => { draft.engine = choice })
      context.ui.toast.show({ message: `引擎: ${engineLabel(choice)}`, variant: "success" })
    }

    async function openSettings() {
      // Keep the menu open after each change: a one-shot dialog looks like
      // "nothing can be selected" because it closes on every choice.
      for (;;) {
        const choice = await context.ui.dialog.select({
          title: "语音设置（Esc 退出）",
          current: settings.enabled ? "auto-on" : "auto-off",
          options: [
            { title: `自动朗读: ${settings.enabled ? "开" : "关"}`, value: settings.enabled ? "auto-off" : "auto-on", category: "开关" },
            { title: `语速: ${settings.rate}x`, value: "rate-pick", category: "语速" },
            { title: `模式: ${settings.mode === "summary" ? "摘要" : "全文"}`, value: settings.mode === "summary" ? "mode-full" : "mode-summary", category: "模式" },
            { title: `引擎: ${engineLabel(settings.engine)}`, value: "engine-pick", category: "引擎" },
            { title: `音色: ${currentVoiceLabel()}`, value: "voice-pick", category: "引擎" },
            { title: "测试声音", value: "test", category: "其他" },
          ],
        })
        if (!choice) return
        if (choice === "auto-on" || choice === "auto-off") {
          const enabled = choice === "auto-on"
          await updateSettings((draft) => { draft.enabled = enabled })
          context.ui.toast.show({ message: `自动朗读已${enabled ? "开启" : "关闭"}`, variant: "success" })
        } else if (choice === "rate-pick") {
          const rate = await context.ui.dialog.select({
            title: "语速",
            current: String(settings.rate),
            options: [1, 1.5, 2, 3].map((value) => ({ title: `${value}x`, value: String(value), category: "语速" })),
          })
          if (rate) {
            await updateSettings((draft) => { draft.rate = Number(rate) })
            context.ui.toast.show({ message: `语速 ${rate} 倍`, variant: "success" })
          }
        } else if (choice === "mode-full" || choice === "mode-summary") {
          const mode = choice === "mode-full" ? "full" : "summary"
          await updateSettings((draft) => { draft.mode = mode })
          context.ui.toast.show({ message: `朗读模式: ${mode === "full" ? "全文" : "摘要"}`, variant: "success" })
        } else if (choice === "engine-pick") {
          await pickEngine()
        } else if (choice === "voice-pick") {
          await pickVoice()
        } else if (choice === "test") {
          enqueue(`语音测试，当前语速 ${settings.rate} 倍。`)
        }
      }
    }

    context.keymap.layer(() => ({
      mode: "global",
      commands: [
        {
          id: "local.tts.speak",
          title: "Voice: speak last reply",
          group: "Voice",
          slash: { name: "speak" },
          run: () => {
            void debug("manual-speak")
            const route = context.ui.router.current()
            if (route.type !== "session") {
              context.ui.toast.show({ message: "请先进入一个会话", variant: "warning" })
              return
            }
            void speakLatest(route.sessionID, { force: true }).catch(() => {})
          },
        },
        {
          id: "local.tts.settings",
          title: "Voice: settings",
          group: "Voice",
          slash: { name: "voice" },
          run: () => openSettings(),
        },
      ],
    }))

    return () => stop()
  },
})
