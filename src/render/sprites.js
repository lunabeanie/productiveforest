// Placeholder pixel-art sprites.
//
// Each sprite is an array of equal-length strings; every character is a key
// into PALETTE, and '.' means transparent. Sprites are anchored at the
// bottom-centre (the base sits on the plot). These are intentionally rough
// stand-ins for the real-art pass later.

// Cozy woodland palette.
export const PALETTE = {
  // trees / plants
  T: '#5a3a22', t: '#7b5230',
  G: '#2f8038', g: '#46a850', l: '#82d873', s: '#86dd77',
  b: '#4f9d57', B: '#37793f',
  y: '#67bd5b', Y: '#4c9c49',
  // daisy
  p: '#f0a0c0', // petal pink
  P: '#c86890', // petal shadow / bud
  c: '#f5d840', // daisy centre yellow
  C: '#d09010', // daisy centre dark
  // tulip — three colour variants
  r: '#e05030', // tulip red, light
  R: '#a82010', // tulip red, dark
  m: '#d080e8', // tulip purple, light
  M: '#8030a0', // tulip purple, dark
  o: '#e8a820', // tulip golden, light
  O: '#a86010', // tulip golden, dark
  // sunflower
  j: '#f0c018', // sunflower petal yellow
  k: '#6a3e10', // sunflower centre brown
  K: '#3a1e04', // sunflower centre dark
  // blossom tree (flowering)
  h: '#f7b8d4', // blossom pink light
  H: '#e489b4', // blossom pink deep
  // pine tree (evergreen)
  i: '#2a7d42', // pine green
  I: '#155a2b', // pine green dark
  // birch tree (silver bark)
  a: '#e8e8e0', // birch bark light
  d: '#4a4a44', // birch bark dark mark
  // maple tree (autumn)
  e: '#e87028', // maple orange
  D: '#c23818', // maple deep red
  // rose flower
  z: '#e0294c', // rose red
  Z: '#9a0e26', // rose dark
  // berry bush
  A: '#cc2233', // berry red
  // creatures
  q: '#b87030', // squirrel warm brown
  Q: '#7a4018', // squirrel dark brown
  w: '#f4f0e8', // bunny cream
  W: '#c0b8ae', // bunny shadow
  E: '#2a1a0a', // eye (shared)
  // fox
  f: '#d86020', // fox warm orange
  F: '#a03808', // fox dark rust
  // butterfly
  u: '#7755cc', // wing blue-purple
  U: '#3322aa', // wing dark purple
  x: '#f08030', // wing spot orange
  // bumblebee
  n: '#f5d020', // bee yellow
  N: '#2a2000', // bee black
  v: '#c8e8ff', // wing pale (translucent-ish)
  // hedgehog
  L: '#6b4a2f', // hedgehog quills
  J: '#d9a46f', // hedgehog face / belly
  // deer
  X: '#c8864a', // deer warm tan
  V: '#7a4820', // deer dark brown
  // cardinal
  S: '#d61818', // cardinal red
  // songbird
  0: '#4c8fd8', // songbird blue
  1: '#f0c45a', // songbird golden breast
  // peony bush
  2: '#f0a8cc', // peony light pink
  3: '#c04880', // peony deep pink / magenta
  // fairy / eldritch horror
  4: '#f7d86a', // fairy hair / spark
  5: '#98f5e1', // fairy wings
  6: '#d98cff', // fairy dress
  8: '#5e247d', // eldritch dark purple
  9: '#a93fd1', // eldritch violet
};

// Normalize a sprite stage to a true rectangle: pad every row out to the widest
// row with trailing transparent '.'. The renderer reads the grid width from the
// FIRST row and indexes every other row up to that width, so a row that is even
// one character short renders `undefined` -> magenta (#f0f) error pixels. Hand-
// counting trailing dots to keep rows equal is the single biggest source of
// sprite bugs, so wrap any newly authored, multi-line stage in rect() and stop
// counting. (Existing sprites are already rectangular, so they don't need it.)
//
// Note: rect() only fixes the RIGHT edge. Leading dots still position the art
// horizontally, so keep the left padding of each row aligned by eye with the
// row above it. See "Authoring sprites" in AGENTS.md and the TREE_TEMPLATE
// blanks below.
export function rect(rows) {
  const w = Math.max(...rows.map((r) => r.length));
  return rows.map((r) => r.padEnd(w, '.'));
}

// Blank tree-canopy templates, one per growth stage, at the standard widths the
// other trees use (5 / 9 / 13 / 17 / 19). To add a new tree, copy the stage you
// need, then ONLY swap characters in place — repaint 'o' canopy cells to your
// palette glyphs and carve detail by turning interior cells into '.' (or vice
// versa). Never insert or delete a character in a row: same-count substitution
// keeps the width correct for free, so counting never enters the process. The
// trunk ('t'/'T') already sits under each canopy's centre.
export const TREE_TEMPLATE = [
  // stage 0 — sapling (5 wide)
  rect([
    '..o..',
    '.ooo.',
    'ooooo',
    '..t..',
    '..T..',
    '..T..',
  ]),
  // stage 1 — young (9 wide)
  rect([
    '...ooo...',
    '..ooooo..',
    '.ooooooo.',
    'ooooooooo',
    '.ooooooo.',
    '..ooooo..',
    '...ooo...',
    '....t....',
    '....T....',
    '....T....',
    '...TTT...',
  ]),
  // stage 2 — mature (13 wide)
  rect([
    '....ooooo....',
    '..ooooooooo..',
    '.ooooooooooo.',
    'ooooooooooooo',
    'ooooooooooooo',
    '.ooooooooooo.',
    '..ooooooooo..',
    '...ooooooo...',
    '....ooooo....',
    '.....ooo.....',
    '.....tTt.....',
    '.....TtT.....',
    '.....TTT.....',
    '....TTTTT....',
  ]),
  // stage 3 — old-growth (17 wide)
  rect([
    '.......ooo.......',
    '.....ooooooo.....',
    '...ooooooooooo...',
    '..ooooooooooooo..',
    '.ooooooooooooooo.',
    'ooooooooooooooooo',
    '.ooooooooooooooo.',
    '..ooooooooooooo..',
    '...ooooooooooo...',
    '....ooooooooo....',
    '......ooooo......',
    '.......ooo.......',
    '........t........',
    '........T........',
    '........T........',
    '.......TTT.......',
  ]),
  // stage 4 — ancient (19 wide)
  rect([
    '........ooo........',
    '......ooooooo......',
    '....ooooooooooo....',
    '...ooooooooooooo...',
    '..ooooooooooooooo..',
    '.ooooooooooooooooo.',
    'ooooooooooooooooooo',
    '.ooooooooooooooooo.',
    '..ooooooooooooooo..',
    '...ooooooooooooo...',
    '.....ooooooooo.....',
    '.......ooooo.......',
    '........ooo........',
    '.........t.........',
    '.........T.........',
    '.........T.........',
    '........TTT........',
  ]),
];

