// Mock data for the Library v2 mockups (5 Nov 2026). Not wired to the model
// service: the build replaces this with /v1/public/discover, the feed and
// the account's own Library.

export interface LibModel {
  id: string
  title: string
  img: string
  author: string
  initials: string
  authorColour: string
  likes: number
  prints: number
  material: string
  time: string
  grams: string
  /** Sliced for the M1 and tested by Muon Labs or the author. */
  m1: boolean
  /** Fits the open printer's build volume. */
  fits: boolean
  tags: string[]
  colours: string[]
  category: 'Functional' | 'Home' | 'Toys' | 'Calibration' | 'Art'
  sliced: boolean
  rating: number
}

const img = (n: number) => `${import.meta.env.BASE_URL}library-mock/m${n}.svg`

const raw: Array<[string, number, string, string, string, number, number, string, string, string, boolean, LibModel['category'], string[]]> = [
  ['Hex planter, self-watering', 0, 'Wren Atelier', 'WA', '#ff9f0a', 1842, 412, 'PLA', '3h 05m', '98 g', true, 'Home', ['planter', 'home', 'no-supports']],
  ['Spiral vase, 12 petals', 1, 'Okoro', 'OK', '#ff453a', 2310, 980, 'PLA', '5h 40m', '61 g', true, 'Art', ['vase', 'spiral-mode']],
  ['Planetary gear set', 2, 'Mina Lund', 'ML', '#64d2ff', 964, 205, 'PETG', '2h 12m', '44 g', false, 'Functional', ['gears', 'print-in-place']],
  ['Calibration dice, tolerance', 3, 'Muon Labs', 'M', '#80d6d1', 5120, 2400, 'PLA', '0h 38m', '9 g', true, 'Calibration', ['calibration', 'tolerance']],
  ['Desk bracket, 25 mm clamp', 4, 'Tobias R.', 'TR', '#bf5af2', 733, 141, 'PETG', '1h 45m', '37 g', false, 'Functional', ['desk', 'bracket']],
  ['Pocket robot, no supports', 5, 'Wren Atelier', 'WA', '#ff9f0a', 3478, 1590, 'PLA', '2h 58m', '52 g', true, 'Toys', ['toy', 'no-supports']],
  ['Cable clip, 6-pack', 6, 'Okoro', 'OK', '#ff453a', 1204, 877, 'PLA', '0h 52m', '14 g', true, 'Functional', ['cable', 'desk']],
  ['Harbour boat, 0.2 mm', 7, 'Mina Lund', 'ML', '#64d2ff', 2866, 1204, 'PLA', '1h 59m', '31 g', true, 'Calibration', ['benchmark', 'boat']],
  ['Phone stand, folding', 8, 'Tobias R.', 'TR', '#bf5af2', 1590, 640, 'PETG', '2h 20m', '46 g', false, 'Home', ['phone', 'desk']],
  ['Knurled knob, M5', 9, 'Muon Labs', 'M', '#80d6d1', 402, 96, 'PETG', '0h 24m', '7 g', true, 'Functional', ['knob', 'hardware']],
  ['Ring organiser tray', 10, 'Okoro', 'OK', '#ff453a', 611, 150, 'PLA', '1h 10m', '22 g', false, 'Home', ['organiser', 'tray']],
  ['Mini bust, hollowed', 11, 'Wren Atelier', 'WA', '#ff9f0a', 2002, 730, 'PLA', '4h 12m', '58 g', false, 'Art', ['bust', 'figure']]
]

export const MODELS: LibModel[] = raw.map((r, i) => ({
  id: `m${r[1]}`,
  title: r[0],
  img: img(r[1]),
  author: r[2],
  initials: r[3],
  authorColour: r[4],
  likes: r[5],
  prints: r[6],
  material: r[7],
  time: r[8],
  grams: r[9],
  m1: r[10],
  fits: i !== 11,
  category: r[11],
  tags: r[12],
  colours: ['#4fb3ad', '#e8b04b', '#e0675b', '#f4f6f7', '#5b93d6'],
  sliced: r[10] || i % 3 === 0,
  rating: 4.2 + ((i * 7) % 8) / 10
}))

