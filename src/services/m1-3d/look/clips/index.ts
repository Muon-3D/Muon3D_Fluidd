import { activity, fault } from './activity'
import { aside } from './aside'
import { colour } from './colour'
import { connector } from './connector'
import { fans } from './fans'
import { filament } from './filament'
import { flush } from './flush'
import { heat } from './heat'
import { homing } from './homing'
import { lever } from './lever'
import { mesh } from './mesh'
import { part } from './part'
import { plate } from './plate'
import type { Clip } from './play'
import { spine } from './spine'
import { touch } from './touch'

/** Every clip, in the order they are laid on the picture: a later one may change what an earlier one did. */
export const CLIPS: readonly Clip[] = [
  // The toolhead first, which clears the way for the spine; then the spine: what comes back with it waits until it is up.
  flush,
  spine,
  plate,
  connector,
  part,
  aside,
  lever,
  filament,
  colour,
  heat,
  fans,
  homing,
  mesh,
  touch,
  // The last to speak is what a screen reader hears when several change at once.
  fault,
  activity
]