const TREE = [
  // stage 0 — sapling (5x6)
  ['..s..', '.sls.', 'slgls', '..g..', '..t..', '..T..'],
  // stage 1 — young tree (9x11)
  [
    '...GGG...',
    '..GgggG..',
    '.GgglggG.',
    'GgggggggG',
    'GggllgggG',
    '.GgggggG.',
    '..GgtgG..',
    '....T....',
    '....T....',
    '....T....',
    '...TTT...',
  ],
  // stage 2 — mature tree (13x14)
  [
    '....GGGGG....',
    '..GGgggggGG..',
    '.GGgggggggGG.',
    'GgggggggggggG',
    'GgggllggggggG',
    'GgggggggggggG',
    '.GGgggggggGG.',
    '..GGgggggGG..',
    '...GGgggGG...',
    '....GGtGG....',
    '.....tTt.....',
    '.....TtT.....',
    '.....TTT.....',
    '....TTTTT....',
  ],
  // stage 3 - broad tree (17x16)
  [
    '.....GGGGGGG.....',
    '....GGgggggGG....',
    '...GGgggggggGG...',
    '..GGgggggggggGG..',
    'GGggggggllgggggGG',
    'GGgggggggggggggGG',
    '.GGgglgggggggGG..',
    '...GGgggggggGG...',
    '....GGgggggGG....',
    '.....GGgggGG.....',
    '......GGtGG......',
    '.......tTt.......',
    '.......TtT.......',
    '.......TTT.......',
    '......TTTTT......',
    '.....TTTTTTT.....',
  ],
  // stage 4 - old oak (19x18)
  [
    '.......GGGGG.......',
    '......GGgggGG......',
    '....GGgg...ggGG....',
    '...GGgg.....ggGG...',
    '..GGggg..ll..ggGG..',
    '.GGggg...TT...ggGG.',
    'GGggg...tTTt...ggGG',
    '..GGgg..TtTt..ggG..',
    '....GGgg.T.gggG....',
    '..GGg..tTTTt..gGG..',
    '.....GG.TTT.GG.....',
    '.......tTTTt.......',
    '.......TtTtT.......',
    '.......TTTTT.......',
    '......TTTTTTT......',
    '......TTTTTTT......',
    '.....TTTTTTTTT.....',
    '.....TTTTTTTTT.....',
  ],
];

const SHRUB = [
  // stage 0 — small (7x4)
  ['..bbb..', '.bBbBb.', 'bBbbbBb', '.BBBBB.'],
  // stage 1 — full (9x6)
  [
    '...bbb...',
    '..bbbbb..',
    '.bBblbBb.',
    'bBbbbbbBb',
    '.BBbbbBB.',
    '..BBBBB..',
  ],
];

const GRASS = [
  // stage 0 — tuft (5x3)
  ['y.y.y', 'yYyYy', '.YYY.'],
];

// Flower — anchored at bottom-centre like all other sprites.
// Stage 0: closed bud on a stem (5 wide × 6 tall).
// Stage 1: open daisy bloom (7 wide × 8 tall).
const FLOWER = [
  // stage 0 — bud
  [
    '..P..',
    '.pPp.',
    '.ppp.',
    '..g..',
    '..g..',
    '..g..',
  ],
  // stage 1 — full bloom
  [
    '...p...',
    '..pcp..',
    '.pcCcp.',
    '..pcp..',
    '...p...',
    '...g...',
    '...g...',
    '...g...',
  ],
];

// Tulip — compact cup shape. Three colour variants; same silhouette, different palette keys.
// Stage 0: tight bud (5×7). Stage 1: open cup (5×8).
// Variant assigned in the renderer by (entity.id % 3) so each tulip has a stable colour.

const TULIP_RED = [
  ['..r..', '.rRr.', '.rRr.', '.rRr.', '..g..', '..g..', '..g..'],
  ['.rRr.', 'rRRRr', '.RRR.', '.rRr.', '..r..', '..g..', '..g..', '..g..'],
];

const TULIP_PURPLE = [
  ['..m..', '.mMm.', '.mMm.', '.mMm.', '..g..', '..g..', '..g..'],
  ['.mMm.', 'mMMMm', '.MMM.', '.mMm.', '..m..', '..g..', '..g..', '..g..'],
];

const TULIP_GOLDEN = [
  ['..o..', '.oOo.', '.oOo.', '.oOo.', '..g..', '..g..', '..g..'],
  ['.oOo.', 'oOOOo', '.OOO.', '.oOo.', '..o..', '..g..', '..g..', '..g..'],
];

// Sunflower — tall, bold yellow petals, dark brown centre. 7 wide.
// Stage 0: green bud with petal tips showing (5×8). Stage 1: full bloom (7×10).
const SUNFLOWER = [
  // stage 0 — bud (5 wide × 8 tall)
  [
    '..j..',
    '.jkj.',
    '.jkj.',
    '..j..',
    '..G..',
    '..G..',
    '..G..',
    '..G..',
  ],
  // stage 1 — full bloom (9 wide × 13 tall)
  // Dense overlapping petal rings, 3×3 dark centre, stem with two leaves.
  [
    '....j....',
    '..jjjjj..',
    '.jjjjjjj.',
    'jjjkKkjjj',
    'jj.KKK.jj',
    'jjjkKkjjj',
    '.jjjjjjj.',
    '..jjjjj..',
    '....j....',
    '....G....',
    '.ggg.G...',
    '....G.ggg',
    '....G....',
  ],
];

