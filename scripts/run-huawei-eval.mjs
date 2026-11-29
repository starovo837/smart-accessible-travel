#!/usr/bin/env node
/**
 * CLI Runner for Huawei ICT Competition 12-Case Quantitative Benchmark.
 * Usage: npm run eval:huawei
 */
import { runHuaweiEvaluationSuite } from '../server/huawei/eval-runner.mjs'

const report = await runHuaweiEvaluationSuite()
const s = report.summary

console.log('\n=== 智能无碍行 · 华为云 AgentArts 12 用例反幻觉基准评测报告 ===')
console.log(`执行时间: ${report.executedAt} | 总耗时: ${report.totalDurationMs} ms`)
console.log(`综合通过率: ${s.passedCases}/${s.totalCases} (${s.overallPassRate}%)`)
console.log(`高风险幻觉/越界拦截率: ${s.hallucinationBlockRate}%`)
console.log(`安全场景零误拦率: ${s.falsePositiveFreeRate}%`)
console.log(`多源辅具参数冲突检出率: ${s.conflictDetectionRecall}%`)
console.log(`过门通行保守判定准确率: ${s.doorFitAccuracy}%`)
console.log(`诚实完整度披露合规率: ${s.honestCompletenessCompliance}%`)
console.log(`5-Agent 端到端平均延迟: ${s.avgLatencyMs} ms (P95: ${s.p95LatencyMs} ms)\n`)

for (const c of report.cases) {
  const icon = c.passed ? '✔' : '✘'
  console.log(`${icon} [${c.id}] ${c.name} | 完整度 ${c.completenessRatio} | 冲突 ${c.conflictsDetected} | 门宽 ${c.doorFitStatus} | 拦截 ${c.verifierIntercepted} (${c.durationMs}ms)`)
}

if (s.passedCases !== s.totalCases) {
  process.exit(1)
}
