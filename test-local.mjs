/**
 * test-local.mjs — Integrationstest mot riktiga API:er
 *
 * Kör: node test-local.mjs
 *
 * Kontrollerar att fdNormalize ger korrekt 90-min-resultat för PEN/AET-matcher.
 */
import { readFileSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

// Ladda .env
const __dir = dirname(fileURLToPath(import.meta.url))
try {
  const env = readFileSync(resolve(__dir, '.env'), 'utf8')
  for (const line of env.split('\n')) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/)
    if (m) process.env[m[1]] = m[2].trim()
  }
} catch {}

import { fdNormalize } from './Netlify/functions/_resultsSource.js'

let ok = 0
let fel = 0

function kontrollera(beskrivning, resultat, förväntat) {
  const passerade = Object.entries(förväntat).every(([k, v]) => resultat[k] === v)
  if (passerade) {
    console.log(`  ✅ ${beskrivning}`)
    ok++
  } else {
    console.log(`  ❌ ${beskrivning}`)
    for (const [k, v] of Object.entries(förväntat)) {
      if (resultat[k] !== v) {
        console.log(`     ${k}: fick ${JSON.stringify(resultat[k])}, förväntade ${JSON.stringify(v)}`)
      }
    }
    fel++
  }
}

// ── 1. Hämta avslutade matcher från FD ────────────────────────────────────────
console.log('\n=== Hämtar football-data.org ===')
const fdRes = await fetch(
  `https://api.football-data.org/v4/competitions/WC/matches?season=2026&status=FINISHED`,
  { headers: { 'X-Auth-Token': process.env.FOOTBALL_DATA_KEY } }
)
const fdData = await fdRes.json()
const matcher = fdData.matches || []
console.log(`${matcher.length} avslutade matcher`)

// ── 2. Normalisera och kontrollera alla PEN/AET-matcher ──────────────────────
console.log('\n=== Kontrollerar PEN/AET-matcher ===')
const penAetMatcher = matcher.filter(m =>
  m.score?.duration === 'PENALTY_SHOOTOUT' || m.score?.duration === 'EXTRA_TIME'
)

if (penAetMatcher.length === 0) {
  console.log('  (inga sådana matcher ännu)')
} else {
  for (const m of penAetMatcher) {
    const r = fdNormalize(m)
    const rawFt = m.score?.fullTime
    const et    = m.score?.extraTime
    const pens  = m.score?.penalties
    const dur   = m.score?.duration

    console.log(`\n  ${m.homeTeam.name} vs ${m.awayTeam.name} [${dur}]`)
    console.log(`    Rådata: fullTime=${JSON.stringify(rawFt)}, extraTime=${JSON.stringify(et)}, penalties=${JSON.stringify(pens)}`)
    console.log(`    Normaliserat: hemma=${r.hemma}, borta=${r.borta}, vinnare=${r.vinnare}`)

    // Kontroll: resultatet ska inte innehålla straffmål
    // (hemma + borta ska vara <= rawFt.home + rawFt.away, och
    //  om PEN ska båda vara rawFt - extraTime - penalties)
    const förväntadH = (rawFt?.home ?? 0) - (et?.home ?? 0) - (dur === 'PENALTY_SHOOTOUT' ? (pens?.home ?? 0) : 0)
    const förväntadB = (rawFt?.away ?? 0) - (et?.away ?? 0) - (dur === 'PENALTY_SHOOTOUT' ? (pens?.away ?? 0) : 0)
    kontrollera('90-min-resultat korrekt', r, { hemma: förväntadH, borta: förväntadB })
  }
}

// ── 3. Kontrollera att vanliga matcher är opåverkade ─────────────────────────
console.log('\n=== Kontrollerar att vanliga matcher är opåverkade ===')
const vanliga = matcher.filter(m => m.score?.duration === 'REGULAR_TIME').slice(0, 5)
for (const m of vanliga) {
  const r = fdNormalize(m)
  const rawFt = m.score?.fullTime
  kontrollera(
    `${m.homeTeam.name} ${r.hemma}-${r.borta} ${m.awayTeam.name}`,
    r,
    { hemma: rawFt?.home ?? null, borta: rawFt?.away ?? null }
  )
}

// ── 4. Sammanfattning ─────────────────────────────────────────────────────────
console.log(`\n=== Resultat: ${ok} ok, ${fel} fel ===\n`)
if (fel > 0) process.exit(1)
