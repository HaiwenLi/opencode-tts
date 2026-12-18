import { expect, test } from "bun:test"
import { spokenText } from "./text.js"

const message = (text) => ({ type: "assistant", content: [{ type: "text", text }] })

test("spoken marker accepts the emoji variation selector", () => {
  const text = "先想一下。\n🗣️ 已完成，测试通过。\n更多细节"
  expect(spokenText(message(text), "summary")).toBe("已完成，测试通过。")
})

test("spoken marker still works without the variation selector", () => {
  const text = "先想一下。\n🗣 已完成。\n更多细节"
  expect(spokenText(message(text), "summary")).toBe("已完成。")
})

test("summary mode strips markdown and respects the 120 character limit", () => {
  const text = "# 标题\n\n**完成** `code` " + "这是一段很长的内容。".repeat(40)
  const out = spokenText(message(text), "summary")
  expect(out).not.toContain("**")
  expect(out).not.toContain("`")
  expect(out.length).toBeLessThanOrEqual(120)
})

test("summary mode cuts at the last sentence boundary in the second half of the limit", () => {
  const firstSentence = "甲".repeat(80) + "。"
  const out = spokenText(message(firstSentence + "乙".repeat(100) + "。"), "summary")
  expect(out).toBe(firstSentence)
})

test("full mode allows more text than summary mode", () => {
  const text = "这是一段很长的内容。".repeat(40)
  const summary = spokenText(message(text), "summary")
  const full = spokenText(message(text), "full")
  expect(summary.length).toBe(120)
  expect(full.length).toBeGreaterThan(120)
  expect(full.length).toBeLessThanOrEqual(1500)
})

test("code blocks are replaced instead of spoken verbatim", () => {
  const out = spokenText(message("开始。\n```js\nconst secret = 1\n```\n结束。"), "summary")
  expect(out).not.toContain("secret")
  expect(out).toContain("代码略")
})
