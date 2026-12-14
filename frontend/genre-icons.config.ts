/**
 * Which icons a genre can be given (see genreIconsPlugin in vite.config.ts):
 * Tabler's, filtered by the rules below, and a few of Lucide's and of UIX's,
 * listed one by one in LUCIDE and UIX.
 *
 * Tabler has some five thousand icons, most of them interface glyphs that say
 * nothing about a genre: arrows, letters, file and database variants, brand
 * logos. The set offered is what is left after the rules below, applied in
 * this order:
 *
 * 1. KEPT icons stay, whatever the rules below say of them.
 * 2. Every icon of a category in DROPPED_CATEGORIES goes.
 * 3. So does every modifier variant (DROPPED_SUFFIXES): "car-off",
 *    "map-plus", "camera-bitcoin"... the icon they modify is already there.
 * 4. So do the families of interface glyphs DROPPED_PATTERNS names, which
 *    no suffix tells apart: "http-get", "battery-3", "rewind-forward-10"...
 * 5. And DROPPED, single icons no genre would ever want: a product
 *    ("airpods-l"), a legal mark ("trademark"), a setting ("hdr").
 *
 * SUGGESTED comes first in the picker, in its own order, and its icons stay
 * in their own category as well.
 *
 * A name that leaves the set stays in the genres that already have it: the
 * icon keeps showing there, it is only no longer offered.
 */

/** The categories of Tabler's icons.json that the picker leaves out. */
export const DROPPED_CATEGORIES = new Set([
  'Arrows',
  'Badges',
  'Brand',
  'Charts',
  'Currencies',
  'Database',
  'Design',
  'Development',
  'Document',
  'Electrical',
  'Extensions',
  'Gender',
  'Gestures',
  'Laundry',
  'Letters',
  'Logic',
  'Math',
  'Numbers',
  'System',
  'Text',
  'Version control',
  // Networking diagrams and HTTP verbs; "binary" and "network" are kept.
  'Computers',
  // Camera settings; "aperture", "macro" and "polaroid" are kept.
  'Photography',
  'Zodiac',
])

/** The endings of Tabler's modifier variants. */
export const DROPPED_SUFFIXES = [
  'off',
  'plus',
  'minus',
  'check',
  'x',
  'up',
  'down',
  'left',
  'right',
  'share',
  'search',
  'cog',
  'heart',
  'star',
  'bolt',
  'code',
  'dollar',
  'exclamation',
  'question',
  'pause',
  'pin',
  'cancel',
  'edit',
  'lock',
  'discount',
  'spark',
  'sparkle',
  'ai',
  'bitcoin',
  'euro',
  'pound',
  'rupee',
  'taka',
  'yen',
  'yuan',
  'monero',
  'money',
  'flame',
  'key',
  'shield',
  'link',
  'move',
  'back',
  'stats',
  'analytics',
  'dot',
  'eco',
  'hand',
  'signal',
  'charging',
  'wifi',
  'forward',
  'reply',
  'report',
  'user',
  'circle-user',
  'percentage',
  'asterisk',
  'forbid',
  'forbid-2',
  'minus-2',
  'plus-2',
  'dashed',
]

/** Families of interface glyphs, by name. */
export const DROPPED_PATTERNS = [
  /^http-/,
  /^error-/,
  /^topology-/,
  /^exposure/,
  /^brightness/,
  /^contrast/,
  /^focus/,
  /^battery/,
  /^cell-signal/,
  /^signal-/,
  /^antenna-bars/,
  /^wifi-/,
  /^device-sim/,
  /^device-mobile-/,
  /^phone-/,
  /^keyboard-/,
  /^keyframe/,
  /^rewind-/,
  /^picture-in-picture/,
  /^player-(eject|record|skip|stop|track)/,
  /^volume-/,
  /^repeat/,
  /^zoom/,
  /^navigation-/,
  /^map-(east|north|south|west|pin|route)/,
  /^world-(download|upload|www|latitude|longitude)/,
  /^route/,
  /^location/,
  /^car-(fan|door|lifter|suspension|turbine)/,
  /^plane-(arrival|departure|inflight)/,
  /^wiper/,
  /^viewport-/,
  /^photo-/,
  /^receipt-/,
  /^transaction-/,
  /^transfer-/,
  /^coin-/,
  /^cash-/,
  /^credit-card-/,
  /^truck-(delivery|loading|return)/,
  /^mail-/,
  /^message-/,
  /^michelin-/,
  /^tools-kitchen-/,
  /^grill-/,
  /^air-conditioning/,
  /^temperature-/,
  /^sun-(high|low|electricity)/,
  /^playstation-/,
  /^xbox-/,
  /^device-(airpods|airtag|vision-pro|imac|ipad|nintendo|analytics|desktop-analytics|heart-monitor|watch-stats|sd-card|usb|3d-lens|computer-camera-2)/,
  /^airpods-/,
  /^square-/,
  /^circle-/,
  /^oval/,
  /^rectangle/,
  /^octagon-/,
  /^hexagon-/,
  /^triangle-(dashed|inverted)/,
  /^camera-/,
  /^mood-[a-z-]+-2$/,
]

