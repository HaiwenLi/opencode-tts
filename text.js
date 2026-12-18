// Turn an assistant message into the text that should be spoken.

// Accept both U+1F5E3/U+1F50A alone and emoji followed by U+FE0F (variation selector).
export const SPOKEN_MARKER = /^[🗣🔊]\uFE0F?\s*(.+)$/mu

export function stripMarkdown(markdown) {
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

export function clip(text, max) {
  if (text.length <= max) return text
  const cut = text.slice(0, max)
  const stop = Math.max(
    cut.lastIndexOf("。"), cut.lastIndexOf("！"), cut.lastIndexOf("？"),
    cut.lastIndexOf("；"), cut.lastIndexOf(". "), cut.lastIndexOf("; "),
  )
  return stop > max * 0.5 ? cut.slice(0, stop + 1) : cut
}

export function spokenText(message, mode = "summary") {
  const text = (message.content ?? [])
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n")
    .trim()
  const marked = text.match(SPOKEN_MARKER)
  if (marked) return marked[1]
  const clean = stripMarkdown(text)
  return clip(clean, mode === "full" ? 1500 : 120)
}
