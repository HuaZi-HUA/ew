const API_BASE = "http://127.0.0.1:8000";
const USER_ID_STORAGE_KEY = "healthRecordAgent_userId";
const LAST_DIET_RUN_KEY = "healthRecordAgent_lastDietRunId";

function getUserId() {
    const el = document.getElementById("userId");
    const raw = el ? el.value.trim() : "";
    if (!raw) {
        alert("请填写用户 ID（模拟真实业务中由登录态传入）");
        return null;
    }
    try {
        localStorage.setItem(USER_ID_STORAGE_KEY, raw);
    } catch (_) { /* ignore */ }
    return raw;
}

document.addEventListener("DOMContentLoaded", () => {
    const el = document.getElementById("userId");
    if (!el) return;
    try {
        const saved = localStorage.getItem(USER_ID_STORAGE_KEY);
        if (saved) el.value = saved;
        const lastRun = localStorage.getItem(LAST_DIET_RUN_KEY);
        const rid = document.getElementById("reflectRunId");
        if (lastRun && rid && !rid.value) rid.value = lastRun;
    } catch (_) { /* ignore */ }
});

function renderMealPlan(mp) {
    if (!mp) return "<p>（无 meal_plan）</p>";
    const tips = Array.isArray(mp.tips) ? mp.tips.filter(Boolean).join("；") : "";
    let h = `<p><strong>估算总蛋白</strong>：${mp.total_est_protein_g ?? "—"} g</p><ul style="margin:8px 0;padding-left:20px;">`;
    (mp.items || []).forEach((it) => {
        h += `<li style="margin-bottom:8px;"><strong>${escapeHtml(it.name || "")}</strong> — ${escapeHtml(it.portion || "")}`;
        if (it.est_protein_g != null) h += `（约 <strong>${it.est_protein_g}</strong> g 蛋白）`;
        if (it.why) h += `<br><span style="color:#555;font-size:0.9em;">${escapeHtml(it.why)}</span>`;
        h += "</li>";
    });
    h += "</ul>";
    if (tips) h += `<p style="font-size:0.95em;"><strong>提示</strong>：${escapeHtml(tips)}</p>`;
    return h;
}

function escapeHtml(s) {
    if (!s) return "";
    const div = document.createElement("div");
    div.textContent = s;
    return div.innerHTML;
}

async function recommendDiet() {
    const userId = getUserId();
    if (!userId) return;

    const statusEl = document.getElementById("dietStatus");
    const outEl = document.getElementById("dietResult");
    if (!statusEl || !outEl) return;

    statusEl.textContent = "⏳ 正在调用 Planning + ReAct（可能需多次 LLM，请稍候）…";
    outEl.classList.add("hidden");
    outEl.innerHTML = "";

    const body = {
        user_id: userId,
        context: {
            protein_intake_today_g: Number(document.getElementById("dietProteinToday")?.value || 0),
            target_protein_g: Number(document.getElementById("dietProteinTarget")?.value || 0),
            evening_strength_training: !!document.getElementById("dietEveningTraining")?.checked,
            goal: document.getElementById("dietGoal")?.value || "muscle_gain",
            channels: ["convenience_store", "delivery"],
            preferences: document.getElementById("dietPrefs")?.value?.trim() || "",
            free_notes: document.getElementById("dietNotes")?.value?.trim() || "",
        },
    };

    try {
        const res = await fetch(`${API_BASE}/api/diet/recommend`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(data.detail ? JSON.stringify(data.detail) : `HTTP ${res.status}`);
        }

        const runId = data.run_id;
        try {
            localStorage.setItem(LAST_DIET_RUN_KEY, runId);
        } catch (_) { /* ignore */ }
        const ridInput = document.getElementById("reflectRunId");
        if (ridInput) ridInput.value = runId;

        const planning = data.planning || {};
        const ver = data.schema_version || "1";
        const mode = data.pipeline_mode || "legacy";
        let html = `<p><strong>run_id</strong>：<code>${escapeHtml(runId)}</code> &nbsp; <small>schema=${escapeHtml(String(ver))} / ${escapeHtml(String(mode))}</small></p>`;
        if (data.degraded) {
            html += `<p style="color:#856404;background:#fff3cd;padding:8px;border-radius:4px;"><strong>降级</strong>：部分阶段使用规则/模板兜底，请查看 <code>errors</code>。</p>`;
        }
        if (planning.reasoning) {
            html += `<p><strong>Planning（Nutritionist 摘要）</strong>：${escapeHtml(planning.reasoning)}</p>`;
        }
        const hx = data.habit_extras;
        if (hx && hx.reflect_alignment) {
            html += `<p><strong>Habit · Reflect 对齐</strong>：${escapeHtml(hx.reflect_alignment)}</p>`;
            if (hx.execution_hints && hx.execution_hints.length) {
                html += `<p><strong>执行提示</strong>：${escapeHtml(hx.execution_hints.join("；"))}</p>`;
            }
        }
        html += `<h4 style="margin-top:12px;">推荐方案</h4>${renderMealPlan(data.meal_plan)}`;

        if (data.errors && data.errors.length) {
            html += `<details class="diet-trace"><summary>错误记录（${data.errors.length}）</summary><pre style="white-space:pre-wrap;max-height:200px;overflow:auto;">${escapeHtml(JSON.stringify(data.errors, null, 2))}</pre></details>`;
        }
        if (data.reflect_memory_used) {
            html += `<details class="diet-trace"><summary>已注入的 Reflect 记忆摘要</summary><pre style="white-space:pre-wrap;">${escapeHtml(String(data.reflect_memory_used))}</pre></details>`;
        }
        if (data.react_trace && data.react_trace.length) {
            html += `<details class="diet-trace"><summary>流水线轨迹（${data.react_trace.length} 段）</summary><pre style="white-space:pre-wrap;max-height:280px;overflow:auto;">${escapeHtml(JSON.stringify(data.react_trace, null, 2))}</pre></details>`;
        }

        outEl.innerHTML = html;
        outEl.classList.remove("hidden");
        statusEl.textContent = data.degraded ? "⚠️ 推荐完成（含降级，已写入 diet_runs）" : "✅ 推荐完成（已写入 diet_runs）";
    } catch (e) {
        console.error(e);
        statusEl.textContent = "❌ 请求失败";
        outEl.innerHTML = `<p style="color:#b00;">${escapeHtml(e.message || String(e))}</p>`;
        outEl.classList.remove("hidden");
    }
}