/** Icons of a dropped category that are kept anyway. */
export const KEPT = new Set([
  'aperture',
  'award',
  'binary',
  'binoculars',
  'blocks',
  'bolt',
  'bomb',
  'book',
  'book-2',
  'books',
  'boom',
  'brush',
  'bug',
  'bulb',
  'candle',
  'cards',
  'christmas-ball',
  'coffin',
  'confetti',
  'crosshair',
  'crown',
  'door',
  'eye',
  'fingerprint',
  'friends',
  'galaxy',
  'gavel',
  'guitar-pick',
  'hammer',
  'hourglass',
  'infinity',
  'jetpack',
  'key',
  'ladder',
  'laurel-wreath',
  'lock',
  'macro',
  'magnet',
  'mask',
  'military-award',
  'military-rank',
  'network',
  'notebook',
  'paint',
  'palette',
  'pentagram',
  'polaroid',
  'pray',
  'robot-face',
  'sandbox',
  'shield',
  'shield-checkered',
  'shield-half',
  'shovel',
  'snowboarding',
  'sparkles',
  'spiral',
  'spy',
  'star',
  'stars',
  'stopwatch',
  'telescope',
  'ticket',
  'tool',
  'tools',
  'trident',
  'umbrella',
  'universe',
  'users-group',
  'vault',
  'vs',
  'wand',
])

/** Icons of a kept category that are left out anyway. */
export const DROPPED = new Set<string>([
  // The numbered and lettered playing cards: one card says it, and the
  // same goes for the faces of a die.
  ...['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', 'a', 'j', 'k', 'q'].map((card) => `play-card-${card}`),
  ...['1', '2', '3', '4'].map((face) => `dice-${face}`),
  // Devices and their parts.
  'access-point',
  'alarm-smoke',
  'antenna',
  'blender',
  'bluetooth',
  'bluetooth-connected',
  'browser',
  'browser-maximize',
  'cardboards',
  'cpu-2',
  'device-3d-camera',
  'device-camera-phone',
  'device-computer-camera',
  'device-remote',
  'device-screen',
  'devices',
  'devices-2',
  'dialpad',
  'dual-screen',
  'earphone-bluetooth',
  'fridge',
  'gpu-2',
  'memory',
  'mouse-2',
  'nfc',
  'plug',
  'plug-connected',
  'power',
  'printer',
  'qrcode',
  'router',
  'server-2',
  'shredder',
  'wash-machine',
  // Shopping and paperwork.
  'businessplan',
  'clothes-rack',
  'diaper',
  'discount',
  'e-passport',
  'flip-flops',
  'gift-card',
  'hanger',
  'paper-bag',
  'perfume',
  'shopping-cart-copy',
  'sock',
  'tag-starred',
  'tags',
  'tie',
  // Homes and offices.
  'armchair-2',
  'bath',
  'bed-flat',
  'bell-school',
  'building-estate',
  'door-hanger',
  'home-infinity',
  'home-ribbon',
  'hotel-service',
  'school-bell',
  'smart-home',
  // Messages.
  'address-book',
  'bubble-text',
  'email-stamp',
  'messages',
  'rss',
  'send-2',
  // Health and care.
  'accessible',
  'activity-heartbeat',
  'baby-bottle',
  'blind',
  'braille',
  'cane',
  'checkup-list',
  'crutches',
  'deaf',
  'dental',
  'disabled',
  'disabled-2',
  'dna-2',
  'ear',
  'emergency-bed',
  'empathize',
  'eye-dotted',
  'eye-table',
  'eyeglass-2',
  'face-mask',
  'fall',
  'flask-2',
  'hand-sanitizer',
  'heart-rate-monitor',
  'hospital-circle',
  'lungs',
  'massage',
  'medical-cross-circle',
  'medicine-syrup',
  'old',
  'physiotherapist',
  'plunger',
  'prescription',
  'razor',
  'razor-electric',
  'smoking',
  'smoking-no',
  'thermometer',
  'vaccine-bottle',
  'wheelchair',
  // Places and getting around.
  'air-traffic-control',
  'automatic-gearbox',
  'beach-bag',
  'bus-stop',
  'charging-pile',
  'current-location',
  'directions',
  'escalator',
  'fire-hydrant',
  'geometry',
  'gps',
  'helicopter-landing',
  'live-view',
  'navigation',
  'parking',
  'parking-meter',
  'pennant-2',
  'pin',
  'pinned',
  'plane-tilt',
  'radar-2',
  'road-sign',
  'sailboat-2',
  'tir',
  'viewfinder',
  'windsock',
  // Video and sound controls.
  'aspect-ratio',
  'capture',
  'cast',
  'circle-stop',
  'maximize',
  'minimize',
  'playlist',
  'shareplay',
  'speakerphone',
  'subtitles',
  'user-screen',
  'voice',
  'voice-2',
  // Shapes that are interface glyphs.
  'border-corner-ios',
  'cancel',
  'capsule',
  'capsule-horizontal',
  'category',
  'category-2',
  'circles-relation',
  'cone-2',
  'frustum',
  'hemisphere',
  'hexagonal-prism',
  'hexagonal-pyramid',
  'icons',
  'irregular-polyhedron',
  'perspective',
  'rectangular-prism',
  'rosette-asterisk',
  'sphere-2',
  'squares-selected',
  // Marks and signs that say nothing about a game.
  'ce',
  'command',
  'copyleft',
  'copyright',
  'mars',
  'option',
  'parking-circle',
  'registered',
  'ribbon-health',
  'servicemark',
  'trademark',
  'venus',
  // A franchise's own symbol.
  'pokeball',
  // The rest.
  'atom-2',
  'bowl-spoon',
  'bubble-tea-2',
  'cannabis',
  'dog-bowl',
  'drop-circle',
  'flare',
  'glass-full',
  'growth',
  'haze',
  'ice-cream-2',
  'lemon-2',
  'mosque',
  'orbit-vertical',
  'orbits',
  'ripple',
  'salt',
  'scuba-diving-tank',
  'stretching-2',
  'sunset-2',
  'target-2',
  'temperature',
  'uv-index',
  'wind-electricity',
])

