import hljs from 'highlight.js/lib/core'
import java from 'highlight.js/lib/languages/java'

hljs.registerLanguage('java', java)

export interface SourceLine {
  offset: number
  text: string
  tokens: {text: string, classes: string}[]
}

export function readSource(source: string, highlightJava: boolean) {
  let offset = 0
  const lines = source.split('\n').map(raw => {
    const text = raw.replace(/\r$/, '')
    const line: SourceLine = {offset, text, tokens: []}
    offset += raw.length + 1
    return line
  })

  if (!highlightJava) {
    for (const line of lines) line.tokens.push({text: line.text, classes: ''})
    return lines
  }

  const template = document.createElement('template')
  template.innerHTML = hljs.highlight(lines.map(line => line.text).join('\n'), {language: 'java'}).value
  let index = 0

  function collect(node: Node, parentClasses = '') {
    if (node.nodeType === Node.TEXT_NODE) {
      const parts = (node.textContent ?? '').split('\n')
      for (const [part, text] of parts.entries()) {
        if (part > 0) index += 1
        if (text) lines[index].tokens.push({text, classes: parentClasses})
      }
      return
    }

    const classes = [parentClasses, node instanceof Element ? node.className : ''].filter(Boolean).join(' ')
    for (const child of node.childNodes) collect(child, classes)
  }

  collect(template.content)
  return lines
}