async function submitDietReflect() {
    const userId = getUserId();
    if (!userId) return;

    const runId = document.getElementById("reflectRunId")?.value?.trim();
    if (!runId) {
        alert("请填写 diet_run_id（可先运行推荐）");
        return;
    }

    const followed = !!document.getElementById("reflectFollowed")?.checked;
    let reasonCode = document.getElementById("reflectReasonCode")?.value || null;
    if (reasonCode === "") reasonCode = null;
    const detail = document.getElementById("reflectDetail")?.value?.trim() || null;

    const statusEl = document.getElementById("dietStatus");
    if (statusEl) statusEl.textContent = "⏳ 提交 Reflect…";

    try {
        const res = await fetch(`${API_BASE}/api/diet/reflect`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
                user_id: userId,
                diet_run_id: runId,
                followed,
                reason_code: reasonCode,
                reason_detail: detail,
            }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
            throw new Error(data.detail ? JSON.stringify(data.detail) : `HTTP ${res.status}`);
        }
        if (statusEl) statusEl.textContent = `✅ Reflect 已保存（id=${data.reflect_id}），下次推荐会读取`;
        await loadDietHistory();
    } catch (e) {
        console.error(e);
        if (statusEl) statusEl.textContent = "❌ Reflect 失败：" + (e.message || e);
    }
}

async function loadDietHistory() {
    const userId = getUserId();
    if (!userId) return;

    const pre = document.getElementById("dietHistoryPre");
    if (!pre) return;

    pre.classList.remove("hidden");
    pre.textContent = "加载中…";

    try {
        const [r1, r2] = await Promise.all([
            fetch(`${API_BASE}/api/diet/users/${encodeURIComponent(userId)}/runs?limit=15`).then((r) => r.json()),
            fetch(`${API_BASE}/api/diet/users/${encodeURIComponent(userId)}/reflect_history?limit=15`).then((r) => r.json()),
        ]);
        pre.textContent = JSON.stringify({ diet_runs: r1, reflect: r2 }, null, 2);
    } catch (e) {
        pre.textContent = "加载失败：" + (e.message || e);
    }
}
// 显示多Agent执行状态
function showAgentProgress(agentContainer, agents, statusFunc) {
    agentContainer.innerHTML = "";
    agents.forEach(agent => {
        const li = document.createElement("li");
        const status = typeof statusFunc === "function" ? statusFunc(agent.key) : statusFunc;
        li.textContent = `${agent.label}: ${status}`;
        agentContainer.appendChild(li);
    });
}

