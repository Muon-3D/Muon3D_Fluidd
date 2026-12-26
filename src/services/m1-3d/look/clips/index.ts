import { colour } from './colour'
import { homing } from './homing'
import { lever } from './lever'
import { mesh } from './mesh'
import { part } from './part'
import type { Clip } from './play'
import { plate } from './plate'
import { spine } from './spine'
import { touch } from './touch'

/** Every clip, in the order they are laid on the picture: a later one may change what an earlier one did. */
export const CLIPS: readonly Clip[] = [
  plate,
  part,
  lever,
  spine,
  colour,
  homing,
  mesh,
  touch
]
