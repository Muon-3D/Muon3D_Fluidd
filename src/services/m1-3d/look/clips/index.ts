import type { Clip } from './play'
import { connector } from './connector'
import { filament } from './filament'
import { plate } from './plate'

/** Every clip, in the order they are laid on the picture: a later one may change what an earlier one did. */
export const CLIPS: readonly Clip[] = [plate, connector, filament]
