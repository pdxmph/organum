/**
 * Key names for the keyboard in front of the user (issue #33). The app's copy names the chord key
 * "Opt" (or "Option"), the Mac's name for it; on Windows and Linux the same key is Alt (Emacs's
 * Meta everywhere). Off Apple devices the labels say Alt instead, so nobody has to work it out.
 */

/** A Mac, iPhone or iPad: the keyboards with an Option key. iPadOS reports itself as a Mac. */
export function isApple(nav: Pick<Navigator, 'platform' | 'userAgent'> | undefined = globalThis.navigator): boolean {
  if (!nav) return true
  const hint = (nav as Navigator & { userAgentData?: { platform?: string } }).userAgentData?.platform
  if (hint) return /mac|ios/i.test(hint)
  return /Mac|iPhone|iPad|iPod/.test(nav.platform || nav.userAgent || '')
}

/** `text` with Opt and Option named Alt off Apple keyboards; unchanged on them. */
export function keyLabel(text: string, apple: boolean = isApple()): string {
  return apple ? text : text.replace(/\b(?:Opt|Option)\b/g, 'Alt')
}

/** The one line that says what the chord key is, for the key reference and the welcome. */
export function optKeyNote(apple: boolean = isApple()): string {
  return apple
    ? 'Opt is the Option key (⌥). On Windows and Linux it is Alt, and the app shows Alt there.'
    : 'Alt is the key Mac keyboards call Option (Opt), and Emacs calls Meta.'
}