/** The picker's first category, in this order. */
export const SUGGESTED = [
  'device-gamepad-2',
  'sword',
  'swords',
  'axe',
  'archery-arrow',
  'shield',
  'crosshair',
  'target',
  'bomb',
  'tank',
  'karate',
  'military-award',
  'wand',
  'crown',
  'dragon',
  'treasure-chest',
  'building-castle',
  'mask',
  'sparkles',
  'flame',
  'skull',
  'ghost',
  'pumpkin-scary',
  'coffin',
  'spider',
  'ufo',
  'rocket',
  'planet',
  'robot',
  'puzzle',
  'chess-knight',
  'dice-5',
  'cards',
  'brain',
  'hourglass',
  'map',
  'compass',
  'key',
  'door',
  'book',
  'car',
  'steering-wheel',
  'motorbike',
  'plane',
  'ball-football',
  'ball-basketball',
  'trophy',
  'run',
  'music',
  'palette',
  'brush',
  'hammer',
  'pick',
  'campfire',
  'tent',
  'plant',
  'paw',
  'mushroom',
  'blocks',
  'pacman',
]

/** The name of the picker's first category. */
export const SUGGESTED_CATEGORY = 'Suggested'

/**
 * Lucide's icons the picker offers as well, each in the category of Tabler's
 * it would belong to: the few that suit a genre and that Tabler has nothing
 * like. Picked one by one rather than filtered, since most of Lucide is in
 * Tabler already, under one name or another. A name Tabler has too fails the
 * build, so that no icon is offered twice.
 */
export const LUCIDE: Record<string, string> = {
  amphora: 'Other',
  anvil: 'Other',
  'boxing-glove': 'Sport',
  broom: 'Other',
  drum: 'Media',
  eclipse: 'Weather',
  'ferris-wheel': 'Buildings',
  'fishing-rod': 'Sport',
  flashlight: 'Devices',
  'hand-fist': 'Sport',
  'hockey-stick': 'Sport',
  joystick: 'Devices',
  origami: 'Other',
  panda: 'Animals',
  popcorn: 'Food',
  rabbit: 'Animals',
  rat: 'Animals',
  'robot-arm': 'Games',
  spotlight: 'Media',
  squirrel: 'Animals',
  turtle: 'Animals',
  whistle: 'Sport',
  worm: 'Animals',
}

/**
 * UIX's icons the picker offers as well (through @iconify-json/uix), each in
 * the category of Tabler's it would belong to, with the words it is searched
 * by, since the set has no tags of its own: the few that suit a genre and
 * that neither Tabler nor Lucide has anything like. Outlines on the same
 * grid, drawn at the same stroke. A name Tabler or LUCIDE has too fails the
 * build, so that no name is offered twice.
 */
