// build-messier.mjs — one-time data build for the Messier catalog.
//
// Parses the embedded Messier table (M1–M110) into src/astronomy/messier.json
// in a shape the astronomy feature can consume. Coordinates are converted from
// sexagesimal to degrees (RA hours*15). We also tag each object with a coarse
// `category` (globular / open / galaxy / nebula / other) for Phase 2 art.
//
// Run:  node tools/build-messier.mjs
//
// Source rows are pipe-delimited: id | name | type | constellation | mag | dim | RA | Dec

import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const here = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(here, '..', 'src', 'astronomy', 'messier.json');

const RAW = `
M1 | Crab Nebula | Supernova remnant | Taurus | 8.4 | 420″ × 290″ | 05h 34m 31.9s | +22° 00′ 52.2″
M2 | NGC 7089 | Globular cluster | Aquarius | 6.5 | 16′ | 21h 33m 27.0s | −00° 49′ 23.7″
M3 | NGC 5272 | Globular cluster | Canes Venatici | 6.2 | 18′ | 13h 42m 11.6s | +28° 22′ 38.2″
M4 | Spider Globular Cluster | Globular cluster | Scorpius | 5.6 | 26′ | 16h 23m 35.2s | −26° 31′ 32.7″
M5 | Rose Cluster | Globular cluster | Serpens | 5.6 | 23′ | 15h 18m 33.2s | +02° 04′ 51.7″
M6 | Butterfly Cluster | Open cluster | Scorpius | 4.2 | 25′ | 17h 40.1m | −32° 13′
M7 | Ptolemy's Cluster | Open cluster | Scorpius | 3.3 | 80′ | 17h 53m 51.2s | −34° 47′ 34″
M8 | Lagoon Nebula | Nebula with cluster | Sagittarius | 4.6 | 90′ × 40′ | 18h 03m 37s | −24° 23′ 12″
M9 | NGC 6333 | Globular cluster | Ophiuchus | 7.7 | 9.3′ | 17h 19m 11.8s | −18° 30′ 58.5″
M10 | NGC 6254 | Globular cluster | Ophiuchus | 6.6 | 20′ | 16h 57m 8.9s | −04° 05′ 58.1″
M11 | Wild Duck Cluster | Open cluster | Scutum | 5.8 | 22.8′ | 18h 51.1m | −06° 16′
M12 | NGC 6218 | Globular cluster | Ophiuchus | 6.7 | 16′ | 16h 47m 14.2s | −01° 56′ 54.7″
M13 | Great Hercules Cluster | Globular cluster | Hercules | 5.8 | 20′ | 16h 41m 41.2s | +36° 27′ 35.5″
M14 | NGC 6402 | Globular cluster | Ophiuchus | 7.6 | 11′ | 17h 37m 36.2s | −03° 14′ 45.3″
M15 | Great Pegasus Cluster | Globular cluster | Pegasus | 6.2 | 18′ | 21h 29m 58.3s | +12° 10′ 01.2″
M16 | Eagle Nebula | H II region nebula with cluster | Serpens | 6.4 | 70′ × 50′ | 18h 18m 48s | −13° 49′
M17 | Omega Nebula | H II region nebula with cluster | Sagittarius | 6.0 | 11′ | 18h 20m 26s | −16° 10′ 36″
M18 | Black Swan Cluster | Open cluster | Sagittarius | 7.5 | 9.8′ | 18h 19.9m | −17° 08′
M19 | NGC 6273 | Globular cluster | Ophiuchus | 6.8 | 17′ | 17h 02m 37.7s | −26° 16′ 04.6″
M20 | Trifid Nebula | H II region nebula with cluster | Sagittarius | 6.3 | 28′ | 18h 02m 23s | −23° 01′ 48″
M21 | Webb's Cross Cluster | Open cluster | Sagittarius | 6.5 | 14′ | 18h 04.6m | −22° 30′
M22 | Great Sagittarius Cluster | Globular cluster | Sagittarius | 5.1 | 32′ | 18h 36m 23.9s | −23° 54′ 17.1″
M23 | NGC 6494 | Open cluster | Sagittarius | 5.5 | 35′ | 17h 56.8m | −19° 01′
M24 | Small Sagittarius Star Cloud | Milky Way star cloud | Sagittarius | 2.5 | 2°x1° | 18h 17m | −18° 33′
M25 | IC 4725 | Open cluster | Sagittarius | 4.6 | 36′ | 18h 31.6m | −19° 15′
M26 | NGC 6694 | Open cluster | Scutum | 8.0 | 14′ | 18h 45.2m | −09° 24′
M27 | Dumbbell Nebula | Planetary nebula | Vulpecula | 7.4 | 8.0′ × 5.6′ | 19h 59m 36.3s | +22° 43′ 16.1″
M28 | NGC 6626 | Globular cluster | Sagittarius | 6.8 | 11.2′ | 18h 24m 32.9s | −24° 52′ 11.4″
M29 | Cooling Tower Cluster | Open cluster | Cygnus | 7.1 | 7′ | 20h 23m 56s | +38° 31′ 24″
M30 | Jellyfish Cluster | Globular cluster | Capricornus | 7.2 | 12′ | 21h 40m 22.1s | −23° 10′ 47.5″
M31 | Andromeda Galaxy | Spiral galaxy | Andromeda | 3.4 | 3.17° × 1° | 00h 42m 44.3s | +41° 16′ 09″
M32 | Andromeda Satellite #1 | Dwarf elliptical galaxy | Andromeda | 8.1 | 8.7′ × 6.5′ | 00h 42m 41.8s | +40° 51′ 55″
M33 | Triangulum Galaxy | Spiral galaxy | Triangulum | 5.7 | 70.8′ × 41.7′ | 01h 33m 50.0s | +30° 39′ 36.7″
M34 | Spiral Cluster | Open cluster | Perseus | 5.5 | 35′ | 02h 42.1m | +42° 46′
M35 | Shoe-Buckle Cluster | Open cluster | Gemini | 5.3 | 28′ | 06h 09.1m | +24° 21′
M36 | Pinwheel Cluster | Open cluster | Auriga | 6.3 | 12′ | 05h 36m 12s | +34° 08′ 04″
M37 | Salt and Pepper Cluster | Open cluster | Auriga | 6.2 | 24′ | 05h 52m 18s | +32° 33′ 02″
M38 | Starfish Cluster | Open cluster | Auriga | 7.4 | 21′ | 05h 28m 42s | +35° 51′ 18″
M39 | Pyramid Cluster | Open cluster | Cygnus | 4.6 | 29′ | 21h 31m 42s | +48° 26′ 00″
M40 | Winnecke 4 | Optical double | Ursa Major | 8.4 | 51.7″ | 12h 22m 12.5s | +58° 04′ 59″
M41 | Little Beehive Cluster | Open cluster | Canis Major | 4.5 | 38′ | 06h 46.0m | −20° 46′
M42 | Great Orion Nebula | H II region nebula | Orion | 4.0 | 65′ × 60′ | 05h 35m 17.3s | −05° 23′ 28″
M43 | De Mairan's Nebula | H II region nebula | Orion | 9.0 | 20′ × 15′ | 05h 35.6m | −05° 16′
M44 | Beehive Cluster | Open cluster | Cancer | 3.7 | 95′ | 08h 40.4m | +19° 59′
M45 | Pleiades | Open cluster | Taurus | 1.6 | 2° | 03h 47m 24s | +24° 07′ 00″
M46 | NGC 2437 | Open cluster | Puppis | 6.0 | 22.8′ | 07h 41.8m | −14° 49′
M47 | NGC 2422 | Open cluster | Puppis | 4.4 | 30′ | 07h 36.6m | −14° 30′
M48 | NGC 2548 | Open cluster | Hydra | 5.5 | 30′ | 08h 13.7m | −05° 45′
M49 | NGC 4472 | Elliptical galaxy | Virgo | 8.4 | 10.2′ × 8.3′ | 12h 29m 46.7s | +08° 00′ 02″
M50 | Heart-Shaped Cluster | Open cluster | Monoceros | 5.9 | 16′ | 07h 03.2m | −08° 20′
M51 | Whirlpool Galaxy | Spiral galaxy | Canes Venatici | 8.4 | 11.2′ × 6.9′ | 13h 29m 52.7s | +47° 11′ 43″
M52 | Scorpion Cluster | Open cluster | Cassiopeia | 7.3 | 13′ | 23h 24.2m | +61° 35′
M53 | NGC 5024 | Globular cluster | Coma Berenices | 7.6 | 13′ | 13h 12m 55.3s | +18° 10′ 05.4″
M54 | NGC 6715 | Globular cluster | Sagittarius | 7.6 | 12′ | 18h 55m 03.3s | −30° 28′ 47.5″
M55 | Specter Cluster | Globular cluster | Sagittarius | 6.3 | 19′ | 19h 39m 59.7s | −30° 57′ 53.1″
M56 | NGC 6779 | Globular cluster | Lyra | 8.3 | 8.8′ | 19h 16m 35.6s | +30° 11′ 00.5″
M57 | Ring Nebula | Planetary nebula | Lyra | 8.8 | 230″ × 230″ | 18h 53m 35.1s | +33° 01′ 45.0″
M58 | NGC 4579 | Barred spiral galaxy | Virgo | 9.7 | 5.9′ × 4.7′ | 12h 37m 43.5s | +11° 49′ 05″
M59 | NGC 4621 | Elliptical galaxy | Virgo | 9.6 | 5.4′ × 3.7′ | 12h 42m 02.3s | +11° 38′ 49″
M60 | NGC 4649 | Elliptical galaxy | Virgo | 8.8 | 7.4′ × 6.0′ | 12h 43m 39.6s | +11° 33′ 09″
M61 | Swelling Spiral Galaxy | Spiral galaxy | Virgo | 9.7 | 6.5′ × 5.8′ | 12h 21m 54.9s | +04° 28′ 25″
M62 | Flickering Globular | Globular cluster | Ophiuchus | 6.5 | 15′ | 17h 01m 12.6s | −30° 06′ 44.5″
M63 | Sunflower Galaxy | Spiral galaxy | Canes Venatici | 8.6 | 12.6′ × 7.2′ | 13h 15m 49.3s | +42° 01′ 45″
M64 | Black Eye Galaxy | Spiral galaxy | Coma Berenices | 8.5 | 10.7′ × 5.1′ | 12h 56m 43.7s | +21° 40′ 58″
M65 | Leo Triplet | Barred spiral galaxy | Leo | 9.3 | 8.7′ × 2.5′ | 11h 18m 55.9s | +13° 05′ 32″
M66 | Leo Triplet | Barred spiral galaxy | Leo | 8.9 | 9.1′ × 4.2′ | 11h 20m 15.0s | +12° 59′ 30″
M67 | King Cobra Cluster | Open cluster | Cancer | 6.1 | 30′ | 08h 51.3m | +11° 49′
M68 | NGC 4590 | Globular cluster | Hydra | 7.8 | 11′ | 12h 39m 28.0s | −26° 44′ 38.6″
M69 | NGC 6637 | Globular cluster | Sagittarius | 7.6 | 10.8′ | 18h 31m 23.1s | −32° 20′ 53.1″
M70 | NGC 6681 | Globular cluster | Sagittarius | 7.9 | 8′ | 18h 43m 12.8s | −32° 17′ 31.6″
M71 | Angelfish Cluster | Globular cluster | Sagitta | 8.2 | 7.2′ | 19h 53m 46.5s | +18° 46′ 45.1″
M72 | NGC 6981 | Globular cluster | Aquarius | 9.3 | 6.6′ | 20h 53m 27.7s | −12° 32′ 14.3″
M73 | NGC 6994 | Asterism | Aquarius | 9.0 | 2.8′ | 20h 58m 54s | −12° 38′
M74 | Phantom Galaxy | Spiral galaxy | Pisces | 9.4 | 10.5′ × 9.5′ | 01h 36m 41.8s | +15° 47′ 01″
M75 | NGC 6864 | Globular cluster | Sagittarius | 8.5 | 6.8′ | 20h 06m 04.8s | −21° 55′ 16.2″
M76 | Little Dumbbell Nebula | Planetary nebula | Perseus | 10.1 | 2.7′ × 1.8′ | 01h 42.4m | +51° 34′ 31″
M77 | Cetus A | Spiral galaxy | Cetus | 8.9 | 7.1′ × 6.0′ | 02h 42m 40.7s | −00° 00′ 48″
M78 | NGC 2068 | Diffuse nebula | Orion | 8.3 | 8′ × 6′ | 05h 46m 46.7s | +00° 00′ 50″
M79 | NGC 1904 | Globular cluster | Lepus | 7.7 | 8.7′ | 05h 24m 10.6s | −24° 31′ 27.3″
M80 | NGC 6093 | Globular cluster | Scorpius | 7.3 | 10′ | 16h 17m 02.4s | −22° 58′ 33.9″
M81 | Bode's Galaxy | Spiral galaxy | Ursa Major | 6.9 | 26.9′ × 14.1′ | 09h 55m 33.2s | +69° 03′ 55″
M82 | Cigar Galaxy | Starburst galaxy | Ursa Major | 8.4 | 11.2′ × 4.3′ | 09h 55m 52.2s | +69° 40′ 47″
M83 | Southern Pinwheel Galaxy | Barred spiral galaxy | Hydra | 7.6 | 12.9′ × 11.5′ | 13h 37m 00.9s | −29° 51′ 57″
M84 | NGC 4374 | Lenticular galaxy | Virgo | 9.1 | 6.5′ × 5.6′ | 12h 25m 03.7s | +12° 53′ 13″
M85 | NGC 4382 | Lenticular galaxy | Coma Berenices | 9.1 | 7.1′ × 5.5′ | 12h 25m 24.0s | +18° 11′ 28″
M86 | NGC 4406 | Lenticular galaxy | Virgo | 8.9 | 8.9′ × 5.8′ | 12h 26m 11.7s | +12° 56′ 46″
M87 | Virgo A | Elliptical galaxy | Virgo | 8.6 | 7.2′ × 6.8′ | 12h 30m 49.4s | +12° 23′ 28.0″
M88 | NGC 4501 | Spiral galaxy | Coma Berenices | 9.6 | 6.9′ × 3.7′ | 12h 31m 59.2s | +14° 25′ 14″
M89 | NGC 4552 | Elliptical galaxy | Virgo | 9.8 | 5.1′ × 4.7′ | 12h 35m 39.8s | +12° 33′ 23″
M90 | Carabin Galaxy | Spiral galaxy | Virgo | 9.5 | 9.5′ × 4.4′ | 12h 36m 49.8s | +13° 09′ 46″
M91 | NGC 4548 | Barred spiral galaxy | Coma Berenices | 10.2 | 5.4′ × 4.3′ | 12h 35m 26.4s | +14° 29′ 47″
M92 | NGC 6341 | Globular cluster | Hercules | 6.4 | 14′ | 17h 17m 07.4s | +43° 08′ 09.4″
M93 | Critter Cluster | Open cluster | Puppis | 6.0 | 10′ | 07h 44.6m | −23° 52′
M94 | Cat's Eye Galaxy | Spiral galaxy | Canes Venatici | 8.2 | 11.2′ × 9.1′ | 12h 50m 53.1s | +41° 07′ 14″
M95 | NGC 3351 | Barred spiral galaxy | Leo | 9.7 | 3.1′ × 2.9′ | 10h 43m 57.7s | +11° 42′ 14″
M96 | NGC 3368 | Spiral galaxy | Leo | 9.2 | 7.6′ × 5.2′ | 10h 46m 45.7s | +11° 49′ 12″
M97 | Owl Nebula | Planetary nebula | Ursa Major | 9.9 | 3.4′ × 3.3′ | 11h 14m 47.7s | +55° 01′ 08.5″
M98 | NGC 4192 | Spiral galaxy | Coma Berenices | 10.1 | 9.8′ × 2.8′ | 12h 13m 48.3s | +14° 54′ 01.7″
M99 | St. Catherine's Wheel | Spiral galaxy | Coma Berenices | 9.9 | 5.4′ × 4.7′ | 12h 18m 49.6s | +14° 24′ 59″
M100 | Mirror Galaxy | Spiral galaxy | Coma Berenices | 9.3 | 7.4′ × 6.3′ | 12h 22m 54.9s | +15° 49′ 21″
M101 | Pinwheel Galaxy | Spiral galaxy | Ursa Major | 7.9 | 28.8′ × 26.9′ | 14h 03m 12.6s | +54° 20′ 57″
M102 | Spindle Galaxy | Lenticular galaxy | Draco | 9.9 | 4.7′ × 1.9′ | 15h 06m 29.5s | +55° 45′ 48″
M103 | NGC 581 | Open cluster | Cassiopeia | 7.4 | 6′ | 01h 33.2m | +60° 42′
M104 | Sombrero Galaxy | Spiral galaxy | Virgo | 8.0 | 9′ × 4′ | 12h 39m 59.4s | −11° 37′ 23″
M105 | NGC 3379 | Elliptical galaxy | Leo | 9.3 | 5.4′ × 4.8′ | 10h 47m 49.6s | +12° 34′ 54″
M106 | NGC 4258 | Spiral galaxy | Canes Venatici | 8.4 | 18.6′ × 7.2′ | 12h 18m 57.5s | +47° 18′ 14″
M107 | Crucifix Cluster | Globular cluster | Ophiuchus | 7.9 | 10′ | 16h 32m 31.9s | −13° 03′ 13.6″
M108 | Surfboard Galaxy | Barred spiral galaxy | Ursa Major | 10.0 | 8.7′ × 2.2′ | 11h 11m 31.0s | +55° 40′ 27″
M109 | Vacuum Cleaner Galaxy | Barred spiral galaxy | Ursa Major | 9.8 | 7.6′ × 4.7′ | 11h 57m 36.0s | +53° 22′ 28″
M110 | Andromeda Satellite #2 | Dwarf elliptical galaxy | Andromeda | 8.5 | 21.9′ × 11.0′ | 00h 40m 22.1s | +41° 41′ 07″
`;

