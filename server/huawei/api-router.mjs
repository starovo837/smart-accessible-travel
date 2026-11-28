/**
 * Huawei ICT Dual-Track HTTP Router
 * Exposes:
 *  - GET  /api/huawei/status           (Live MaaS / AgentArts / RDS / Redis / MCP telemetry)
 *  - GET  /api/huawei/agents/scenarios (Curated competition scenarios)
 *  - POST /api/huawei/agents/run       (Execute 5-Agent + MCP workflow with Redis/RDS persistence)
 *  - GET  /api/huawei/audits           (Recent multi-agent audit logs from Huawei RDS / mirror)
 *  - GET/POST /mcp                     (Standard MCP Streamable HTTP endpoint for AgentArts)
 */
import { handleMcpHttp } from '../../mcp-server/index.mjs'
import { publicHuaweiStatus, readHuaweiConfig } from './config.mjs'
import { createHuaweiRdsStore } from './rds-store.mjs'
import { createHuaweiRedisCache } from './redis-cache.mjs'
import { DEMO_SCENARIOS, runFiveAgentWorkflow } from './agent-orchestrator.mjs'

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  })
  res.end(JSON.stringify(data))
}

async function readJsonBody(req) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > 2 * 1024 * 1024) throw Object.assign(new Error('请求体过大'), { status: 413 })
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim()
  if (!raw) return {}
  return JSON.parse(raw)
}

export function createHuaweiApiHandler({ config = readHuaweiConfig(), fetcher = fetch } = {}) {
  const rds = createHuaweiRdsStore(config)
  const redis = createHuaweiRedisCache(config)

  return async function handleHuaweiApi(req, res) {
    const pathname = (req.url ?? '').split('?')[0]

    if (pathname === '/mcp') {
      return handleMcpHttp(req, res)
    }

    if (!pathname.startsWith('/api/huawei/')) return false

    try {
      if (pathname === '/api/huawei/status' && req.method === 'GET') {
        const rdsStats = rds.stats()
        const redisStats = redis.stats()
        sendJson(
          res,
          200,
          publicHuaweiStatus(config, {
            rdsMode: rdsStats.mode,
            redisMode: redisStats.mode,
          }),
        )
        return true
      }

      if (pathname === '/api/huawei/agents/scenarios' && req.method === 'GET') {
        sendJson(res, 200, {
          scenarios: DEMO_SCENARIOS.map(({ id, title, tag, prompt }) => ({ id, title, tag, prompt })),
        })
        return true
      }

      if (pathname === '/api/huawei/agents/run' && req.method === 'POST') {
        const payload = await readJsonBody(req)
        const result = await runFiveAgentWorkflow(payload, { config, fetcher, rds, redis })
        sendJson(res, 200, result)
        return true
      }

      if (pathname === '/api/huawei/audits' && req.method === 'GET') {
        const audits = await rds.listRecentAudits(12)
        sendJson(res, 200, audits)
        return true
      }

      sendJson(res, 404, { error: '未找到对应的华为云适配接口。' })
      return true
    } catch (error) {
      sendJson(res, error?.status ?? 400, {
        error: String(error?.message || '请求处理失败'),
      })
      return true
    }
  }
}

export const handleHuaweiApi = createHuaweiApiHandler()
