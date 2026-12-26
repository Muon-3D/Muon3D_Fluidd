import { homing } from './homing'
import type { Clip } from './play'
import { plate } from './plate'
import { touch } from './touch'

/** Every clip, in the order they are laid on the picture: a later one may change what an earlier one did. */
export const CLIPS: readonly Clip[] = [
  plate,
  homing,
  touch
]