export const byId = (id: string) => MODELS.find(m => m.id === id) as LibModel

export interface FeedPost {
  id: string
  model: string
  who: string
  initials: string
  colour: string
  /** What happened: made it, shared it, remixed it. */
  verb: 'made' | 'shared' | 'remixed'
  when: string
  text: string
  printer: string
  likes: number
  comments: number
  tall: boolean
}

export const FEED: FeedPost[] = [
  { id: 'p1', model: 'm5', who: 'Ines Duarte', initials: 'ID', colour: '#30d158', verb: 'made', when: '12 min', text: 'First print off the M1. No supports, really is no supports.', printer: 'M1 · 0.2 mm · PLA Silk Green', likes: 214, comments: 18, tall: true },
  { id: 'p2', model: 'm1', who: 'Okoro', initials: 'OK', colour: '#ff453a', verb: 'shared', when: '1 h', text: 'Twelve petals, single wall, 5 h 40 m in spiral mode. Sliced for the M1.', printer: 'M1 · vase mode · PLA Coral', likes: 482, comments: 41, tall: false },
  { id: 'p3', model: 'm3', who: 'Sam Patel', initials: 'SP', colour: '#64d2ff', verb: 'made', when: '2 h', text: '0.1 mm gap fits on the second try after a Z offset tweak.', printer: 'M1 · 0.12 mm · PLA White', likes: 96, comments: 7, tall: false },
  { id: 'p4', model: 'm0', who: 'Wren Atelier', initials: 'WA', colour: '#ff9f0a', verb: 'remixed', when: '3 h', text: 'Remixed the hex planter with a deeper reservoir. Waters for a week.', printer: 'M1 · 0.2 mm · PLA Teal', likes: 331, comments: 25, tall: true },
  { id: 'p5', model: 'm7', who: 'Mina Lund', initials: 'ML', colour: '#64d2ff', verb: 'made', when: '5 h', text: 'Boat at 0.2 mm, straight off the plate. The overhangs on the cabin roof are clean.', printer: 'M1 · 0.2 mm · PLA Blue', likes: 158, comments: 12, tall: false },
  { id: 'p6', model: 'm8', who: 'Tobias R.', initials: 'TR', colour: '#bf5af2', verb: 'shared', when: 'yesterday', text: 'Folding phone stand, two hinges printed in place.', printer: 'M1 · 0.16 mm · PETG Teal', likes: 87, comments: 9, tall: true }
]

export interface Collection {
  id: string
  name: string
  count: number
  models: string[]
}

export const COLLECTIONS: Collection[] = [
  { id: 'c1', name: 'Workshop', count: 18, models: ['m4', 'm9', 'm2', 'm6'] },
  { id: 'c2', name: 'Gifts', count: 7, models: ['m1', 'm11', 'm0', 'm5'] },
  { id: 'c3', name: 'Calibration', count: 5, models: ['m3', 'm7', 'm9', 'm2'] }
]

/** Yours: what you sliced, saved and uploaded. */
export const YOURS = {
  continueId: 'm0',
  recent: ['m0', 'm3', 'm6', 'm4', 'm9', 'm2'],
  saved: ['m1', 'm5', 'm7', 'm8', 'm11', 'm10'],
  uploads: ['m4', 'm9', 'm2']
}

export const PRINTERS = [
  { id: 'boxwood', name: 'Boxwood', state: 'printing', detail: 'printing 42%' },
  { id: 'walnut', name: 'Walnut', state: 'idle', detail: 'idle' }
]

export const fmt = (n: number) => n >= 1000 ? `${(n / 1000).toFixed(1)}k` : `${n}`
