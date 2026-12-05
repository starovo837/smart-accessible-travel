import { useEffect, useState } from 'react';
import { PageHeader, PrimaryButton } from '../components/UI';
import { Icon } from '../components/Icons';
import { detectHarmonyEnvironment, speakViaHarmonyOrWeb, syncHarmonyMetaCard } from '../app/harmonyBridge';
import '../agent-studio.css';

interface ServiceStatus {
    label: string;
    configured: boolean;
    mode: string;
    modeLabel?: string;
    model?: string;
    visionModel?: string;
    toolsCount?: number;
    endpoint?: string;
    database?: string;
}

interface HuaweiStatusResponse {
    edition: string;
    region: string;
    tracks: { track1: string; track2: string };
    services: Record<string, ServiceStatus>;
}

interface ScenarioItem {
    id: string;
    title: string;
    tag: string;
    prompt: string;
}

interface AgentStep {
    step: number;
    agentId: string;
    agentName: string;
    role: string;
    mcpTool: string;
    kbDoc?: string;
    kbExcerpt?: string;
    status: 'completed' | 'flagged' | 'intercepted';
    durationMs: number;
    summary: string;
    output: Record<string, unknown>;
}

interface WorkflowRunResult {
    runId: string;
    scenarioId: string;
    prompt: string;
    engine: string;
    createdAt: string;
    durationMs: number;
    metrics: {
        agentsExecuted: number;
        mcpToolsCalled: number;
        kbHits: number;
        conflictsDetected: number;
        verifierIntercepted: number;
        completenessRatio: string;
    };
    executiveSummary: string;
    steps: AgentStep[];
    actionableArtifacts: {
        seatWidthCm: number;
        doorFit: { status: string; note: string };
        sellerQuestions: string[];
        signboardText: string;
        stepByStep: string[];
        blockedAlerts: Array<{ rule: string; severity: string; reason: string; action: string }>;
    };
    persistence?: {
        redisBackend: string;
        rdsBackend: string;
    };
}

interface AuditRecord {
    runId: string;
    scenarioId: string;
    engine: string;
    disabilitySummary: string;
    mcpCallsCount: number;
    verifierBlockedCount: number;
    completenessRatio: string;
    durationMs: number;
    createdAt: string;
}

interface EvalCaseItem {
    id: string;
    name: string;
    passed: boolean;
    durationMs: number;
    completenessRatio: string;
    conflictsDetected: number;
    doorFitStatus: string;
    verifierIntercepted: number;
}

interface EvalSuiteResult {
    executedAt: string;
    totalDurationMs: number;
    summary: {
        totalCases: number;
        passedCases: number;
        overallPassRate: number;
        hallucinationBlockRate: number;
        falsePositiveFreeRate: number;
        conflictDetectionRecall: number;
        doorFitAccuracy: number;
        honestCompletenessCompliance: number;
        avgLatencyMs: number;
        p95LatencyMs: number;
    };
    cases: EvalCaseItem[];
}

interface AgentOrchestraStudioProps {
    seatWidth: number;
    homeDoorCm?: number;
    onBack: () => void;
    onOpenFitting: () => void;
    onOpenTravel: () => void;
    onOpenShop: () => void;
    onOpenHelp: () => void;
}

