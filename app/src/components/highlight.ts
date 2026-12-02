/**
 * Minimal highlighter for short code cards (plans/01 §4.4, plans/04 §6.2).
 * ponytail: per-line regex lexer; strings and block comments spanning lines aren't tracked.
 * Upgrade path: Lezer grammars or Shiki at build time if content needs it.
 */
export type TokenClass = 'kw' | 'str' | 'num' | 'com' | 'mac' | 'ty'
export interface Token {
  text: string
  c?: TokenClass
}

const RUST_KEYWORDS =
  'as|async|await|break|const|continue|dyn|else|enum|false|fn|for|if|impl|in|let|loop|match|mod|move|mut|pub|ref|return|self|Self|static|struct|trait|true|type|unsafe|use|where|while'
const BASH_KEYWORDS = 'if|then|else|elif|fi|for|in|do|done|while|until|case|esac|function|return|local|export'

const lexer = (parts: string[]) => new RegExp(parts.join('|'), 'g')

/** Token rules by language (a topic's `language.highlighter`, plans/04 §6.2). One alternation per class. */
const LANGUAGES: Record<string, RegExp> = {
  rust: lexer([
    String.raw`(?<com>//.*$|/\*.*?\*/)`,
    String.raw`(?<str>b?"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])')`,
    String.raw`(?<mac>\b[a-z_][a-z0-9_]*!)`,
    String.raw`(?<kw>\b(?:${RUST_KEYWORDS})\b)`,
    String.raw`(?<num>\b\d[\d_]*(?:\.\d[\d_]*)?(?:[iu](?:8|16|32|64|128|size)|f32|f64)?\b)`,
    String.raw`(?<ty>\b[A-Z][A-Za-z0-9_]*\b)`,
  ]),
  // Variables take the macro colour; `#` starts a comment only at a word start (not `$#`).
  bash: lexer([
    String.raw`(?<com>(?:^|(?<=\s))#.*$)`,
    String.raw`(?<str>"(?:\\.|[^"\\])*"|'[^']*')`,
    String.raw`(?<mac>\$\{[^}]*\}|\$[A-Za-z_][A-Za-z0-9_]*|\$[0-9#?!@*$-])`,
    String.raw`(?<kw>(?<![\w-])(?:${BASH_KEYWORDS})(?![\w-]))`,
    String.raw`(?<num>(?<![\w-])\d+(?![\w-]))`,
  ]),
}

/** Tokens of one line; a language without rules comes back as plain text. */
export function highlight(line: string, lang: string | undefined): Token[] {
  const RE = lang ? LANGUAGES[lang] : undefined
  if (!RE) return [{ text: line }]
  const out: Token[] = []
  let last = 0
  for (const m of line.matchAll(RE)) {
    if (m.index > last) out.push({ text: line.slice(last, m.index) })
    const c = Object.entries(m.groups!).find(([, v]) => v !== undefined)![0] as TokenClass
    out.push({ text: m[0], c })
    last = m.index + m[0].length
  }
  if (last < line.length) out.push({ text: line.slice(last) })
  return out
}