export const UIX: Record<string, { category: string; tags: string[] }> = {
  balaclava: { category: 'Games', tags: ['stealth', 'ninja', 'thief', 'mask'] },
  'boxing-glove-bump': { category: 'Sport', tags: ['fist', 'fight', 'brawl', 'beat em up'] },
  'boxing-glove-punch': { category: 'Sport', tags: ['fist', 'fight', 'brawl', 'beat em up', 'hit'] },
  'cloak-hooded': { category: 'Games', tags: ['stealth', 'assassin', 'thief', 'hood', 'cloak'] },
  crouch: { category: 'Games', tags: ['stealth', 'sneak', 'hide', 'cover'] },
  dojo: { category: 'Buildings', tags: ['ninja', 'martial arts', 'japan', 'temple'] },
  'eye-mask': { category: 'Games', tags: ['stealth', 'ninja', 'thief', 'mask'] },
  'hacker-hoodie': { category: 'Games', tags: ['stealth', 'hacker', 'hood', 'assassin'] },
  'hero-ninja': { category: 'Games', tags: ['stealth', 'ninja', 'shinobi'] },
  'karate-punch': { category: 'Sport', tags: ['fist', 'fight', 'brawl', 'beat em up', 'martial arts'] },
  kickboxing: { category: 'Sport', tags: ['kick', 'fight', 'brawl', 'beat em up', 'martial arts'] },
  'kung-fu-stance': { category: 'Sport', tags: ['ninja', 'fight', 'brawl', 'beat em up', 'martial arts'] },
}

/** One entry of Tabler's icons.json, as far as it is read here. */
export interface TablerIcon {
  name: string
  category: string
  tags: (string | number)[]
  styles: { outline?: unknown }
}

/** The libraries a genre's icon can come from. */
export type IconLibrary = 'tabler' | 'lucide' | 'uix'

/** One icon the picker offers. */
export interface GenreIcon {
  library: IconLibrary
  name: string
  category: string
  tags: string[]
}

/** Whether the rules above offer one of Tabler's icons. */
export function isOffered(icon: TablerIcon): boolean {
  if (!icon.styles.outline) return false
  if (KEPT.has(icon.name)) return true
  if (DROPPED.has(icon.name) || DROPPED_CATEGORIES.has(icon.category)) return false
  if (DROPPED_SUFFIXES.some((suffix) => icon.name.endsWith(`-${suffix}`))) return false
  return !DROPPED_PATTERNS.some((pattern) => pattern.test(icon.name))
}

/**
 * The icons the picker offers, grouped: SUGGESTED first, then every category
 * in alphabetical order, each sorted by name, Tabler's and Lucide's together.
 * The icons KEPT from a dropped category make one of their own, "Other".
 *
 * `tabler` is Tabler's icons.json, `lucide` the tags of Lucide's icons by
 * name (lucide-static's tags.json), `uix` the names of UIX's icons.
 */
export function genreIcons(
  tabler: Record<string, TablerIcon>,
  lucide: Record<string, string[]>,
  uix: Set<string>,
): GenreIcon[] {
  const entry = (library: IconLibrary, name: string, category: string, tags: (string | number)[]): GenreIcon => ({
    library,
    name,
    category,
    tags: tags.map(String),
  })

  const suggested = SUGGESTED.map((name) => {
    const icon = tabler[name]
    if (!icon || !isOffered(icon)) throw new Error(`genre-icons.config.ts: suggested icon "${name}" is not offered`)
    return entry('tabler', name, SUGGESTED_CATEGORY, icon.tags)
  })

  const fromTabler = Object.values(tabler)
    .filter(isOffered)
    .map((icon) => entry('tabler', icon.name, DROPPED_CATEGORIES.has(icon.category) ? 'Other' : icon.category, icon.tags))
  const fromLucide = Object.entries(LUCIDE).map(([name, category]) => {
    if (!lucide[name]) throw new Error(`genre-icons.config.ts: Lucide has no icon "${name}"`)
    if (tabler[name]) throw new Error(`genre-icons.config.ts: "${name}" is one of Tabler's icons, so it is not taken from Lucide`)
    return entry('lucide', name, category, lucide[name])
  })
  const fromUix = Object.entries(UIX).map(([name, { category, tags }]) => {
    if (!uix.has(name)) throw new Error(`genre-icons.config.ts: UIX has no icon "${name}"`)
    if (tabler[name] || LUCIDE[name]) throw new Error(`genre-icons.config.ts: "${name}" is Tabler's or Lucide's too, so it is not taken from UIX`)
    return entry('uix', name, category, tags)
  })

  const rest = [...fromTabler, ...fromLucide, ...fromUix].sort(
    (a, b) => a.category.localeCompare(b.category) || a.name.localeCompare(b.name),
  )
  return [...suggested, ...rest]
}
