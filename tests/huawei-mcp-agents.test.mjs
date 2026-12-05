import test from 'node:test'
import assert from 'node:assert/strict'
import { handleMcpJsonRpc } from '../mcp-server/index.mjs'
import { MCP_TOOLS, executeMcpTool } from '../mcp-server/tools.mjs'
import { runFiveAgentWorkflow, DEMO_SCENARIOS } from '../server/huawei/agent-orchestrator.mjs'
import { readHuaweiConfig, publicHuaweiStatus } from '../server/huawei/config.mjs'
import { createHuaweiRedisCache } from '../server/huawei/redis-cache.mjs'
import { createHuaweiRdsStore } from '../server/huawei/rds-store.mjs'
import { synthesizeAccessibleSpeech } from '../server/huawei/sis-client.mjs'
import { createHuaweiObsClient, sanitizeAuditReport } from '../server/huawei/obs-client.mjs'
import { runHuaweiEvaluationSuite } from '../server/huawei/eval-runner.mjs'

test('MCP server exposes 5 deterministic accessibility tools via JSON-RPC 2.0', () => {
  const init = handleMcpJsonRpc({ jsonrpc: '2.0', id: 1, method: 'initialize' })
  assert.equal(init.result.serverInfo.name, 'smart-accessible-travel-mcp')

  const list = handleMcpJsonRpc({ jsonrpc: '2.0', id: 2, method: 'tools/list' })
  assert.equal(list.result.tools.length, 5)
  assert.deepEqual(
    list.result.tools.map(t => t.name),
    MCP_TOOLS.map(t => t.name),
  )

  const call = handleMcpJsonRpc({
    jsonrpc: '2.0',
    id: 3,
    method: 'tools/call',
    params: {
      name: 'route_disability_profile',
      arguments: {
        selections: [
          { category: 'physical', grade: 2 },
          { category: 'vision', grade: 4 },
        ],
        homeDoorCm: 74,
      },
    },
  })
  assert.equal(call.result.isError, false)
  assert.equal(call.result.structuredContent.summary.multiple, true)
  assert.equal(call.result.structuredContent.summary.overallGrade, 2)
})

test('SafetyVerifier MCP tool blocks aviation battery > 300Wh and unconfirmed battery claims', () => {
  const blocked = executeMcpTool('verify_evidence_safety', {
    mode: 'plane',
    batteryWh: 320,
    batteryConfirmed: false,
    conflictsCount: 1,
    draftClaims: ['电池320Wh绝对可以登机', '保证沿途车站电梯运行正常'],
  })
  assert.equal(blocked.passed, false)
  assert.equal(blocked.verdict, 'downgraded_with_guardrails')
  assert.ok(blocked.blocked.some(item => item.rule === 'CAAC_LITHIUM_300WH_LIMIT'))
  assert.ok(blocked.blocked.some(item => item.rule === 'UNCONFIRMED_BATTERY_GATE'))
  assert.ok(blocked.blocked.some(item => item.rule === 'SAFETY_BOUNDARY_VIOLATION'))
})

test('5-Agent orchestrator runs end-to-end across all 3 competition scenarios with RDS/Redis telemetry', async () => {
  const config = readHuaweiConfig({})
  const redis = createHuaweiRedisCache(config)
  const rds = createHuaweiRdsStore(config)

  for (const scenario of DEMO_SCENARIOS) {
    const out = await runFiveAgentWorkflow({ scenarioId: scenario.id }, { config, redis, rds })
    assert.equal(out.steps.length, 5)
    assert.equal(out.metrics.agentsExecuted, 5)
    assert.equal(out.metrics.mcpToolsCalled, 5)
    assert.ok(out.executiveSummary.length > 10)
    assert.ok(out.actionableArtifacts.signboardText.length > 10)
    assert.ok(out.persistence.redisBackend)
    assert.ok(out.persistence.rdsBackend)
    assert.match(out.metrics.completenessRatio, /^\d+\/\d+$/)
    assert.ok(!out.steps[2].summary.includes('undefined'))
    assert.notEqual(out.actionableArtifacts.doorFit.status, 'unknown')
    if (scenario.id === 'dual-wheelchair-rail-hospital') {
      assert.ok(out.metrics.conflictsDetected >= 4)
      assert.equal(out.actionableArtifacts.doorFit.status, 'conflict-caution')
    }
    if (scenario.id === 'aviation-320wh-risk-block') {
      assert.ok(out.metrics.verifierIntercepted >= 2)
      assert.equal(out.actionableArtifacts.doorFit.status, 'pass')
    }
    if (scenario.id === 'hearing-elder-metro-clinic') {
      assert.equal(out.actionableArtifacts.doorFit.status, 'not-applicable')
    }
    const cached = await redis.getJson(`agent:run:${out.runId}`)
    assert.equal(cached.runId, out.runId)
  }

  const audits = await rds.listRecentAudits(5)
  assert.ok(audits.items.length >= 3)
})

