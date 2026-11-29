import { tags as t, tagHighlighter } from '@lezer/highlight'

// The classes code is coloured by (#1129), in place of lezer's classHighlighter, which has none
// for a function: a call, a definition and a plain variable all came out as tok-variableName.
// Each class is a role that style.css colours from a --syn-* token, so every code theme fills the
// same sixteen: keyword, string, escape, number, constant, comment, function, type, property,
// variable, operator, punctuation, tag, attribute, heading and invalid. A few more only set a
// style or borrow a role's colour (meta, links, strong and emphasis, a diff file's lines).
//
// The most specific rule wins: a function call, tagged function(variableName), is a function, and
// a plain variableName is a variable. Tags the rules don't name fall back to their parents, so
// controlKeyword is a keyword and integer a number.
export const codeHighlighter = tagHighlighter([
  { tag: t.keyword, class: 'tok-keyword' },
  // A template string is special(string) in JavaScript: a string, with its escapes marked.
  { tag: [t.string, t.docString, t.character, t.attributeValue, t.special(t.string)], class: 'tok-string' },
  { tag: [t.escape, t.regexp], class: 'tok-escape' },
  { tag: [t.number, t.unit], class: 'tok-number' },
  { tag: [t.bool, t.null, t.atom, t.self, t.color], class: 'tok-constant' },
  { tag: [t.constant(t.variableName), t.constant(t.propertyName)], class: 'tok-constantName' },
  { tag: t.comment, class: 'tok-comment' },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.function(t.definition(t.variableName)), t.macroName], class: 'tok-function' },
  { tag: [t.typeName, t.className, t.namespace], class: 'tok-type' },
  { tag: [t.propertyName, t.definition(t.propertyName)], class: 'tok-property' },
  { tag: [t.variableName, t.labelName], class: 'tok-variable' },
  { tag: t.operator, class: 'tok-operator' },
  // The . between an object and its property is lezer's derefOperator; it reads as punctuation.
  { tag: [t.punctuation, t.derefOperator], class: 'tok-punctuation' },
  { tag: t.tagName, class: 'tok-tag' },
  { tag: t.attributeName, class: 'tok-attribute' },
  { tag: t.heading, class: 'tok-heading' },
  { tag: t.invalid, class: 'tok-invalid' },
  { tag: [t.meta, t.annotation, t.processingInstruction, t.documentMeta], class: 'tok-meta' },
  { tag: [t.link, t.url], class: 'tok-link' },
  { tag: t.strong, class: 'tok-strong' },
  { tag: t.emphasis, class: 'tok-emphasis' },
  { tag: t.strikethrough, class: 'tok-strike' },
  { tag: t.inserted, class: 'tok-inserted' },
  { tag: t.deleted, class: 'tok-deleted' },
  { tag: t.changed, class: 'tok-changed' },
])