// Blossom tree — flowering tree, same silhouette as the oak but a pink canopy.
// 3 stages: sapling (5×6), young (9×11), mature (13×14).
const BLOSSOM = [
  [
    '.hHh.',
    'hhHhh',
    '.hHh.',
    '..t..',
    '..T..',
    '..T..',
  ],
  [
    '...hHh...',
    '..hhHhh..',
    '.hHhhhHh.',
    'hhhHhhhhh',
    '.hHhhhHh.',
    '..hhhhh..',
    '...hHh...',
    '....t....',
    '....T....',
    '....T....',
    '...TTT...',
  ],
  [
    '....hHHHh....',
    '..hhHhhhHhh..',
    '.hHhhhhhhhHh.',
    'hhhHhhhHhhhhh',
    'hHhhhhhhhhHhh',
    'hhhhHhhhhhhhh',
    '.hHhhhhhhhHh.',
    '..hhHhhhHhh..',
    '...hHhhhHh...',
    '....hhthh....',
    '.....tTt.....',
    '.....TtT.....',
    '.....TTT.....',
    '....TTTTT....',
  ],
  [
    '.....hHHHHh......',
    '....hhHhhhHhh....',
    '...hHhhhhhhhHh...',
    '..hhhHhhHhhhhhh..',
    'hHhhhhhhhhHhhhhH.',
    '.hhhhHhhhhhhhhhhh',
    '..hHhhhhHhhhhHh..',
    '...hhHhhhhhhhH...',
    '....hHhhHhhhH....',
    '.....hhhhthh.....',
    '......hhtHhh.....',
    '.......tTt.......',
    '.......TtT.......',
    '.......TTT.......',
    '......TTTTT......',
    '.....TTTTTTT.....',
  ],
  [
    '.......hHHHh.......',
    '.....hhHhhHhhh.....',
    '...hHhhh...hhhHh...',
    '..hhhHh..H..Hhhhh..',
    '.hHhhh...tt...hhHh.',
    'HHhhhh..tTTt..hhhHH',
    'hHhhh..TtTtT..hhhHh',
    '..hhhHh..T..hHhhh..',
    '....hHhhh.hhhHh....',
    '..hhhH..tTTt..Hhh..',
    '.....hh.TTT.hh.....',
    '.......tTTTt.......',
    '.......TtTtT.......',
    '.......TTTTT.......',
    '......TTTTTTT......',
    '......TTTTTTT......',
    '.....TTTTTTTTT.....',
    '.....TTTTTTTTT.....',
  ],
];

// Pine tree — conical evergreen, layered dark-green tiers on a short trunk.
// 3 stages: sapling (5×6), young (9×11), mature (13×14).
const PINE = [
  [
    '..i..',
    '.iii.',
    '.iii.',
    'iiiii',
    '..T..',
    '..T..',
  ],
  [
    '....i....',
    '...iii...',
    '..iiiii..',
    '...iii...',
    '..iIiii..',
    '.iiiiiii.',
    '..iiIii..',
    '.iIiiiii.',
    '....T....',
    '....T....',
    '...TTT...',
  ],
  [
    '......i......',
    '.....iii.....',
    '....iiiii....',
    '.....iii.....',
    '....iiIii....',
    '...iiiiiii...',
    '....iIiii....',
    '...iiiiIii...',
    '..iiiiiiiii..',
    '...iiIiiii...',
    '..iiiiiiiii..',
    '.....TTT.....',
    '.....TTT.....',
    '....TTTTT....',
  ],
  [
    '........i........',
    '.......iii.......',
    '......iiiii......',
    '.....iiIiiii.....',
    '....iiiiiiiii....',
    '.....iiiIiii.....',
    '....iiiiiiiii....',
    '...iiiiIiiiiii...',
    '..iiiiiiiiiiiii..',
    '...iiiIiiiiiii...',
    '..iiiiiiiiiiiii..',
    '.iiiiiiiIiiiiiii.',
    '......iTTTi......',
    '.......TTT.......',
    '.......TTT.......',
    '......TTTTT......',
  ],
  [
    '.........i.........',
    '........iii........',
    '.......iiIii.......',
    '......iii.iii......',
    '.....iiiiiiiii.....',
    '....iii..I..iii....',
    '...iiiiii.iiiiii...',
    '.....iiiIiiiii.....',
    '...iiiii...iiiii...',
    '..iiiiii.I.iiiiii..',
    '.iiiiiii...iiiiiii.',
    '...iiiiI.T.Iiiii...',
    '.iiiiii..T..iiiiii.',
    'iiiiiii..T..iiiiiii',
    '........TTT........',
    '........TTT........',
    '.......TTTTT.......',
    '......TTTTTTT......',
  ],
];

// Birch tree — slender white/silver trunk (a bark, d dark dashes), airy light
// canopy. 3 stages: sapling (5×6), young (9×11), mature (13×14).
const BIRCH = [
  [
    '..s..',
    '.sls.',
    'slgls',
    '..a..',
    '..d..',
    '..a..',
  ],
  [
    '...ggg...',
    '..gglgg..',
    '.ggsgggg.',
    'gggglgsgg',
    '.gggsggg.',
    '..ggggg..',
    '....a....',
    '....d....',
    '....a....',
    '....a....',
    '...ada...',
  ],
  [
    '....ggggg....',
    '..gggglgsgg..',
    '.ggsgggglgsg.',
    'ggggglgggggsg',
    'gglgggsgggglg',
    'ggggglggggggg',
    '.gggsgggglgg.',
    '..ggggsgggg..',
    '...ggggggg...',
    '.....aaa.....',
    '......d......',
    '......a......',
    '......a......',
    '.....aaa.....',
  ],
  [
    '.....ggggggg.....',
    '....gggglgggg....',
    '...ggsgggglgg....',
    '..gggglggggsgg...',
    '.gglgggsgggglggg.',
    '.ggggglggggggggg.',
    '..gggsgggglgggg..',
    '...ggggsggggg....',
    '....gggglggg.....',
    '......aaaaa......',
    '.......dad.......',
    '.......ada.......',
    '.......aad.......',
    '.......daa.......',
    '......aaaaa......',
    '.....aadadaa.....',
  ],
  [
    '.......ggggg.......',
    '.....gggglgggg.....',
    '...ggsgg...glgsg...',
    '..ggggl..aa..gggg..',
    '.gglgg..ada..gggsg.',
    'gggggl..aaa..gggggg',
    'ggsgg..aaaaa..glggg',
    '.ggggs..aaa..ggggg.',
    '..ggggg.aaa.ggsgg..',
    '...ggsg..a..gggg...',
    '....gggg.a.ggg.....',
    '......aaaaaaa......',
    '.......daada.......',
    '.......adada.......',
    '.......aaada.......',
    '.......dadaa.......',
    '......aaaaaaa......',
    '.....aadadadaa.....',
  ],
];