// 公共函数：提交任务并轮询状态
async function submitAndPollTask(url, body, agents, resultCard, reportDiv, analysisDiv, progressList, loadingText, doneText, errorText) {
    reportDiv.innerHTML = "";
    analysisDiv.innerText = loadingText;
    progressList.classList.remove("hidden");
    showAgentProgress(progressList, agents, () => "⏳ 执行中...");
    resultCard.classList.add("hidden");

    try {
        const response = await fetch(url, body);
        if (!response.ok) throw new Error(`服务器返回错误状态：${response.status}`);

        const data = await response.json();
        const taskId = data.task_id;

        let taskStatus = await fetch(`${API_BASE}/api/health/task_status/${taskId}`).then(r => r.json());
        while (taskStatus.state !== "completed") {
            showAgentProgress(progressList, agents, agentKey => taskStatus.agents?.[agentKey] ?? "⏳ 执行中...");
            await new Promise(res => setTimeout(res, 1000));
            taskStatus = await fetch(`${API_BASE}/api/health/task_status/${taskId}`).then(r => r.json());
        }
        // 任务完成后刷新一次 agent 状态，保证 ReportAgent 也显示 completed
        showAgentProgress(progressList, agents, agentKey => taskStatus.agents?.[agentKey] ?? "⏳ 执行中...");
        // 显示最终报告
        const summary = taskStatus.report?.report?.summary || "<p>❌ 未返回报告内容</p>";
        reportDiv.innerHTML = typeof summary === "string" ? summary : JSON.stringify(summary, null, 2);
        analysisDiv.innerText = doneText;
        resultCard.classList.remove("hidden");

    } catch (error) {
        const errorMessage = error?.message || JSON.stringify(error);
        console.error("任务提交或轮询出错:", errorMessage);
        reportDiv.innerHTML = `<p>❌ ${errorText}: ${errorMessage}</p>`;
        analysisDiv.innerText = `❌ ${errorText}`;
        progressList.innerHTML = "";
    }
}

// 文本报告分析
async function analyze() {
    const userId = getUserId();
    if (!userId) return;

    const reportText = document.getElementById("reportText").value;
    if (!reportText) {
        alert("请输入体检报告内容");
        return;
    }

    const resultCard = document.getElementById("resultCard");
    const reportDiv = document.getElementById("report");
    const analysisDiv = document.getElementById("analysis");
    const progressList = document.getElementById("progressList");

    const agents = [
        { key: "PlannerAgent", label: "PlannerAgent 规划分析" },
        { key: "HealthIndicatorAgent", label: "HealthIndicatorAgent 指标分析" },
        { key: "RiskAssessmentAgent", label: "RiskAssessmentAgent 风险评估" },
        { key: "AdviceAgent", label: "AdviceAgent 建议生成" },
        { key: "ReportAgent", label: "ReportAgent 报告生成" }
    ];

    await submitAndPollTask(
        `${API_BASE}/api/health/analysis`,
        {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ report_text: reportText, user_id: userId })
        },
        agents,
        resultCard,
        reportDiv,
        analysisDiv,
        progressList,
        "⏳ 正在分析文本报告，请稍候...",
        "✅ 文本分析完成",
        "报告生成失败"
    );
}

// PDF报告分析
async function uploadPDF() {
    const userId = getUserId();
    if (!userId) return;

    const fileInput = document.getElementById("pdfFile");
    const file = fileInput.files[0];
    if (!file) {
        alert("请选择PDF文件");
        return;
    }

    const formData = new FormData();
    formData.append("user_id", userId);
    formData.append("file", file);

    const resultCard = document.getElementById("resultCard");
    const reportDiv = document.getElementById("report");
    const analysisDiv = document.getElementById("analysis");
    const progressList = document.getElementById("progressList");

    const agents = [
        { key: "PlannerAgent", label: "PlannerAgent 规划分析" },
        { key: "HealthIndicatorAgent", label: "HealthIndicatorAgent 指标分析" },
        { key: "RiskAssessmentAgent", label: "RiskAssessmentAgent 风险评估" },
        { key: "AdviceAgent", label: "AdviceAgent 建议生成" },
        { key: "ReportAgent", label: "ReportAgent 报告生成" }
    ];

    await submitAndPollTask(
        `${API_BASE}/api/health/analysis/pdf`,
        { method: "POST", body: formData },
        agents,
        resultCard,
        reportDiv,
        analysisDiv,
        progressList,
        "⏳ 正在分析 PDF 报告，请稍候...",
        "✅ PDF分析完成",
        "上传失败"
    );
}

// 绑定按钮事件
document.getElementById("analyzeBtn")?.addEventListener("click", analyze);
document.getElementById("uploadBtn")?.addEventListener("click", uploadPDF);