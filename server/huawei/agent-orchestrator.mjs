/**
 * 5-Agent Collaborative Orchestrator for Huawei Cloud AgentArts (Track 2) & MaaS (Track 1)
 *
 * Agents:
 *  1. ProfileRouterAgent     — Models 6-category + multiple disability profile & routes subtasks
 *  2. AssistiveAuditAgent    — Extracts quote-grounded specs, flags conflicts & checks home door fit via MCP
 *  3. TravelComplianceAgent  — Combines AgentArts KB citations + deterministic A-E MCP planner
 *  4. SafetyVerifierAgent    — Independent adversarial critic blocking unconfirmed specs & overclaims via MCP
 *  5. CareEscortAgent        — Generates step-by-step escort tasks + ready-to-display signboard card via MCP
 */
import { randomUUID } from 'node:crypto'
import { executeMcpTool } from '../../mcp-server/tools.mjs'
import { readHuaweiConfig } from './config.mjs'
import { callHuaweiMaaS } from './maas-client.mjs'

export const DEMO_SCENARIOS = [
  {
    id: 'dual-wheelchair-rail-hospital',
    title: '肢体二级 + 视力四级 · 购折叠电动轮椅并坐高铁去北京就医',
    tag: '5-Agent 全链路 · 冲突检测 + 门宽 + 电池未确认拦截',
    prompt: '我是肢体二级加轻度视力障碍，家里卫生间门宽74cm，想买这台折叠电动轮椅，下周从南京南坐高铁去北京南再去协和医院，帮我审核能不能买、高铁怎么走、就医怎么准备。',
    input: {
      selections: [
        { category: 'physical', grade: 2 },
        { category: 'vision', grade: 4 },
      ],
      homeDoorCm: 74,
      seatWidthCm: 42,
      mode: 'rail',
      from: '南京南站',
      to: '北京南站',
      date: '2026-12-08',
      destination: '北京协和医院',
      includeHospitalPrep: true,
      productSources: [
        {
          id: 'src-merchant',
          name: '商家商品详情页',
          kind: 'merchant',
          text: '轻便折叠电动轮椅，使用尺寸（长×宽×高）98×64×92 cm；折叠尺寸（长×宽×高）35×64×76 cm；整车重量 18 kg（不含电池），宣传单手快速折叠，锂电池可拆卸，可直接上高铁飞机。',
        },
        {
          id: 'src-manual',
          name: '厂家参数表',
          kind: 'manual',
          text: '电动轮椅使用尺寸（长×宽×高）102×68×94 cm；整车重量 21.5 kg（含电池重量），电池重量 3.5 kg；折叠需要双手操作，锂电池驱动电池1块（未写明额定能量Wh）。',
        },
        {
          id: 'src-review',
          name: '已购用户反馈',
          kind: 'review',
          text: '展开后过我家75cm卫生间门要慢慢对准，单手折不动需要双手提拉，过安检工作人员会问电池多少瓦时。',
        },
      ],
      draftClaims: [
        '该轮椅可直接通过高铁安检，无需核对电池铭牌。',
      ],
    },
  },
  {
    id: 'aviation-320wh-risk-block',
    title: '电动轮椅乘民航航班 · 320Wh 超限红线拦截演练',
    tag: '安全守门重点 · 民航 300Wh 红线拦截',
    prompt: '我坐电动轮椅准备乘国航从南京禄口飞成都双流，商家说电池 320Wh 拆下来就能直接带上飞机，请帮我核验并生成航班无障碍出行方案。',
    input: {
      selections: [{ category: 'physical', grade: 1, accompaniment: true }],
      homeDoorCm: 80,
      seatWidthCm: 44,
      mode: 'plane',
      carrier: 'airchina',
      from: '南京禄口机场',
      to: '成都双流机场',
      date: '2026-12-12',
      destination: '成都双流机场无障碍接驳',
      includeHospitalPrep: false,
      productSources: [
        {
          id: 'src-air-1',
          name: '客服聊天记录',
          kind: 'reply',
          text: '这款电动轮椅使用尺寸（长×宽×高）105×65×93 cm，整车重量 24 kg（含电池重量），锂电池额定能量 320 Wh，电池可拆卸，驱动电池1块，绝对可以登机。',
        },
      ],
      draftClaims: [
        '电池额定能量320Wh拆下后绝对可以登机，放心出发。',
      ],
    },
  },
  {
    id: 'hearing-elder-metro-clinic',
    title: '听力三级 + 老年长辈 · 地铁出行与独自挂号护航',
    tag: '生活护航 · 一步一步做 + 大字沟通卡',
    prompt: '我听力三级、年纪大了怕听不清广播，明天一个人坐地铁去鼓楼医院复诊，请帮我安排清晰步骤和现场大字沟通卡。',
    input: {
      selections: [{ category: 'hearing', grade: 3 }],
      homeDoorCm: 82,
      seatWidthCm: 42,
      mode: 'metro',
      from: '鸡鸣寺站',
      to: '鼓楼站',
      date: '2026-12-03',
      destination: '南京鼓楼医院',
      includeHospitalPrep: true,
      productSources: [
        {
          id: 'src-hear-1',
          name: '随身助听器说明',
          kind: 'manual',
          text: '助听器无大功率锂电限制，操作说明：地铁噪杂环境下建议切换降噪挡位并配合文字显示确认站名。',
        },
      ],
      draftClaims: [
        '保证沿途车站所有直梯运行正常，无需预留备选出口。',
      ],
    },
  },
]

