/**
 * fixa-resultat.mjs — Skriver om felaktiga knockout-resultat i Resultat-arket
 *
 * Förhandsgranska (dry-run, skriver ingenting):
 *   node fixa-resultat.mjs
 *
 * Skriv faktiska rättningar:
 *   node fixa-resultat.mjs --write
 */
import { readFileSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'
import { google } from 'googleapis'

const __dir = dirname(fileURLToPath(import.meta.url))
try {
  const env = readFileSync(resolve(__dir, '.env'), 'utf8')
  for (const line of env.split('\n')) {
    const m = line.match(/^([A-Z_][A-Z0-9_]*)=(.*)$/)
    if (m) process.env[m[1]] = m[2].trim()
  }
} catch {}

import { fdNormalize, mappaAvslutadeTillMatchId } from './Netlify/functions/_resultsSource.js'

const DRY_RUN = !process.argv.includes('--write')
if (DRY_RUN) console.log('\n⚠️  DRY-RUN — skriver ingenting. Lägg till --write för att verkställa.')

// ── Sheets ────────────────────────────────────────────────────────────────────
const creds = JSON.parse(process.env.GOOGLE_CREDENTIALS)
const auth  = new google.auth.GoogleAuth({ credentials: creds, scopes: ['https://www.googleapis.com/auth/spreadsheets'] })
const sheets = google.sheets({ version: 'v4', auth })
const SHEET_ID = process.env.GOOGLE_SHEET_ID

const [matcherRes, resultatRes] = await Promise.all([
  sheets.spreadsheets.values.get({ spreadsheetId: SHEET_ID, range: 'Matcher!A2:E500' }),
  sheets.spreadsheets.values.get({ spreadsheetId: SHEET_ID, range: 'Resultat!A2:D1000' }),
])

const matcherRader  = matcherRes.data.values  || []
const resultatRader = resultatRes.data.values || []

// ── Hämta korrekt data från FD ────────────────────────────────────────────────
console.log('\nHämtar football-data.org...')
const fdRes = await fetch(
  `https://api.football-data.org/v4/competitions/WC/matches?season=2026&status=FINISHED`,
  { headers: { 'X-Auth-Token': process.env.FOOTBALL_DATA_KEY } }
)
const fdData = await fdRes.json()
const matcher = fdData.matches || []
console.log(`${matcher.length} avslutade matcher`)

// ── Visa beräkning för PEN/AET-matcher ───────────────────────────────────────
const penAet = matcher.filter(m =>
  m.score?.duration === 'PENALTY_SHOOTOUT' || m.score?.duration === 'EXTRA_TIME'
)
if (penAet.length > 0) {
  console.log('\n=== Beräkning för PEN/AET-matcher ===')
  for (const m of penAet) {
    const dur  = m.score.duration
    const ft   = m.score.fullTime
    const et   = m.score.extraTime   ?? { home: 0, away: 0 }
    const pens = m.score.penalties   ?? { home: 0, away: 0 }
    const r    = fdNormalize(m)
    console.log(`\n  ${m.homeTeam.name} vs ${m.awayTeam.name} [${dur}]`)
    console.log(`  FD rådata : fullTime=${JSON.stringify(ft)}, extraTime=${JSON.stringify(et)}, penalties=${JSON.stringify(pens)}`)
    if (dur === 'PENALTY_SHOOTOUT') {
      console.log(`  Hemma     : ${ft.home} - ${et.home} (ET) - ${pens.home} (pens) = ${r.hemma}`)
      console.log(`  Borta     : ${ft.away} - ${et.away} (ET) - ${pens.away} (pens) = ${r.borta}`)
    } else {
      console.log(`  Hemma     : ${ft.home} - ${et.home} (ET) = ${r.hemma}`)
      console.log(`  Borta     : ${ft.away} - ${et.away} (ET) = ${r.borta}`)
    }
    console.log(`  Vinnare   : ${r.vinnare ?? '-'}   Status: ${r.status}`)
  }
}

const normaliserade = matcher.map(fdNormalize).filter(m => m.status === 'FINISHED' && m.hemma != null)
const { rader: korrekta } = mappaAvslutadeTillMatchId(normaliserade, matcherRader)

// ── Jämför och skriv över fel ─────────────────────────────────────────────────
console.log('\n=== Ändringar i Resultat-arket ===')
let rättade = 0

for (const [matchId, korrektH, korrektB, vinnare] of korrekta) {
  const idx = resultatRader.findIndex(r => r[0] === matchId)
  if (idx === -1) continue

  const [, sparadH, sparadB] = resultatRader[idx]
  if (String(sparadH) === String(korrektH) && String(sparadB) === String(korrektB)) continue

  const rowNum = idx + 2
  console.log(`  ✏️  ${matchId}: ${sparadH}-${sparadB} → ${korrektH}-${korrektB} (vinnare: ${vinnare || '-'})`)

  if (!DRY_RUN) {
    await sheets.spreadsheets.values.update({
      spreadsheetId: SHEET_ID,
      range: `Resultat!A${rowNum}:D${rowNum}`,
      valueInputOption: 'RAW',
      requestBody: { values: [[matchId, korrektH, korrektB, vinnare]] },
    })
  }
  rättade++
}

if (rättade === 0) {
  console.log('  Inga fel hittades — allt är redan korrekt.')
} else if (DRY_RUN) {
  console.log(`\n${rättade} rader skulle rättas. Kör med --write för att verkställa.`)
} else {
  console.log(`\n✅ ${rättade} rader rättade.`)
}
