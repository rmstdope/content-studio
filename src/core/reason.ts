/**
 * A failure's reason as it is quoted after a colon inside a sentence: without its full stop, and a
 * sentence of the studio's own opening in lower case. Anything else, such as a file's path, is kept
 * as written.
 */
export function quotedReason(reason: string): string {
  const plain = reason.replace(/\.$/, '')
  return /^(The|This|That|No|A|An|Nothing|Another) /.test(plain)
    ? plain.charAt(0).toLowerCase() + plain.slice(1)
    : plain
}