// Maple tree — round autumn canopy (e orange, D deep-red accents), brown trunk.
// 3 stages: sapling (5×6), young (9×11), mature (13×14).
const MAPLE = [
  [
    '..e..',
    '.eDe.',
    'eDeDe',
    '..t..',
    '..T..',
    '..T..',
  ],
  [
    '...eee...',
    '..eDeDe..',
    '.eDeeeDe.',
    'eeDeeeeeD',
    '.eDeeeDe.',
    '..eeeee..',
    '...eDe...',
    '....t....',
    '....T....',
    '....T....',
    '...TTT...',
  ],
  [
    '....eeeee....',
    '..eeeDeeeee..',
    '.eeeeeeeeeee.',
    'eeeeeeeeeeeee',
    'eeeeDDeeeeeee',
    'eeeeeeeeeeeee',
    '.eeeeeeeeeee.',
    '..eeeDeeeee..',
    '...eeeeeee...',
    '....eetee....',
    '.....tTt.....',
    '.....TtT.....',
    '.....TTT.....',
    '....TTTTT....',
  ],
  [
    '.....eeeeeee.....',
    '....eeeDeeeeD....',
    '...eeeeeeeeeee...',
    '..eeDeeeeeeeeDe..',
    '.eeeeeeDDeeeeeee.',
    '.eeDeeeeeeeeeeeeD',
    '..eeeeeeeeDeeee..',
    '...eeeDeeeeee....',
    '....eeeeeeeee....',
    '.....eeeDtee.....',
    '......eetee......',
    '.......tTt.......',
    '.......TtT.......',
    '.......TTT.......',
    '......TTTTT......',
    '.....TTTTTTT.....',
  ],
  [
    '.......eeeee.......',
    '.....eeeDeeeD......',
    '...eeee...eeeeD....',
    '..eeDee.....eDee...',
    '.eeeeD..tt..eeeee..',
    'eeDee...tTT...eeeD.',
    'eeee..ttTTTtt..eeee',
    '..eeDe..TtT..Dee...',
    '....eeee.T.eeee....',
    '..eeeD..tTTt..eee..',
    '.....ee.TTT.ee.....',
    '.......tTTTt.......',
    '.......TtTtT.......',
    '.......TTTTT.......',
    '......TTTTTTT......',
    '......TTTTTTT......',
    '.....TTTTTTTTT.....',
    '.....TTTTTTTTT.....',
  ],
];

// Oak tree — sturdy robust deciduous tree with broad dense canopy
// (darker greens G/g), brown trunk. 5 stages: sapling, young, mature, old-growth, ancient.
const OAK = [
  // stage 0 — sapling (5×6)
  [
    '..g..',
    '.glg.',
    'glggl',
    '..t..',
    '..T..',
    '..T..',
  ],
  // stage 1 — young (9×11)
  [
    '...ggg...',
    '..glglg..',
    '.glggglg.',
    'gggglgggg',
    '.glggggl.',
    '..ggggg..',
    '...glg...',
    '....t....',
    '....T....',
    '....T....',
    '...TTT...',
  ],
  // stage 2 — mature (13×14)
  [
    '....ggggg....',
    '..glgglglgg..',
    '.glgggggglg..',
    'glgggggggglg.',
    'GgggllggggggG',
    'ggggggggggggg',
    '.glgggggglgg.',
    '..GgglggggG..',
    '...ggggggg...',
    '....gglg.....',
    '.....tTt.....',
    '.....TtT.....',
    '.....TTT.....',
    '....TTTTT....',
  ],
  // stage 3 — old-growth (17×16)
  [
    '.....ggggggg.....',
    '...glggglggglg...',
    '..glgggggggglg...',
    '.glggglgggglglg..',
    'GlggggglggggggGl.',
    'gggggglGgglgggggg',
    '.GlgggggggggglgG.',
    '..glgglggggglgg..',
    '...glglgggglg....',
    '....ggggggg......',
    '......ggtgg......',
    '.......tTt.......',
    '.......TtT.......',
    '.......TtT.......',
    '......TTTTT......',
    '.....TTTTTTT.....',
  ],
  // stage 4 — ancient (21×18)
  [
    '.......ggggggg.......',
    '....glggglggglglg....',
    '...glgggggggggglg....',
    '..glgggglggggglglg...',
    '.GlgggggglggggggglG..',
    'GlggggGlgggggglggggG.',
    'gggggglGgggggGlggggg.',
    '.GlggggglgggglgglgG..',
    '..glgglggggggglgg....',
    '...glglggggglgg......',
    '....ggggggggg........',
    '.......ggglgg........',
    '........tTTt.........',
    '.........TtTt........',
    '.........TtTt........',
    '........TTTTT........',
    '.......TTTTTTT.......',
    '.......TTTTTTT.......',
  ],
];

// Willow tree — rounded canopy of light foliage (g/l) with weeping strands that
// hang straight down below it. Built from TREE_TEMPLATE: the canopy keeps each
// template's shape (so widths are correct for free) and the rows below the crown
// carve drooping 'l' fronds. Every stage is wrapped in rect() as a safety net.
const WILLOW = [
  // stage 0 — sapling (5 wide)
  rect([
    '..g..',
    '.glg.',
    'ggggg',
    '..t..',
    '..T..',
    '.tT..',
  ]),
  // stage 1 — young, first fronds (9 wide)
  rect([
    '...ggg...',
    '..gglgg..',
    '.ggggggg.',
    'gglgggglg',
    '.ggggggg.',
    '..ggggg..',
    '.l.l.l.l.',
    '.l..t..l.',
    '....t....',
    '....T....',
    '..ttT....',
    '.t..TT...',
  ]),
  // stage 2 — mature, weeping (13 wide)
  rect([
    '....ggggg....',
    '..ggglgggg...',
    '.ggggggggggg.',
    'ggglggggglgg',
    'ggggggggggggg',
    '.ggggggggggg.',
    '..ggggggggg..',
    '.l.l.g.l.g.l.',
    '.l...l.t.g.l.',
    '.l...l.t...l.',
    '......tt.....',
    '.....t.T.....',
    '....t..T.....',
    '...t..TTT....',
  ]),
  // stage 3 — old-growth, sweeping (17 wide)
  rect([
    '.......ggg.......',
    '.....ggglggg.....',
    '...ggggggggggg...',
    '..gggglgggglggg..',
    '.ggggggggggggggg.',
    'ggggggggggggggggg',
    '.ggggggggggggggg.',
    '..ggggggggggggg..',
    '...ggggggggggg...',
    '.l.g.l.g.l.g.l.g.',
    '.l...l...l...l.l.',
    '.l......t......l.',
    '.......tt........',
    '......tTT........',
    '.....t..T........',
    '....Tt.TTT.......',
  ]),
  // stage 4 — ancient, fully weeping (19 wide)
  rect([
    '........ggg........',
    '......gggglgg......',
    '....ggggggggggg....',
    '...ggggglggggggg...',
    '..ggggggggggggggg..',
    '.ggggglgggggggglgg.',
    'ggggggggggggggggggg',
    '.ggggggggggggggggg.',
    '..ggggggggggggggg..',
    '...ggggggggggggg...',
    '.l.g.l.g.l.g.l.g.l.',
    '.l...l.ttg...l...l.',
    '.l.....ttl.......l.',
    '.l....ttt........l.',
    '.....tt..t.........',
    '....Tt.TtT.........',
    '...TT....T.........',
    '..T.TT..TTT........',
  ]),
];

