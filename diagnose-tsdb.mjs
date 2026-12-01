/**
 * diagnose-tsdb.mjs — Visar exakt vad TSDB V1 returnerar för knockout-matcher
 *
 * Kör: node diagnose-tsdb.mjs
 * (kräver att .env finns i vm-tipsen-mappen eller att env-vars är satta)
 */
import { readFileSync } from 'fs'
import { resolve, dirname } from 'path'
import { fileURLToPath } from 'url'

// Ladda .env manuellt
const __dir = dirname(fileURLToPath(import.meta.url))
try {
  const env = readFileSync(resolve(__dir, '.env'), 'utf8')
  for (const line of env.split('\n')) {
    const m = line.match(/^([A-Z_]+)=(.*)$/)
    if (m) process.env[m[1]] = m[2]
  }
} catch {}

const KEY    = process.env.THESPORTSDB_KEY
const LEAGUE = process.env.THESPORTSDB_LEAGUE
const SEASON = (process.env.THESPORTSDB_SEASON || '2026-2027').split('-')[0]
const FD_KEY = process.env.FOOTBALL_DATA_KEY

console.log(`\n=== TSDB V1 — säsong ${SEASON}, liga ${LEAGUE} ===\n`)

const tsdbRes = await fetch(
  `https://www.thesportsdb.com/api/v1/json/${KEY}/eventsseason.php?id=${LEAGUE}&s=${SEASON}`
)
const tsdbData = await tsdbRes.json()
const events = tsdbData.events || []

console.log(`Totalt antal matcher: ${events.length}`)

// Alla unika status-värden
const statuses = {}
for (const ev of events) {
  const s = ev.strStatus || 'null'
  statuses[s] = (statuses[s] || 0) + 1
}
console.log('Status-fördelning:', statuses)

// Sök knockout-matcher (slutet, med intHomeScore != null)
const finished = events.filter(ev => ev.intHomeScore != null && ev.intAwayScore != null)
console.log(`\nAvslutade (har score): ${finished.length} matcher`)

// Visa matcher med höga scores eller ovanliga värden
console.log('\n--- Matcher med score > 2 (kan vara pen-kumulativa) ---')
for (const ev of finished) {
  const h = Number(ev.intHomeScore)
  const a = Number(ev.intAwayScore)
  if (h > 2 || a > 2) {
    console.log({
      home: ev.strHomeTeam,
      away: ev.strAwayTeam,
      status: ev.strStatus,
      intHomeScore: ev.intHomeScore,
      intAwayScore: ev.intAwayScore,
      intHomeExtraTime: ev.intHomeExtraTime,
      intAwayExtraTime: ev.intAwayExtraTime,
      intHomePenaltyScore: ev.intHomePenaltyScore,
      intAwayPenaltyScore: ev.intAwayPenaltyScore,
    })
  }
}

// Visa DE SENASTE 5 avslutade matcherna
console.log('\n--- Sista 5 avslutade matcher ---')
for (const ev of finished.slice(-5)) {
  console.log({
    home: ev.strHomeTeam,
    away: ev.strAwayTeam,
    status: ev.strStatus,
    intHomeScore: ev.intHomeScore,
    intAwayScore: ev.intAwayScore,
    intHomeExtraTime: ev.intHomeExtraTime,
    intAwayExtraTime: ev.intAwayExtraTime,
    intHomePenaltyScore: ev.intHomePenaltyScore,
    intAwayPenaltyScore: ev.intAwayPenaltyScore,
  })
}

console.log('\n=== Football-data.org — FINISHED knockout-matcher ===\n')
if (!FD_KEY) {
  console.log('(FOOTBALL_DATA_KEY saknas)')
} else {
  const fdRes = await fetch(
    `https://api.football-data.org/v4/competitions/WC/matches?season=2026&status=FINISHED`,
    { headers: { 'X-Auth-Token': FD_KEY } }
  )
  const fdData = await fdRes.json()
  const fdMatches = fdData.matches || []
  console.log(`Totalt: ${fdMatches.length} avslutade matcher`)

  for (const m of fdMatches) {
    const dur = m.score?.duration
    if (dur === 'EXTRA_TIME' || dur === 'PENALTY_SHOOTOUT') {
      console.log({
        home: m.homeTeam?.name,
        away: m.awayTeam?.name,
        stage: m.stage,
        duration: dur,
        fullTime: m.score?.fullTime,
        extraTime: m.score?.extraTime,
        penalties: m.score?.penalties,
        winner: m.score?.winner,
      })
    }
  }
}