function raToDeg(s) {
  const m = s.match(/(\d+)h\s*([\d.]+)m(?:\s*([\d.]+)s)?/);
  if (!m) return null;
  return ((+m[1]) + (+m[2]) / 60 + (m[3] ? +m[3] : 0) / 3600) * 15;
}
function decToDeg(s) {
  const m = s.match(/([+\-−])\s*(\d+)°\s*([\d.]+)['′](?:\s*([\d.]+)["″])?/);
  if (!m) return null;
  const sign = m[1] === '+' ? 1 : -1;
  return sign * ((+m[2]) + (+m[3]) / 60 + (m[4] ? +m[4] : 0) / 3600);
}
function sizeTokenToArcmin(value, unit) {
  const v = parseFloat(value);
  if (unit === '°') return v * 60;
  if (unit === '″' || unit === '"') return v / 60;
  return v; // ′ or '
}
// Parse the apparent-size string into arcminutes. Handles °, ′, ″ and
// dimension pairs like "3.17° x 1°" or "70.8′ × 41.7′".
function sizeDimensionsToArcmin(s) {
  const matches = [...s.matchAll(/([\d.]+)\s*(°|′|'|″|")/g)];
  if (!matches.length) return { major: null, minor: null };
  const values = matches.map((m) => sizeTokenToArcmin(m[1], m[2]));
  const major = values[0];
  const minor = values[1] ?? major;
  return { major, minor };
}
function categorize(type) {
  const t = type.toLowerCase();
  if (t.includes('globular')) return 'globular';
  if (t.includes('open cluster')) return 'open';
  if (t.includes('galaxy')) return 'galaxy';
  if (t.includes('nebula') || t.includes('h ii') || t.includes('supernova remnant')) return 'nebula';
  return 'other';
}

const objects = [];
for (const line of RAW.split('\n')) {
  if (!line.trim()) continue;
  const [id, name, type, con, mag, dim, ra, dec] = line.split('|').map((s) => s.trim());
  const raDeg = raToDeg(ra);
  const decDeg = decToDeg(dec);
  if (raDeg == null || decDeg == null) { console.error('PARSE FAIL:', id, '|', ra, '|', dec); continue; }
  const size = sizeDimensionsToArcmin(dim);
  objects.push({
    id, name, type, category: categorize(type), con,
    mag: parseFloat(mag),
    dim, // raw angular size string
    sizeArcmin: size.major, // major axis in arcminutes (for sizing)
    sizeMinorArcmin: size.minor, // minor axis in arcminutes (for aspect ratio)
    ra: +raDeg.toFixed(3),
    dec: +decDeg.toFixed(3),
  });
}

fs.writeFileSync(OUT, JSON.stringify({ source: 'Messier catalog M1–M110', count: objects.length, objects }, null, 0));

const byCat = objects.reduce((a, o) => { a[o.category] = (a[o.category] || 0) + 1; return a; }, {});
console.log(`Wrote ${objects.length} Messier objects -> src/astronomy/messier.json`);
console.log('By category:', JSON.stringify(byCat));
const m31 = objects.find((o) => o.id === 'M31');
console.log('Spot-check M31 (Andromeda):', m31.ra, '/', m31.dec, '(expect ~10.68 / +41.27)');