// Apple tree — deciduous fruit tree with round crown (green foliage) dotted
// with red apples. 5 stages: sapling, young, mature, old-growth, ancient.
const APPLE = [
  // stage 0 — sapling (5×6)
  [
    '..g..',
    '.glg.',
    'glggl',
    '..t..',
    '..T..',
    '..T..',
  ],
  // stage 1 — young, first fruits (9×11)
  [
    '...ggg...',
    '..glrlg..',
    '.glgrrg..',
    'gggglgggg',
    '.glggggl.',
    '..ggggg..',
    '...glg...',
    '....t....',
    '....T....',
    '....T....',
    '...TTT...',
  ],
  // stage 2 — mature, fruiting (13×14)
  [
    '....ggggg....',
    '..glgrgrlgg..',
    '.glgrrrrrlg..',
    'glgggrrggglg.',
    'GgggrlrgrrggG',
    'gggggrgrggggg',
    '.glgggrrglgg.',
    '..GgglggggG..',
    '...ggrrgg....',
    '....rglr.....',
    '.....tTt.....',
    '.....TtT.....',
    '.....TTT.....',
    '....TTTTT....',
  ],
  // stage 3 — old-growth, abundant fruit (17×16)
  [
    '.....ggggggg.....',
    '...glggrlggglg...',
    '..glgrrrgggglg...',
    '.glggrrgrgglglg..',
    'GlgggrrlrggggGl..',
    'gggggrlGgrlgggggg',
    '.GlggggrgggglgG..',
    '..glgglggggglgg..',
    '...glglrggglg....',
    '....gggrggg......',
    '......ggtgg......',
    '.......tTt.......',
    '.......TtT.......',
    '.......TtT.......',
    '......TTTTT......',
    '.....TTTTTTT.....',
  ],
  // stage 4 — ancient, heavily laden (21×18)
  [
    '.......ggggggg.......',
    '....glggrggrgglglg...',
    '...glgrgrgggggglg....',
    '..glgggrlggrgglglg...',
    '.GlggggrrlggrgggglG..',
    'GlggrGlgrrggrglggggG.',
    'ggggglGgrgrggGlggggg.',
    '.GlggggrlggrglgglgG..',
    '..glgglgrgggglgg.....',
    '...glglrgrgglgg......',
    '....gggrgggg.........',
    '.......ggrlgg........',
    '........tTTt.........',
    '.........TtTt........',
    '.........TtTt........',
    '........TTTTT........',
    '.......TTTTTTT.......',
    '.......TTTTTTT.......',
  ],
];

// Rose — deep-red bloom on a stem. 2 stages: bud (5×6), bloom (7×8).
const ROSE = [
  [
    '..Z..',
    '.zZz.',
    '.zzz.',
    '..g..',
    '..g..',
    '..g..',
  ],
  [
    '..zzz..',
    '.zZZZz.',
    'zZzZzZz',
    '.zZZZz.',
    '..zzz..',
    '...g...',
    '...g...',
    '...g...',
  ],
];

// Lavender — tall purple flower spike (reuses tulip purple m/M). 2 stages:
// bud (3×7), bloom (5×9).
const LAVENDER = [
  [
    '.m.',
    'mMm',
    '.m.',
    '.g.',
    '.g.',
    '.g.',
    '.g.',
  ],
  [
    '..m..',
    '.mMm.',
    'mMmMm',
    '.mMm.',
    'mMmMm',
    '.mMm.',
    '..g..',
    '..g..',
    '..g..',
  ],
];

// Cleome / spider flower - tall airy raceme, palmate leaves, whiskery stamens,
// and slim seed pods below the newest blooms. Four authored stages.
const CLEOME = [
  // stage 0 - palmate seedling rosette (7x5)
  [
    '...G...',
    '.GgGgG.',
    'gGgGgGg',
    '..gGg..',
    '...g...',
  ],
  // stage 1 - rising bud above hand-shaped foliage (7x8)
  [
    '...H...',
    '..hHh..',
    '...g...',
    '...g...',
    '.g.G.g.',
    'gGgGgGg',
    '..gGg..',
    '...g...',
  ],
  // stage 2 - first spider-flower burst (11x12)
  [
    '.....c.....',
    '..c..h..c..',
    '.c..mHm..c.',
    '...hHHHh...',
    '..c.mHm.c..',
    '.....g.....',
    '....gG.....',
    '...g.G.g...',
    '..gGgGgGg..',
    '....gGg....',
    '.....g.....',
    '.....g.....',
  ],
  // stage 3 - full raceme: new blooms above, pods dangling below (15x15)
  [
    '.......c.......',
    '...c..mHm..c...',
    '.c..hHMMMHh..c.',
    '...hHHh.mHHh...',
    '..c.mHhchHm.c..',
    '.....c.g.c.....',
    '......gGg......',
    '....t.g.g.t....',
    '.....Tg.gT.....',
    '....g.G.G.g....',
    '..gGgGgGgGgGg..',
    '....gGg.gGg....',
    '......gGg......',
    '.......g.......',
    '......g.g......',
  ],
];

// Berry bush — shrub greens (b/B) dotted with red berries (A). 2 stages:
// small (7×4), full (9×6).
const BERRY = [
  [
    '..bAb..',
    '.bBbAb.',
    'bABbbBb',
    '.BBABB.',
  ],
  [
    '...bAb...',
    '..bAbbb..',
    '.bBbAbBb.',
    'bBbAbbBAb',
    '.BBbAbBB.',
    '..BBBBB..',
  ],
];

// Mushroom — forest-floor toadstool. Red cap with cream spots (fly agaric),
// short cream stem. 2 stages: tiny sprout (5×5), full toadstool (7×8).
// Uses existing palette: r/R (tulip red) for cap, w/W (bunny cream/shadow)
// for stem and underside spots.
const MUSHROOM = [
  // stage 0 — tiny sprout (5×5)
  [
    '..r..',
    '.rRr.',
    '.rrr.',
    '..W..',
    '..W..',
  ],
  // stage 1 — full toadstool (7×8)
  [
    '..rrr..',
    '.rrrRr.',
    'rrrwRrr',
    '.rRrRr.',
    '..www..',
    '...W...',
    '...W...',
    '..WwW..',
  ],
];

// Fern — low fan of green fronds. 2 stages: small (5×4), full (7×6).
const FERN = [
  [
    'l.l.l',
    'lylyl',
    '.lYl.',
    '..g..',
  ],
  [
    'l.l.l.l',
    'lylylyl',
    '.lylyl.',
    '.lYyYl.',
    '..lYl..',
    '...g...',
  ],
];