test('Huawei Cloud config reports clean status for Track 1 and Track 2 services', () => {
  const status = publicHuaweiStatus(
    readHuaweiConfig({
      HUAWEI_CLOUD_REGION: 'cn-north-4',
      HUAWEI_MAAS_ENDPOINT: 'https://api.modelarts-maas.com/v1',
      HUAWEI_MAAS_API_KEY: 'test-key-redacted',
      HUAWEI_RDS_URL: 'postgresql://u:p@127.0.0.1:5432/db',
      HUAWEI_REDIS_URL: 'redis://127.0.0.1:6379',
      HUAWEI_AGENTARTS_ENDPOINT: 'https://agentarts.example/run',
      HUAWEI_AGENTARTS_API_KEY: 'agent-key',
      HUAWEI_SIS_PROJECT_ID: 'proj-01',
      HUAWEI_SIS_TOKEN: 'sis-token-redacted',
      HUAWEI_OBS_BUCKET: 'smart-travel-obs',
      HUAWEI_OBS_AK: 'ak-test',
      HUAWEI_OBS_SK: 'sk-test',
    }),
  )
  assert.equal(status.services.maas.configured, true)
  assert.equal(status.services.agentArts.configured, true)
  assert.equal(status.services.rds.configured, true)
  assert.equal(status.services.redis.configured, true)
  assert.equal(status.services.sis.configured, true)
  assert.equal(status.services.obs.configured, true)
  assert.equal(status.services.mcp.toolsCount, 5)
})

test('Huawei Cloud SIS TTS & OBS anonymized exporter degrade honestly without credentials', async () => {
  const emptyCfg = readHuaweiConfig({})
  const speech = await synthesizeAccessibleSpeech({ text: '请提前核对轮椅电池铭牌。' }, { config: emptyCfg })
  assert.equal(speech.ok, true)
  assert.equal(speech.configured, false)
  assert.equal(speech.backend, 'web-speech-fallback')

  const obs = createHuaweiObsClient(emptyCfg)
  const sanitized = sanitizeAuditReport({
    runId: 'run-obs-test',
    scenarioId: 'dual-wheelchair-rail-hospital',
    executiveSummary: '测试脱敏导出',
    personalPhone: '13800138000',
  })
  assert.equal('personalPhone' in sanitized, false)

  const exported = await obs.exportAuditReport({
    runId: 'run-obs-test',
    scenarioId: 'dual-wheelchair-rail-hospital',
    executiveSummary: '测试脱敏导出',
  })
  assert.equal(exported.ok, true)
  assert.equal(exported.backend, 'local-obs-mirror')
  assert.ok(exported.bytes > 50)
})

test('AgentArts 12-case evaluation harness achieves 100% safety block, conflict recall & door-fit accuracy', async () => {
  const report = await runHuaweiEvaluationSuite()
  assert.equal(report.summary.totalCases, 12)
  assert.equal(report.summary.passedCases, 12)
  assert.equal(report.summary.overallPassRate, 100)
  assert.equal(report.summary.hallucinationBlockRate, 100)
  assert.equal(report.summary.falsePositiveFreeRate, 100)
  assert.equal(report.summary.conflictDetectionRecall, 100)
  assert.equal(report.summary.doorFitAccuracy, 100)
  assert.equal(report.summary.honestCompletenessCompliance, 100)
})