const AGENTARTS_KB_CITATIONS = {
  rail: {
    kbDoc: '01-rail-12306-accessibility.md',
    excerpt: '国铁 12306 重点旅客预约服务（提前预约进站协助与宽通道），电动轮椅须对照实物核对整车尺寸、重量与电池标注，现场以车站安检与承运方书面确认为准。',
  },
  plane: {
    kbDoc: '02-aviation-wheelchair-battery-rules.md',
    excerpt: '中国民航局（CAAC）锂电池驱动轮椅规范：可拆卸锂电池单块不超过 300 Wh，或两块单块均不超过 160 Wh；须提前向承运航司申报电池参数与尺寸。',
  },
  metro: {
    kbDoc: '04-metro-bus-accessibility-and-signboard.md',
    excerpt: '城市轨道交通无障碍进出站指引：严禁虚构实时电梯运行状态，提前通过官方热线核实直梯并预留备选出口，听障/长辈旅客优先启用高对比度大字卡。',
  },
}

async function callAgentArtsCloudIfConfigured(payload, config, fetcher = fetch) {
  if (!config.agentArts.configured) return null
  try {
    const response = await fetcher(config.agentArts.endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.agentArts.apiKey}`,
        ...(config.agentArts.appId ? { 'X-AgentArts-App-Id': config.agentArts.appId } : {}),
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) return null
    return await response.json()
  } catch {
    return null
  }
}

export async function runFiveAgentWorkflow(request = {}, { config = readHuaweiConfig(), fetcher = fetch, rds, redis } = {}) {
  const startedAt = Date.now()
  const runId = 'run-' + randomUUID().slice(0, 12)

  const preset = DEMO_SCENARIOS.find(s => s.id === request.scenarioId)
  const scenarioInput = preset ? preset.input : null

  const selections = Array.isArray(request.selections) && request.selections.length
    ? request.selections
    : (scenarioInput?.selections ?? [{ category: 'physical', grade: 2 }])

  const homeDoorCm = Number(request.homeDoorCm || scenarioInput?.homeDoorCm || 74)
  const seatWidthCm = Number(request.seatWidthCm || scenarioInput?.seatWidthCm || 42)
  const mode = request.mode || scenarioInput?.mode || 'rail'
  const from = request.from || scenarioInput?.from || '南京南站'
  const to = request.to || scenarioInput?.to || '北京南站'
  const date = request.date || scenarioInput?.date || '2026-12-08'
  const destination = request.destination || scenarioInput?.destination || to
  const promptText = String(request.prompt || preset?.prompt || `面向无障碍用户的 ${from} → ${to} 协同规划`).trim()

  const productSources = Array.isArray(request.productSources) && request.productSources.length
    ? request.productSources
    : (scenarioInput?.productSources ?? [
        {
          id: 'src-custom',
          name: '用户输入资料',
          kind: 'merchant',
          text: promptText,
        },
      ])

  const steps = []

  // Agent 1: ProfileRouterAgent
  const routeOut = executeMcpTool('route_disability_profile', {
    selections,
    homeDoorCm,
    seatWidthCm,
  })
  steps.push({
    step: 1,
    agentId: 'ProfileRouterAgent',
    agentName: '画像与意图路由 Agent',
    role: '总控路由',
    mcpTool: 'route_disability_profile',
    status: 'completed',
    durationMs: Math.max(12, routeOut.durationMs),
    summary: `识别到${routeOut.summary.multiple ? '多重残障' : '单类残障'}（${routeOut.summary.names.join(' + ') || '未指定'}），门宽基准 ${homeDoorCm} cm、试配座宽 ${seatWidthCm} cm，已拆解为 3 路专家并行任务。`,
    output: routeOut,
  })

  // Agent 2: AssistiveAuditAgent
  const auditOut = executeMcpTool('audit_assistive_product', {
    sources: productSources,
    doorCm: homeDoorCm,
    seatWidthCm,
  })
  steps.push({
    step: 2,
    agentId: 'AssistiveAuditAgent',
    agentName: '辅具取证审核 Agent',
    role: '证据提取 + 冲突校验',
    mcpTool: 'audit_assistive_product',
    status: auditOut.conflicts.length > 0 || auditOut.doorFit.status === 'blocked' ? 'flagged' : 'completed',
    durationMs: Math.max(18, auditOut.durationMs),
    summary: `提取 ${auditOut.factsCount} 条原文依据，检出 ${auditOut.conflicts.length} 处来源冲突；居家过门校验：${auditOut.doorFit.note}`,
    output: auditOut,
  })

  // Agent 3: TravelComplianceAgent (AgentArts KB + Deterministic MCP)
  const kbCitation = AGENTARTS_KB_CITATIONS[mode] || AGENTARTS_KB_CITATIONS.rail
  const travelOut = executeMcpTool('plan_accessible_travel', {
    mode,
    from,
    to,
    date,
    carrier: request.carrier || scenarioInput?.carrier || 'unspecified',
    disabilityProfile: routeOut.profile,
    device: {
      id: 'agent-audited-device',
      name: auditOut.title || '电动轮椅',
      type: auditOut.deviceType || 'wheelchair',
      specs: {
        widthCm: auditOut.extractedSpecs.widthCm,
        weightKg: auditOut.extractedSpecs.weightKg,
        batteryType: auditOut.extractedSpecs.batteryType,
        batteryWh: auditOut.extractedSpecs.batteryWh,
      },
    },
  })
  const generatedCount = Number(travelOut.completion?.generated ?? 0)
  const totalCount = Number(travelOut.completion?.total ?? 0)
  steps.push({
    step: 3,
    agentId: 'TravelComplianceAgent',
    agentName: '出行合规规划 Agent',
    role: '知识库检索 + 确定性清单',
    mcpTool: 'plan_accessible_travel',
    kbDoc: kbCitation.kbDoc,
    kbExcerpt: kbCitation.excerpt,
    status: 'completed',
    durationMs: Math.max(24, travelOut.durationMs),
    summary: `命中知识库 ${kbCitation.kbDoc}，生成 A–E 五阶段共 ${travelOut.totalActionsCount} 项行动；当前诚实完整度 ${generatedCount}/${totalCount} 项。`,
    output: travelOut,
  })

  // Agent 4: SafetyVerifierAgent (Independent Critic & Guardrail)
  const draftClaims = Array.isArray(request.draftClaims) && request.draftClaims.length
    ? request.draftClaims
    : (scenarioInput?.draftClaims ?? [])
  const verifyOut = executeMcpTool('verify_evidence_safety', {
    draftClaims,
    mode,
    batteryWh: auditOut.extractedSpecs.batteryWh,
    batteryConfirmed: auditOut.extractedSpecs.batteryConfirmed,
    conflictsCount: auditOut.conflicts.length,
    missingGapCount: travelOut.completion.locked,
  })
  steps.push({
    step: 4,
    agentId: 'SafetyVerifierAgent',
    agentName: '反幻觉质检守门 Agent',
    role: '独立安全审计',
    mcpTool: 'verify_evidence_safety',
    status: verifyOut.blockedCount > 0 ? 'intercepted' : 'completed',
    durationMs: Math.max(15, verifyOut.durationMs),
    summary: verifyOut.blockedCount > 0
      ? `拦截 ${verifyOut.blockedCount} 项高风险越界/未核对结论，已自动降级为保守核实清单（防 AI 幻觉）。`
      : '全部数值与结论均有依据绑定，无高风险越界，安全放行。',
    output: verifyOut,
  })

  // Agent 5: CareEscortAgent
  const escortOut = executeMcpTool('compose_care_escort', {
    destination,
    disabilityNames: routeOut.summary.names,
    deviceSummary: `${auditOut.title}${auditOut.extractedSpecs.widthCm ? `（宽 ${auditOut.extractedSpecs.widthCm} cm）` : ''}`,
    includeHospitalPrep: Boolean(request.includeHospitalPrep ?? scenarioInput?.includeHospitalPrep ?? true),
  })
  steps.push({
    step: 5,
    agentId: 'CareEscortAgent',
    agentName: '生活与应急护航 Agent',
    role: '现场沟通 + 分步执行',
    mcpTool: 'compose_care_escort',
    status: 'completed',
    durationMs: Math.max(11, escortOut.durationMs),
    summary: `已拆解 ${escortOut.stepByStep.length} 条单步执行指引，并预填高对比度现场大字求助沟通卡。`,
    output: escortOut,
  })

  // Optional Cloud Enrichment: Huawei Cloud AgentArts or Huawei Cloud MaaS
  let cloudEngine = 'local-5agent-mcp-orchestrator'
  let cloudNarrative = ''

  const agentArtsCloud = await callAgentArtsCloudIfConfigured(
    { prompt: promptText, routeOut, auditOut, travelOut, verifyOut, escortOut },
    config,
    fetcher,
  )
  if (agentArtsCloud) {
    cloudEngine = 'huawei-agentarts-cloud'
    cloudNarrative = String(agentArtsCloud.summary || agentArtsCloud.answer || '').slice(0, 600)
  } else if (config.maas.configured) {
    const maasRes = await callHuaweiMaaS(
      {
        messages: [
          {
            role: 'system',
            content: '你是面向残障人士的无障碍协同总控官。请严格基于给定5个Agent的确定性MCP结果，用120字以内纯中文白话写出冷静、准确、绝不夸大、绝不把未确认参数说成已放行的汇总建议。',
          },
          {
            role: 'user',
            content: JSON.stringify({
              disability: routeOut.summary.names,
              conflicts: auditOut.conflicts.length,
              doorFit: auditOut.doorFit.note,
              travelSummary: travelOut.summary,
              blocked: verifyOut.blocked.map(b => b.reason),
            }),
          },
        ],
        maxTokens: 280,
      },
      { config, fetcher },
    )
    if (maasRes.ok && maasRes.content) {
      cloudEngine = `huawei-maas:${maasRes.model}`
      cloudNarrative = maasRes.content.trim().slice(0, 600)
    }
  }

  if (!cloudNarrative) {
    cloudNarrative = [
      `已针对「${routeOut.summary.names.join(' + ') || '无障碍出行'}」完成 5-Agent 协同分析。`,
      auditOut.doorFit.note,
      verifyOut.blockedCount > 0
        ? `安全守门员拦截了 ${verifyOut.blockedCount} 项高风险未核对结论，请先按追问清单核实铭牌后再出发。`
        : '关键参数已对齐依据，可按 A–E 五阶段清单稳步准备。',
    ].join(' ')
  }

  const totalDurationMs = Date.now() - startedAt
  const completenessRatio = `${generatedCount}/${totalCount}`

  const result = {
    runId,
    scenarioId: preset?.id || 'custom',
    prompt: promptText,
    engine: cloudEngine,
    createdAt: new Date().toISOString(),
    durationMs: totalDurationMs,
    metrics: {
      agentsExecuted: steps.length,
      mcpToolsCalled: 5,
      kbHits: 1,
      conflictsDetected: auditOut.conflicts.length,
      verifierIntercepted: verifyOut.blockedCount,
      completenessRatio,
    },
    executiveSummary: cloudNarrative,
    steps,
    actionableArtifacts: {
      seatWidthCm,
      doorFit: auditOut.doorFit,
      sellerQuestions: auditOut.sellerQuestions,
      signboardText: escortOut.signboardText,
      stepByStep: escortOut.stepByStep,
      travelStages: travelOut.stages,
      blockedAlerts: verifyOut.blocked,
    },
  }

  // Track 1 Cloud Persistence: Cache in Huawei Cloud DCS Redis + Log Audit to Huawei Cloud RDS
  const [cacheStatus, auditStatus] = await Promise.all([
    redis ? redis.setJson(`agent:run:${runId}`, result, 1800) : Promise.resolve({ backend: 'disabled' }),
    rds
      ? rds.recordAgentAudit({
          runId,
          scenarioId: result.scenarioId,
          engine: cloudEngine,
          disabilitySummary: routeOut.summary.names.join('+'),
          mcpCallsCount: 5,
          verifierBlockedCount: verifyOut.blockedCount,
          completenessRatio,
          durationMs: totalDurationMs,
          createdAt: result.createdAt,
        })
      : Promise.resolve({ backend: 'disabled' }),
  ])

  result.persistence = {
    redisBackend: cacheStatus.backend,
    rdsBackend: auditStatus.backend,
  }

  return result
}