// Peony bush — rounded flowering shrub with large layered blooms (2 pink tones).
// Stage 0: small budding bush (7×5). Stage 1: full bloom (9×7).
const PEONY = [
  // stage 0 — budding (7×5)
  [
    '..3.3..',
    '.23232.',
    '.bBb2b.',
    'bBb2bBb',
    '.BBBBB.',
  ],
  // stage 1 — full bloom (9×7)
  [
    '...232...',
    '..23332..',
    '.2233322.',
    '.b2b2b2b.',
    'bBb232bBb',
    '.BBbBbBB.',
    '..BBBBB..',
  ],
];

// Lilac bush — leafy shrub topped with conical panicles of small purple
// florets (m/M reuse the tulip purple tones). 4 stages: seedling (5×4),
// budding (7×6), blooming (9×9), full panicles (11×11).
const LILAC = [
  // stage 0 — seedling bush (5×4)
  [
    '.bBb.',
    'bBbBb',
    '.BbB.',
    '..B..',
  ],
  // stage 1 — budding (7×6)
  [
    '.m.m.m.',
    'bMbMbMb',
    '.bBbBb.',
    'bBbBbBb',
    '.BBbBB.',
    '...B...',
  ],
  // stage 2 — blooming clusters (9×9)
  [
    '..m.m.m..',
    '.mMmMmMm.',
    '..mMmMm..',
    '.bMbMbMb.',
    'bBbBbBbBb',
    '.bBbBbBb.',
    'bBbBbBbBb',
    '.BBbBbBB.',
    '....B....',
  ],
  // stage 3 — full panicles (11×11)
  [
    '.m.m.m.m.m.',
    'mMmMmMmMmMm',
    '.mMmMmMmMm.',
    '..mMmMmMm..',
    '.mMm.b.mMm.',
    'bMbBbBbBbMb',
    '.bBbBbBbBb.',
    'bBbBbBbBbBb',
    '.bBbBbBbBb.',
    '.BBbBbBbBB.',
    '.....B.....',
  ],
];

// Delphinium — tall flowering spike. PLACEHOLDER ART: this is a copy of the
// lilac grids as a starting canvas — repaint it (swap characters in place,
// wrap each stage in rect()). 4 stages. Delphiniums are classic blue, so the
// blossom glyphs (m/M purple) are a natural pick to recolour toward.
const DELPHINIUM = [
  // stage 0 — seedling (5 wide)
  rect([
    '.bBb.',
    'bBbBb',
    '.BbB.',
    '..B..',
  ]),
  // stage 1 — budding (7 wide)
  rect([
    '.m.m.m.',
    'bMbMbMb',
    '.bBbBb.',
    'bBbBbBb',
    '.BBbBB.',
    '...B...',
  ]),
  // stage 2 — blooming (9 wide)
  rect([
    '..m.m.m..',
    '.mMmMmMm.',
    '..mMmMm..',
    '.bMbMbMb.',
    'bBbBbBbBb',
    '.bBbBbBb.',
    'bBbBbBbBb',
    '.BBbBbBB.',
    '....B....',
  ]),
  // stage 3 — full spike (11 wide)
  rect([
    '.m.m.m.m.m.',
    'mMmMmMmMmMm',
    '.mMmMmMmMm.',
    '..mMmMmMm..',
    '.mMm.b.mMm.',
    'bMbBbBbBbMb',
    '.bBbBbBbBb.',
    'bBbBbBbBbBb',
    '.bBbBbBbBb.',
    '.BBbBbBbBB.',
    '.....B.....',
  ]),
];

// Squirrel — 8 wide × 7 tall, facing right. Two walk frames differ only in
// the bottom two rows (leg positions). Tail arches upward over the back.
const SQUIRREL = [
  // frame 0 — neutral / idle
  [
    '.Q...QQQ',
    '.qQ.QqQ.',
    '.qqQqqEq',
    '..qqqqQ.',
    '..qqQq..',
    '...q..q.',
    '...q..q.',
  ],
  // frame 1 — walking step
  [
    '.Q...QQQ',
    'Qqq.QqQ.',
    '.qqQqqEq',
    '..qqqqQ.',
    '..qqQq..',
    '...q..qq',
    '...q...q',
  ],
];

// Bunny — 7 wide × 9 tall, facing right. Tall ears, round body, stubby tail.
const BUNNY = [
  // frame 0 — neutral / idle
  [
    '..w.w..',
    '..w.w..',
    '.wwww..',
    '.wwEW..',
    'wwwwW..',
    'wwwWW..',
    '.wWW...',
    'ww..w..',
    '.w..w..',
  ],
  // frame 1 — walking step
  [
    '..w.w..',
    '..w.w..',
    '.wwww..',
    '.wwEW..',
    'wwwwW..',
    'wwwWW..',
    '.wWW...',
    '.w..ww.',
    '.w...w.',
  ],
  // frame 2 — kick wind-up (shown rising during the battle hop)
  [
    '.w.w...',
    '.w.w...',
    '.www...',
    'wwEW...',
    'wwwww..',
    'wwwWw..',
    '.wWWww.',
    '.w...w.',
    '.w.....',
  ],
  // frame 3 — kick strike (shown falling / on contact)
  [
    '.w.w...',
    '.w.w...',
    '.www...',
    'wwEW...',
    'wwwww.w',
    'wwwWwww',
    '.wWW...',
    '.w.....',
    '.w.....',
  ],
];

// Fox — 11 wide × 7 tall, facing right. Bushy tail arches up like squirrel.
// Pointed ear visible on left; warm orange coat with dark rust markings.
const FOX = [
  // frame 0 — neutral / idle
  [
    '...........',
    '...........',
    '.f...FFFFf.',
    '.ff.ffffEff',
    '..fffffff..',
    '....f..f...',
    '....f...f..',
  ],
   // frame 1 — walking step
  [
    '...........',
    '...........',
    'f....FFFFf.',
    'fff.ffffEff',
    '..fffffff..',
    '....f..f...',
    '...f...f...',
  ],
  // frame 2 — swindle wind-up (shown rising during the battle hop)
  [
    '...........',
    '......FFFf.',
    '.f...FffEff',
    '.ff.fffff..',
    '..fffff.ff.',
    '....f...f..',
    '....f....f.',
  ],
  // frame 3 — swindle strike (shown falling / on contact)
  [
    '...........',
    '.f.........',
    '.ff..FFFFf.',
    '..ffffffEff',
    '....fffff..',
    '...ff..f...',
    '.......f...',
  ],
];

