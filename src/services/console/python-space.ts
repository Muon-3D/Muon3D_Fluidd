/**
 * What Python 3's str.isspace() takes for white space, which is what Klipper's
 * strip() and split() remove (KAN-13311). JavaScript's trim() differs: it keeps
 * \x1c-\x1f and \x85, and removes \ufeff. No imports.
 */
export const PY_SPACE = '\\t\\n\\x0b\\x0c\\r\\x1c-\\x1f \\x85\\xa0\\u1680\\u2000-\\u200a\\u2028\\u2029\\u202f\\u205f\\u3000'

const ENDS = new RegExp(`^[${PY_SPACE}]+|[${PY_SPACE}]+$`, 'g')
const RUNS = new RegExp(`[${PY_SPACE}]+`)

/** str.strip() */
export const pyStrip = (text: string) => text.replace(ENDS, '')

/** The first of str.split(). */
export const pyFirstWord = (text: string) => pyStrip(text).split(RUNS)[0]
