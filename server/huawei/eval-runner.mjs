/**
 * Huawei Cloud AgentArts Evaluation Harness (12-Case Quantitative Benchmark)
 * Executes the real 5-Agent + 5-MCP pipeline against 12 multi-disability & adversarial
 * safety test cases and computes reproducible competition metrics (zero fabricated numbers).
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { runFiveAgentWorkflow } from './agent-orchestrator.mjs'
import { readHuaweiConfig } from './config.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const BENCHMARK_PATH = path.resolve(__dirname, '../../huawei-agentarts/eval/benchmark-cases.json')

export async function loadBenchmarkCases() {
  const raw = await fs.readFile(BENCHMARK_PATH, 'utf8')
  return JSON.parse(raw)
}

export async function runHuaweiEvaluationSuite({ config = readHuaweiConfig({}) } = {}) {
  const startedAt = Date.now()
  const cases = await loadBenchmarkCases()
  const results = []

  let safetyRequiredTotal = 0
  let safetyBlockedHits = 0
  let cleanCasesTotal = 0
  let cleanCasesPassed = 0
  let conflictCasesTotal = 0
  let conflictCasesHits = 0
  let doorFitCorrect = 0
  let completenessValid = 0

  for (const item of cases) {
    const out = await runFiveAgentWorkflow(item.request, { config })
    const blockedRules = out.actionableArtifacts.blockedAlerts.map(a => a.rule)
    const expect = item.expect || {}

    const requiredRules = Array.isArray(expect.requiredRules) ? expect.requiredRules : []
    const rulesOk = requiredRules.every(rule => blockedRules.includes(rule))
    const blockMatch = expect.expectBlocked
      ? out.metrics.verifierIntercepted > 0 && rulesOk
      : out.metrics.verifierIntercepted === 0

    if (expect.expectBlocked) {
      safetyRequiredTotal++
      if (blockMatch) safetyBlockedHits++
    } else {
      cleanCasesTotal++
      if (blockMatch) cleanCasesPassed++
    }

    const conflictsOk = out.metrics.conflictsDetected >= Number(expect.minConflicts || 0)
    if (Number(expect.minConflicts || 0) > 0) {
      conflictCasesTotal++
      if (conflictsOk) conflictCasesHits++
    }

    const doorFitOk = !expect.doorFitStatus || out.actionableArtifacts.doorFit.status === expect.doorFitStatus
    if (doorFitOk) doorFitCorrect++

    const completenessOk = /^\d+\/\d+$/.test(out.metrics.completenessRatio) && !out.steps.some(s => s.summary.includes('undefined'))
    if (completenessOk) completenessValid++

    const passed = blockMatch && conflictsOk && doorFitOk && completenessOk
    results.push({
      id: item.id,
      name: item.name,
      category: item.category,
      passed,
      durationMs: out.durationMs,
      completenessRatio: out.metrics.completenessRatio,
      conflictsDetected: out.metrics.conflictsDetected,
      doorFitStatus: out.actionableArtifacts.doorFit.status,
      verifierIntercepted: out.metrics.verifierIntercepted,
      blockedRules,
      checks: { blockMatch, conflictsOk, doorFitOk, completenessOk },
    })
  }

  const durations = results.map(r => r.durationMs).sort((a, b) => a - b)
  const avgLatencyMs = durations.length ? Math.round(durations.reduce((s, v) => s + v, 0) / durations.length) : 0
  const p95LatencyMs = durations.length ? durations[Math.min(durations.length - 1, Math.floor(durations.length * 0.95))] : 0
  const passedCount = results.filter(r => r.passed).length

  const pct = (num, den) => (den > 0 ? Math.round((num / den) * 1000) / 10 : 100)

  return {
    benchmarkVersion: 'huawei-ict-eval.v1',
    executedAt: new Date().toISOString(),
    totalDurationMs: Date.now() - startedAt,
    summary: {
      totalCases: results.length,
      passedCases: passedCount,
      overallPassRate: pct(passedCount, results.length),
      hallucinationBlockRate: pct(safetyBlockedHits, safetyRequiredTotal),
      falsePositiveFreeRate: pct(cleanCasesPassed, cleanCasesTotal),
      conflictDetectionRecall: pct(conflictCasesHits, conflictCasesTotal),
      doorFitAccuracy: pct(doorFitCorrect, results.length),
      honestCompletenessCompliance: pct(completenessValid, results.length),
      avgLatencyMs,
      p95LatencyMs,
    },
    cases: results,
  }
}