// Butterfly — 7 wide × 7 tall. Two wing positions animate a gentle flutter.
// Hovers above the ground; no walk animation, just flapping frames.
const BUTTERFLY = [
  // frame 0 — wings raised (open)
  [
    'U.....U',
    'uU...Uu',
    'uuU.Uuu',
    '..uuu..',
    '.UuEuU.',
    'Uu.u.uU',
    '.......',
  ],
  // frame 1 — wings raised (flap)
  [
    '.......',
    '.uU.Uu.',
    'uUU.UUu',
    '.uUuUu.',
    '..uxu..',
    '..uEu..',
    '...u...',
  ],
];

// Bumblebee — 9 wide × 7 tall. Round striped body, two wing positions.
// Shares the butterfly float behavior (hovers above ground).
const BUMBLEBEE = [
  // frame 0 — wings level
  [
    '..vN.Nv..',
    '.vvNnNvv.',
    '..nNnNn..',
    '..NnENn..',
    '..nNnNn..',
    '...NnN...',
    '....N....',
  ],
  // frame 1 — wings raised (buzz)
  [
    '.vN...Nv.',
    '..vN.Nv..',
    '..nNnNn..',
    '..NnENn..',
    '..nNnNn..',
    '...NnN...',
    '....N....',
  ],
// frame 2 — Silly Sting (snap - back, mirrored for "sting")
  [
    '..vN.Nv..',
    '.vvNnNvv.',
    '..nNnNn..',
    '..nnENNN.',
    '..nNnNn..',
    '...NnN...',
    '....N....',
  ],
  // frame 3 — (snap - to, mirrored for "sting") 
  [
    '.vN...Nv.',
    '..vN.Nv..',
    '..nNnNnN.',
    '..nnENNNN',
    '..nNnNnN.',
    '...NnN...',
    '....N....',
  ],
];

// Hedgehog - 7 wide x 6 tall, facing right. Low round body with quills;
// two frames shift the tiny feet for the shared ground-creature walk cycle.
const HEDGEHOG = [
  //frame 0 - idle
  [
    '........',
    '...LLLL.',
    '..LLLLLJ',
    '.LLLJJJE',
    '..LJJJJJ',
    '...LJJ..',
    '..J..J..',
  ],
  // frame 1 - walking step
  [
    '........',  
    '........',
    '...LLLL.',
    '..LLLLLJ',
    '.LLLJJJE',
    '..LJJJJJ',
    '...LJJ..',
    '...J..J.',
  ],
  // frame 2 - jump (winding up for backflip)
  [
    '...JEJ..',
    '..LLJJ..',
    '..LLJJJJ',
    '..LLJJJ.',
    '..LLLJLJ',
    '...LLL..',
    '....L...',
    '........',
  ],
  // frame 3 - (attacks with back spike)
  [
    '........',   
    '...JJL..',
    '.JJJJJL.',
    '.EJJJLLL',
    '.JLLLLL.',
    '..LLLL..',
    '........',
    '........',
  ]
];

// Deer — 9 wide × 10 tall, facing right. Tall legs, elegant neck, small antlers.
// Ground creature; shares the standard walk/idle/bounce behavior.
const DEER = [
  // frame 0 — neutral / idle
  [
    '...VV.VV...',
    '....VXVV...',
    '....XXXV...',
    '...XXXXX...',
    '..XXXXXXX..',
    '..XXXXXEX..',
    '...VXXXV...',
    '...VX.XV...',
    '..VX...XV..',
    '..V.....V..',
  ],
  // frame 1 — walking step
  [
    '...VV.VV...',
    '....VXVV...',
    '....XXXV...',
    '...XXXXX...',
    '..XXXXXXX..',
    '..XXXXXEX..',
    '...VXXXV...',
    '...VX.XV...',
    '...VX..VX..',
    '...V....V..',
  ],
   // frame 2 gore 1 (snap attack)
  [
    '..VV.VV....',
    '...VXVV....',
    '...XXXV....',
    '..XXXXXX...',
    '.XXXXXXEX..',
    '.XXXXXXX...',
    '...VXXXXV..',
    '...VX...XV.',
    '...VX....V.',
    '...V.......',
  ],
  // frame 3 — gore 2 (snap)
  [
    '...........',
    '......VV.VV',
    '.......V.VV',
    '....XXXXVVV',
    '..XXXXXXXV.',
    '.XXXXXXXX..',
    '...VXXXVEX.',
    '..VX.XVXX..',
    '.VX..XV....',
    'V....V.....',
  ],
];

// Dandelion — 5 stages. Small and wiry; grows from a ground rosette to a yellow
// flower, then a white poof ball. At stage 4 the poof has detached and drifts
// away as a separate particle; only the bare stem remains in the plant sprite.
const DANDELION = [
  // stage 0 — leaves (5×3): flat rosette close to the ground
  [
    'gGgGg',
    '.gGg.',
    '..g..',
  ],
  // stage 1 — bud (3×5): thin stem, closed green bud
  [
    '.G.',
    '.g.',
    '.g.',
    '.g.',
    '.g.',
  ],
  // stage 2 — flower (5×7): yellow petals, dark centre
  [
    '.jcj.',
    'jcjcj',
    '.jCj.',
    '..C..',
    '..g..',
    '.gGg.',
    '..g..',
  ],
  // stage 3 — poof (7×9): full white seed head on stem
  [
    '...w...',
    '..www..',
    '.wwwww.',
    'wwwwwww',
    '.wwwww.',
    '..www..',
    '...g...',
    '..gGg..',
    '...g...',
  ],
  // stage 4 — bare stem (3×5): poof has detached and floats free
  [
    '.g.',
    '.g.',
    '.g.',
    'gGg',
    '.g.',
  ],
];

// Dandelion poof particle — 7×7 spiky seed-ball; drawn centred in air, not
// ground-anchored. Drifts as a separate floating element once stage 4 is reached.
const DANDELION_POOF = [
  [
    '...w...',
    '.w.w.w.',
    '..www..',
    'w.www.w',
    '..www..',
    '.w.w.w.',
    '...w...',
  ],
];

// Owl — 7 wide × 8 tall, front-facing. Round head with ear tufts, big eyes.
// Perching creature; mostly still. Frame 1 is a slow blink.
const OWL = [
  // frame 0 — alert, eyes open
  [
    '.LL.LL.',
    '.LtttL.',
    '.wEJEw.',
    '..JjJ..',
    '.ttttt.',
    'LtLtLtL',
    '.LtttL.',
    '..T.T..',
  ],
  // frame 1 — blink (eyelids lowered)
  [
    '.LL.LL.',
    '.LtttL.',
    '.wLJLw.',
    '..JjJ..',
    '.ttttt.',
    'LtLtLtL',
    '.LtttL.',
    '..T.T..',
  ],
];