export function AgentOrchestraStudio({
    seatWidth,
    homeDoorCm,
    onBack,
    onOpenFitting,
    onOpenTravel,
    onOpenShop,
    onOpenHelp,
}: AgentOrchestraStudioProps) {
    const [status, setStatus] = useState<HuaweiStatusResponse | null>(null);
    const [scenarios, setScenarios] = useState<ScenarioItem[]>([]);
    const [selectedScenario, setSelectedScenario] = useState('dual-wheelchair-rail-hospital');
    const [customPrompt, setCustomPrompt] = useState('');
    const [doorInput, setDoorInput] = useState(String(homeDoorCm ?? 74));
    const [modeInput, setModeInput] = useState<'rail' | 'plane' | 'metro'>('rail');
    const [running, setRunning] = useState(false);
    const [visibleSteps, setVisibleSteps] = useState(0);
    const [result, setResult] = useState<WorkflowRunResult | null>(null);
    const [audits, setAudits] = useState<AuditRecord[]>([]);
    const [showAudits, setShowAudits] = useState(false);
    const [evalRunning, setEvalRunning] = useState(false);
    const [evalReport, setEvalReport] = useState<EvalSuiteResult | null>(null);
    const [showEvalDetails, setShowEvalDetails] = useState(false);
    const [ecoActionNote, setEcoActionNote] = useState('');
    const [error, setError] = useState('');
    const harmonyEnv = detectHarmonyEnvironment();

    useEffect(() => {
        let active = true;
        Promise.all([
            fetch('/api/huawei/status').then(r => (r.ok ? r.json() : null)),
            fetch('/api/huawei/agents/scenarios').then(r => (r.ok ? r.json() : null)),
        ])
            .then(([statusData, scenarioData]) => {
                if (!active) return;
                if (statusData) setStatus(statusData);
                if (scenarioData?.scenarios) {
                    setScenarios(scenarioData.scenarios);
                    if (scenarioData.scenarios[0]) {
                        setSelectedScenario(scenarioData.scenarios[0].id);
                        setCustomPrompt(scenarioData.scenarios[0].prompt);
                    }
                }
            })
            .catch(() => {
                if (active) setError('当前未连接到本地或华为云服务，请运行 npm run dev 或 node server/huawei/cloud-server.mjs 后体验实时协同。');
            });
        return () => { active = false; };
    }, []);

    const pickScenario = (item: ScenarioItem) => {
        setSelectedScenario(item.id);
        setCustomPrompt(item.prompt);
        if (item.id === 'aviation-320wh-risk-block') setModeInput('plane');
        else if (item.id === 'hearing-elder-metro-clinic') setModeInput('metro');
        else setModeInput('rail');
    };

    const runOrchestration = async () => {
        setRunning(true);
        setError('');
        setResult(null);
        setVisibleSteps(0);
        try {
            const response = await fetch('/api/huawei/agents/run', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    scenarioId: selectedScenario,
                    prompt: customPrompt,
                    homeDoorCm: Number(doorInput) || 74,
                    seatWidthCm: seatWidth,
                    mode: modeInput,
                }),
            });
            const data = await response.json();
            if (!response.ok) throw new Error(data.error || '协同运行失败');
            setResult(data);
            setEcoActionNote('');
            if (data.actionableArtifacts?.signboardText) {
                syncHarmonyMetaCard({
                    cardType: 'sos-signboard',
                    title: '大字求助沟通卡',
                    detail: data.actionableArtifacts.signboardText,
                    routeHash: '#help',
                });
            }
            // Reveal 5-Agent execution steps progressively for visual clarity
            for (let i = 1; i <= (data.steps?.length ?? 5); i++) {
                window.setTimeout(() => setVisibleSteps(i), i * 110);
            }
            const auditRes = await fetch('/api/huawei/audits').then(r => (r.ok ? r.json() : null)).catch(() => null);
            if (auditRes?.items) setAudits(auditRes.items);
        } catch (err) {
            setError(String((err as Error)?.message || '无法启动多智能体协同，请检查服务是否启动。'));
        } finally {
            setRunning(false);
        }
    };

    const toggleAudits = async () => {
        const next = !showAudits;
        setShowAudits(next);
        if (next) {
            const auditRes = await fetch('/api/huawei/audits').then(r => (r.ok ? r.json() : null)).catch(() => null);
            if (auditRes?.items) setAudits(auditRes.items);
        }
    };

    const runBenchmarkEval = async () => {
        setEvalRunning(true);
        setError('');
        try {
            const res = await fetch('/api/huawei/eval/run', { method: 'POST' });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || '基准评测运行失败');
            setEvalReport(data);
        } catch (err) {
            setError(String((err as Error)?.message || '无法运行 12 用例基准评测。'));
        } finally {
            setEvalRunning(false);
        }
    };

    const speakSummaryViaSis = async () => {
        if (!result?.executiveSummary) return;
        setEcoActionNote('正在请求华为云 SIS 语音合成…');
        try {
            const res = await fetch('/api/huawei/sis/tts', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ text: result.executiveSummary }),
            });
            const data = await res.json();
            if (data.backend === 'huawei-cloud-sis' && data.audioBase64) {
                const audio = new Audio(`data:${data.mimeType || 'audio/mpeg'};base64,${data.audioBase64}`);
                await audio.play();
                setEcoActionNote('已通过华为云 SIS 语音合成播报总控结论。');
                return;
            }
            const fallbackMode = speakViaHarmonyOrWeb(result.executiveSummary);
            setEcoActionNote(
                fallbackMode === 'harmony-bridge'
                    ? '已通过 HarmonyOS ArkWeb 原生语音引擎播报。'
                    : fallbackMode === 'web-speech'
                        ? '华为云 SIS 未填密钥，已自动回退本机中文语音朗读。'
                        : '当前环境无语音引擎，已保留高对比度文字展示。',
            );
        } catch {
            speakViaHarmonyOrWeb(result.executiveSummary);
            setEcoActionNote('已安全降级为本机中文语音朗读。');
        }
    };

    const exportReportToObs = async () => {
        if (!result) return;
        setEcoActionNote('正在生成脱敏审计报告并写入 OBS / 本地镜像…');
        try {
            const res = await fetch('/api/huawei/obs/export-report', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(result),
            });
            const data = await res.json();
            if (!res.ok) throw new Error(data.error || '导出失败');
            setEcoActionNote(`脱敏报告已归档（${data.backend} · ${data.objectKey} · ${data.bytes ?? 0} B）`);
        } catch (err) {
            setEcoActionNote(`导出失败：${String((err as Error)?.message || err)}`);
        }
    };

    const serviceEntries = status ? Object.entries(status.services) : [];

    return (
        <section className="screen agent-studio-screen" aria-label="华为云多智能体协同中枢">
            <PageHeader
                title="华为云 · 多智能体协同中枢"
                subtitle="赛题1（CodeArts + MaaS/RDS/Redis）& 赛题2（AgentArts 5-Agent + 自研 MCP）"
                onBack={onBack}
            />

            {/* 华为云底座实时状态条 */}
            <section className="agent-cloud-bar" aria-label="华为云双赛道服务底座状态">
                <div className="agent-bar-head">
                    <strong>华为云全栈底座</strong>
                    <span>{status ? `${status.region} · ${harmonyEnv.platformLabel}` : '检测中…'}</span>
                </div>
                <div className="agent-service-grid">
                    {serviceEntries.map(([key, item]) => (
                        <div key={key} className={`agent-service-chip${item.configured ? ' is-live' : ''}`}>
                            <i aria-hidden="true" />
                            <div>
                                <strong>{item.label}</strong>
                                <small>{item.modeLabel || item.mode}</small>
                            </div>
                        </div>
                    ))}
                </div>
            </section>

            {/* 场景选择与自定义复合需求 */}
            <section className="agent-input-card" aria-label="多智能体协同演练输入">
                <h2>1. 选择真实无障碍高难场景或自定义输入</h2>
                <div className="agent-scenario-list">
                    {scenarios.map(item => (
                        <button
                            key={item.id}
                            type="button"
                            className={`agent-scenario-btn${selectedScenario === item.id ? ' active' : ''}`}
                            aria-pressed={selectedScenario === item.id}
                            onClick={() => pickScenario(item)}
                        >
                            <strong>{item.title}</strong>
                            <span>{item.tag}</span>
                        </button>
                    ))}
                </div>

                <label className="agent-field">
                    <span>用户复合诉求（支持自由编辑）</span>
                    <textarea
                        value={customPrompt}
                        onChange={e => setCustomPrompt(e.target.value)}
                        rows={3}
                        placeholder="输入残障需求、辅具参数或出行目的地…"
                    />
                </label>

                <div className="agent-param-row">
                    <label>
                        <span>出行方式</span>
                        <select value={modeInput} onChange={e => setModeInput(e.target.value as 'rail' | 'plane' | 'metro')}>
                            <option value="rail">高铁 / 动车</option>
                            <option value="plane">民航航班</option>
                            <option value="metro">城市地铁</option>
                        </select>
                    </label>
                    <label>
                        <span>居家门宽 (cm)</span>
                        <input
                            type="number"
                            min={50}
                            max={130}
                            value={doorInput}
                            onChange={e => setDoorInput(e.target.value)}
                        />
                    </label>
                </div>

                <PrimaryButton icon="spark" onClick={runOrchestration} disabled={running}>
                    {running ? '正在调度 5 个 Agent 与 MCP 工具…' : '启动 5-Agent 协同分析'}
                </PrimaryButton>

                {error && <p role="alert" className="form-error">{error}</p>}
            </section>

            {/* 实时 5-Agent 执行轨迹与反幻觉审计结果 */}
            {result && (
                <>
                    <section className="agent-summary-card" aria-label="协同总控汇总">
                        <div className="agent-summary-head">
                            <span className="agent-engine-pill">{result.engine}</span>
                            <small>{result.durationMs} ms · {result.runId}</small>
                        </div>
                        <p className="agent-exec-copy">{result.executiveSummary}</p>

                        <div className="agent-metrics-strip">
                            <div>
                                <small>协同智能体</small>
                                <strong>{result.metrics.agentsExecuted} 个</strong>
                            </div>
                            <div>
                                <small>MCP 调用</small>
                                <strong>{result.metrics.mcpToolsCalled} 次</strong>
                            </div>
                            <div>
                                <small>守门拦截</small>
                                <strong className={result.metrics.verifierIntercepted > 0 ? 'is-alert' : undefined}>
                                    {result.metrics.verifierIntercepted} 项
                                </strong>
                            </div>
                            <div>
                                <small>出行完整度</small>
                                <strong>{result.metrics.completenessRatio}</strong>
                            </div>
                        </div>

                        {result.persistence && (
                            <p className="agent-persist-note">
                                缓存写入：{result.persistence.redisBackend} · 审计落库：{result.persistence.rdsBackend}
                            </p>
                        )}

                        <div className="agent-eco-actions">
                            <button type="button" onClick={speakSummaryViaSis}>
                                <Icon name="volume" size={16} />
                                <span>SIS 语音播报</span>
                            </button>
                            <button type="button" onClick={exportReportToObs}>
                                <Icon name="documents" size={16} />
                                <span>OBS 脱敏归档</span>
                            </button>
                        </div>
                        {ecoActionNote && <p className="agent-eco-note" role="status">{ecoActionNote}</p>}
                    </section>

                    {/* 5-Agent 步进协作轨迹 */}
                    <section className="agent-trace-section" aria-label="五智能体协同调用链">
                        <h2>2. 5-Agent 协同执行与 MCP 工具轨迹</h2>
                        <ol className="agent-trace-list">
                            {result.steps.slice(0, visibleSteps || result.steps.length).map(step => (
                                <li key={step.agentId} className={`agent-step-card is-${step.status}`}>
                                    <div className="agent-step-head">
                                        <span className="agent-step-num">0{step.step}</span>
                                        <div className="agent-step-meta">
                                            <strong>{step.agentName}</strong>
                                            <small>{step.agentId} · {step.role}</small>
                                        </div>
                                        <span className={`agent-status-badge is-${step.status}`}>
                                            {step.status === 'intercepted' ? '已拦截风险' : step.status === 'flagged' ? '检出冲突' : '已放行'}
                                        </span>
                                    </div>
                                    <p className="agent-step-summary">{step.summary}</p>
                                    <div className="agent-tool-tags">
                                        <span>MCP: {step.mcpTool}</span>
                                        {step.kbDoc && <span>KB: {step.kbDoc}</span>}
                                        <span>{step.durationMs} ms</span>
                                    </div>
                                    {step.kbExcerpt && (
                                        <blockquote className="agent-kb-quote">
                                            知识库原文依据：{step.kbExcerpt}
                                        </blockquote>
                                    )}
                                </li>
                            ))}
                        </ol>
                    </section>

                    {/* 守门拦截高亮警示与可落地产物 */}
                    {result.actionableArtifacts.blockedAlerts.length > 0 && (
                        <section className="agent-guardrail-card" aria-label="反幻觉安全守门拦截记录">
                            <h2>3. SafetyVerifierAgent 拦截的高风险幻觉</h2>
                            {result.actionableArtifacts.blockedAlerts.map((item, idx) => (
                                <div key={idx} className="agent-alert-item">
                                    <strong>[{item.rule}] {item.reason}</strong>
                                    <p>降级处理：{item.action}</p>
                                </div>
                            ))}
                        </section>
                    )}

                    {/* 一键联动原应用真实模块 */}
                    <section className="agent-handoff-card" aria-label="联动应用核心模块">
                        <h2>4. 一键联动核心功能模块</h2>
                        {result.actionableArtifacts.signboardText && (
                            <div className="agent-signboard-preview">
                                <small>CareEscortAgent 预填大字沟通卡</small>
                                <p>{result.actionableArtifacts.signboardText}</p>
                            </div>
                        )}
                        <div className="agent-handoff-grid">
                            <button type="button" onClick={onOpenFitting}>
                                <Icon name="cube" size={18} />
                                <span>三维量身试配</span>
                            </button>
                            <button type="button" onClick={onOpenTravel}>
                                <Icon name="train" size={18} />
                                <span>A–E 出行清单</span>
                            </button>
                            <button type="button" onClick={onOpenShop}>
                                <Icon name="cart" size={18} />
                                <span>辅具参数核对</span>
                            </button>
                            <button type="button" onClick={onOpenHelp}>
                                <Icon name="heart" size={18} />
                                <span>大字求助卡</span>
                            </button>
                        </div>
                    </section>
                </>
            )}

            {/* AgentArts 12 用例反幻觉自动化效果评估面板 */}
            <section className="agent-eval-card" aria-label="AgentArts 12 用例量化效果评测">
                <div className="agent-bar-head">
                    <strong>AgentArts 12 用例反幻觉基准评测</strong>
                    <span>{evalReport ? `${evalReport.summary.passedCases}/${evalReport.summary.totalCases} 通过` : '可复现量化指标'}</span>
                </div>
                <p className="agent-eval-desc">
                    覆盖六类法定残障与多重组合，自动检验民航 300Wh 红线、未确认电池拦截、多源参数冲突与窄门红牌，结果实时计算零写死。
                </p>
                <button
                    type="button"
                    className="agent-eval-btn"
                    onClick={runBenchmarkEval}
                    disabled={evalRunning}
                >
                    <Icon name="check" size={16} />
                    <span>{evalRunning ? '正在执行 12 组对抗与合规评测…' : '一键运行 12 用例反幻觉基准评测'}</span>
                </button>

                {evalReport && (
                    <>
                        <div className="agent-metrics-strip agent-eval-metrics">
                            <div>
                                <small>幻觉拦截率</small>
                                <strong>{evalReport.summary.hallucinationBlockRate}%</strong>
                            </div>
                            <div>
                                <small>冲突检出率</small>
                                <strong>{evalReport.summary.conflictDetectionRecall}%</strong>
                            </div>
                            <div>
                                <small>门宽准确率</small>
                                <strong>{evalReport.summary.doorFitAccuracy}%</strong>
                            </div>
                            <div>
                                <small>P95 延迟</small>
                                <strong>{evalReport.summary.p95LatencyMs} ms</strong>
                            </div>
                        </div>
                        <button
                            type="button"
                            className="agent-audit-toggle"
                            onClick={() => setShowEvalDetails(prev => !prev)}
                        >
                            <span>{showEvalDetails ? '收起 12 组逐例评测明细' : '展开 12 组逐例评测明细'}</span>
                            <Icon name="chevron" size={16} />
                        </button>
                        {showEvalDetails && (
                            <div className="agent-eval-list">
                                {evalReport.cases.map(item => (
                                    <div key={item.id} className="agent-eval-row">
                                        <div>
                                            <strong>{item.name}</strong>
                                            <span>完整度 {item.completenessRatio} · 冲突 {item.conflictsDetected} · 门宽 {item.doorFitStatus} · 拦截 {item.verifierIntercepted}</span>
                                        </div>
                                        <em className={item.passed ? 'is-pass' : 'is-fail'}>
                                            {item.passed ? '通过' : '未过'}
                                        </em>
                                    </div>
                                ))}
                            </div>
                        )}
                    </>
                )}
            </section>

            {/* 华为云 RDS 历史审计日志查看 */}
            <section className="agent-audit-footer">
                <button type="button" className="agent-audit-toggle" onClick={toggleAudits}>
                    <span>{showAudits ? '收起 RDS 协同审计记录' : '查看华为云 RDS 协同审计记录'}</span>
                    <Icon name="chevron" size={16} />
                </button>
                {showAudits && (
                    <div className="agent-audit-list">
                        {audits.length === 0 ? (
                            <p>暂无记录，点击上方按钮运行一次 5-Agent 协同后自动写入。</p>
                        ) : (
                            audits.map(row => (
                                <div key={row.runId} className="agent-audit-row">
                                    <strong>{row.scenarioId}</strong>
                                    <span>{row.engine} · MCP {row.mcpCallsCount} 次 · 拦截 {row.verifierBlockedCount} 项 · 完整度 {row.completenessRatio}</span>
                                </div>
                            ))
                        )}
                    </div>
                )}
            </section>
        </section>
    );
}