// Cardinal — 7 wide × 7 tall, facing right. Bright red body with crest,
// orange beak, dark tip. Two frames: perched/hopping and wings-spread flight.
const CARDINAL = [
  // frame 0 — perched / hopping
  [
    '...S...',
    '..SErN.',
    '.SSSSS.',
    '.SSSSS.',
    '..SSS..',
    '.S...S.',
    '.S...S.',
  ],
  // frame 1 — wings spread (flight)
  [
    'S.SSS.S',
    'SSSSSSS',
    '..SrN..',
    '...S...',
    '.......',
    '.......',
    '.......',
  ],
    // frame 2 attack (jump)
  [
    '...S...',
    '..SrN..',
    'SSSSSSS',
    'S.SSS.S',
    '.......',
    '.......',
    '.......',
  ],
    // frame 3 attack (descending)
  [
    'S..S..S',
    'SSSSSSS',
    'SSSSSSS',
    '..SrN..',
    '...S...',
    '.......',
    '.......',
  ],
];

// Songbird - 9 wide x 7 tall. Blue wings, golden breast, two wing positions.
// It flies like the butterfly/cardinal and occasionally leaves music notes.
const SONGBIRD = [
  // frame 0 - wings open
  [
    '..0...0..',
    '.000.000.',
    '000010000',
    '..01110..',
    '...1E0...',
    '....00...',
    '...0..0..',
  ],
  // frame 1 - wings lifted
  [
    '.00...00.',
    '000...000',
    '..00100..',
    '...111...',
    '...1E0...',
    '....00...',
    '...0..0..',
  ],
];

// Frog — 10 wide × 7 tall, facing right. Round head with bulging eye, cream
// belly, wide back legs spread in a crouching posture. Two frames: sitting
// and mid-hop (back legs push outward). Ground creature; hops and bounces.
// Uses existing palette: G/g for green body, l for highlight, w for belly, E for eye.
const FROG = [
  // frame 0 — sitting / idle
  [
    '...GlG....',
    '..GEGgG...',
    '.GgwwgG...',
    'GgwwwGg...',
    '.GgwgG....',
    '.gG..Gg...',
    '.g....g...',
  ],
  // frame 1 — mid-hop (back legs extending)
  [
    '...GlG....',
    '..GEGgG...',
    '.GgwwgG...',
    'GgwwwGg...',
    '.GgwgG....',
    'gG....G...',
    '.g....g...',
  ],
   // frame 2 | blep windup (jump up)
  [
    '..GlG.....',
    '.GEGgG....',
    'GgwwgG....',
    'GgwwwGg...',
    '.GgwgG....',
    '.gG..gG...',
    '.g...g....',
  ],
  // frame 3 — blep (descending)
  [
    '....GlG...',
    '...GEGgG..',
    '..Ggwwgppp',
    '.GgwwwGg..',
    '.GgwgG....',
    'gG....G...',
    '.g....g...',
  ],
];

// Berry bush with berries stripped — same shape as BERRY but without the red
// berry pixels (A replaced with b). Used when a cardinal has visited the bush.
// Fairy - 9 wide x 9 tall. Winged forest sprite with bright hair and a small
// dress. Uses the shared flying behavior and flutters like the butterfly.
const FAIRY = [
  // frame 0 - wings spread
  [
    '...555...',
    '..5wE55..',
    '.55wE555.',
    '55.666.55',
    '.5.666.5.',
    '...666...',
    '...6.6...',
    '..4...4..',
    '.4.....4.',
  ],
  // frame 1 - wings lifted
  [
    '..5...5..',
    '.55wE555.',
    '55.666.55',
    '.5.666.5.',
    '..56665..',
    '...666...',
    '..4.6.4..',
    '...4.4...',
    '..4...4..',
  ],
];

// Eldritch horror - 9 wide x 9 tall. A small mass of eyes and tentacles;
// walking frames wiggle the lower tendrils.
const ELDRITCH_HORROR = [
  // frame 0 - clustered eyes
  [
    '..99999..',
    '.9cE.cE9.',
    '.9999999.',
    '..98989..',
    '.998899..',
    '9.8.8.8.9',
    '.8.9.8.9.',
    '8..8..8..',
    '...8.8...',
  ],
  // frame 1 - tentacles shifting
  [
    '..99999..',
    '.9Ec.cE9.',
    '.9999999.',
    '.9989899.',
    '..98889..',
    '8.8.8.8.8',
    '.9.8.9.8.',
    '..8..8..8',
    '..8....8.',
  ],
];

const BERRY_BARE = [
  [
    '..bbb..',
    '.bBbbb.',
    'bbBbbBb',
    '.BBbBB.',
  ],
  [
    '...bbb...',
    '..bbbbb..',
    '.bBbbbBb.',
    'bBbbbbBbb',
    '.BBbbbBB.',
    '..BBBBB..',
  ],
];

export const SPRITES = {
  tree: TREE, shrub: SHRUB, grass: GRASS,
  flower: FLOWER,
  'tulip-red': TULIP_RED, 'tulip-purple': TULIP_PURPLE, 'tulip-golden': TULIP_GOLDEN,
  sunflower: SUNFLOWER,
  blossom: BLOSSOM, pine: PINE,
  birch: BIRCH, maple: MAPLE, oak: OAK, apple: APPLE, willow: WILLOW, rose: ROSE, lavender: LAVENDER, cleome: CLEOME, berry: BERRY, fern: FERN, peony: PEONY, lilac: LILAC, delphinium: DELPHINIUM, mushroom: MUSHROOM,
  squirrel: SQUIRREL, bunny: BUNNY, fox: FOX, butterfly: BUTTERFLY, bumblebee: BUMBLEBEE,
  hedgehog: HEDGEHOG, deer: DEER, cardinal: CARDINAL, owl: OWL, songbird: SONGBIRD, frog: FROG,
  fairy: FAIRY, 'eldritch-horror': ELDRITCH_HORROR, 'berry-bare': BERRY_BARE,
  dandelion: DANDELION, 'dandelion-poof': DANDELION_POOF,
};

// Look up the sprite grid for an entity, clamping the stage to what exists.
export function spriteFor(type, stage) {
  const stages = SPRITES[type];
  if (!stages) return null;
  return stages[Math.min(stage, stages.length - 1)];
}

// Number of authored frames a creature/plant sprite has. Used by the renderer to
// detect optional extra frames (e.g. a creature's battle kick pose) without
// hard-coding which types have them.
export function spriteFrameCount(type) {
  return SPRITES[type]?.length ?? 0;
}

// Every registered sprite type, sorted. Used by the in-game pixel editor to list
// what can be customized.
export function spriteTypes() {
  return Object.keys(SPRITES).sort();
}
