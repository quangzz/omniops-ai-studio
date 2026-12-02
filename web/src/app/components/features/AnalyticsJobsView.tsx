import { useEffect, useState } from 'react';
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Download, FileText, RefreshCw, ShieldAlert, Terminal } from 'lucide-react';
import type { AnalyticsResponse, JobDetailsResponse, JobStatusItem } from '../../types/studio';
import { apiClient, resolveApiUrl } from '../../utils/api-client';
import { Badge } from '../ui/Badge';
import { KpiCard } from '../ui/KpiCard';

/** Màn hình Telemetry đo lường hành vi người dùng, tiết kiệm chi phí LLM & trình duyệt Job Audit Log (jobs/<job_id>/) */
export function AnalyticsJobsView() {
  const [analytics, setAnalytics] = useState<AnalyticsResponse | null>(null);
  const [jobs, setJobs] = useState<JobStatusItem[]>([]);
  const [selectedJob, setSelectedJob] = useState<JobDetailsResponse | null>(null);
  const [logTab, setLogTab] = useState<'log' | 'llm' | 'api' | 'status'>('log');
  const [loading, setLoading] = useState(true);

  async function loadAll() {
    setLoading(true);
    try {
      const [anaRes, jobsRes] = await Promise.all([apiClient.getAnalytics(), apiClient.getJobs()]);
      setAnalytics(anaRes);
      setJobs(jobsRes.jobs || []);
      if (jobsRes.jobs?.[0] && !selectedJob) {
        const detail = await apiClient.getJobDetails(jobsRes.jobs[0].jobId);
        setSelectedJob(detail);
      }
    } catch (err) {
      console.error('[DEBUG][AnalyticsJobsView]', err);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAll();
  }, []);

  async function handleInspectJob(jobId: string) {
    try {
      const detail = await apiClient.getJobDetails(jobId);
      setSelectedJob(detail);
    } catch (err) {
      console.error('[DEBUG][inspectJob]', err);
    }
  }

  return (
    <div className="space-y-5">
      {/* KPI Hiệu năng, Độ tin cậy & Chi phí Hybrid vs Full LLM */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-base font-bold text-white">Đo lường Hành vi User, Tối ưu Chi phí & Job Audit Logs</h2>
          <p className="text-xs text-slate-400">
            Mỗi phiên chạy Multi-Agent được ghi độc lập vào <code className="font-mono text-indigo-300">server/jobs/&lt;job_id&gt;/</code> (status, log, llm_calls, api_calls, result).
          </p>
        </div>
        <button
          type="button"
          onClick={() => void loadAll()}
          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-700 bg-slate-900 px-3.5 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Làm mới số liệu
        </button>
      </div>

      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          label="Tổng phiên Multi-Agent"
          value={analytics?.kpis.totalRuns ?? 0}
          subtext={`LIVE n8n: ${analytics?.kpis.liveN8nRuns ?? 0} · Fallback: ${analytics?.kpis.fallbackRuns ?? 0}`}
          accent="indigo"
        />
        <KpiCard
          label="Độ trễ trung bình"
          value={analytics ? `${(analytics.kpis.avgLatencyMs / 1000).toFixed(2)}s` : '0s'}
          subtext="Gemini 3.1 Flash-Lite + Code Tool"
          accent="emerald"
        />
        <KpiCard
          label="Số lần chặn RBAC (Bảo mật)"
          value={analytics?.kpis.rbacBlocks ?? 0}
          subtext="Ngăn truy cập tài liệu MẬT thành công"
          icon={<ShieldAlert className="h-4 w-4 text-rose-400" />}
          accent="rose"
        />
        <KpiCard
          label="Tiết kiệm chi phí AI (Hybrid)"
          value={`${analytics?.kpis.costSavedPct ?? 92}%`}
          subtext={`Hybrid $${analytics?.kpis.hybridCostUsd ?? 0} vs Full LLM $${analytics?.kpis.fullLlmCostUsd ?? 0}`}
          accent="emerald"
        />
      </div>

      {/* 2 Biểu đồ: Phễu hành vi người dùng & Tần suất gọi 4 Sub-Agents */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
          <h3 className="mb-3 text-sm font-bold text-white">Phễu Hành vi Người dùng (User Activation Funnel)</h3>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics?.funnel || []} layout="vertical" margin={{ left: 10, right: 16 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis type="number" stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                <YAxis type="category" dataKey="step" stroke="#cbd5e1" fontSize={11} width={140} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: 12, fontSize: 12 }}
                />
                <Bar dataKey="count" name="Số lượt thực hiện" fill="#6366f1" radius={[0, 6, 6, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
          <h3 className="mb-3 text-sm font-bold text-white">Tần suất Phân công Từng Sub-Agent</h3>
          <div className="h-52 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={analytics?.agentUsage || []}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1e293b" />
                <XAxis dataKey="agent" stroke="#94a3b8" fontSize={10} />
                <YAxis stroke="#94a3b8" fontSize={11} allowDecimals={false} />
                <Tooltip
                  contentStyle={{ backgroundColor: '#0f172a', border: '1px solid #334155', borderRadius: 12, fontSize: 12 }}
                />
                <Bar dataKey="count" name="Số lần được giao việc" fill="#10b981" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Trình duyệt Job Logging (server/jobs/<job_id>/) */}
      <section className="grid grid-cols-1 gap-5 lg:grid-cols-12">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 lg:col-span-5">
          <div className="mb-3 flex items-center gap-2">
            <FileText className="h-4 w-4 text-indigo-400" />
            <h3 className="text-sm font-bold text-white">Lịch sử Phiên làm việc (Jobs)</h3>
          </div>
          <div className="max-h-96 space-y-2 overflow-y-auto pr-1">
            {jobs.length === 0 ? (
              <p className="py-8 text-center text-xs text-slate-400">Chưa có phiên chạy nào.</p>
            ) : (
              jobs.map((job) => {
                const active = selectedJob?.jobId === job.jobId;
                return (
                  <button
                    key={job.jobId}
                    type="button"
                    onClick={() => void handleInspectJob(job.jobId)}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      active
                        ? 'border-indigo-500 bg-indigo-950/40'
                        : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="truncate font-mono text-xs font-bold text-white">{job.jobId}</span>
                      <Badge tone={job.status === 'SUCCESS' ? 'success' : job.status === 'FAILED' ? 'danger' : 'warning'}>
                        {job.status}
                      </Badge>
                    </div>
                    <p className="mt-1 line-clamp-1 text-xs text-slate-300">{job.prompt}</p>
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-[11px] text-slate-400">
                      <span className="font-mono">{job.mode.toUpperCase()}</span>
                      <span>•</span>
                      <span className="font-mono">role={job.userRole}</span>
                      <span>•</span>
                      <span>{(job.durationMs / 1000).toFixed(2)}s</span>
                      {job.rbacBlocked && <span className="font-semibold text-rose-400">• RBAC BLOCKED</span>}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 lg:col-span-7">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Terminal className="h-4 w-4 text-emerald-400" />
              <h3 className="text-sm font-bold text-white">
                Chi tiết Audit Files {selectedJob ? `(${selectedJob.jobId})` : ''}
              </h3>
            </div>
            {selectedJob?.hasCsv && (
              <a
                href={resolveApiUrl(`/api/jobs/${selectedJob.jobId}/csv`)}
                download
                className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
              >
                <Download className="h-3.5 w-3.5" />
                Tải CSV phiên này
              </a>
            )}
          </div>

          <div className="mb-3 flex gap-1.5">
            {(
              [
                ['log', 'log.txt'],
                ['llm', 'llm_calls.json'],
                ['api', 'api_calls.json'],
                ['status', 'status.json'],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setLogTab(id)}
                className={`rounded-lg px-3 py-1.5 font-mono text-xs font-semibold ${
                  logTab === id ? 'bg-indigo-600 text-white' : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <pre className="h-80 overflow-auto rounded-xl border border-slate-800 bg-slate-950 p-3.5 font-mono text-[11px] leading-relaxed text-emerald-200/90">
            {!selectedJob
              ? 'Chọn một phiên ở cột bên trái để xem nội dung log thực tế lưu trên đĩa.'
              : logTab === 'log'
                ? selectedJob.logText
                : logTab === 'llm'
                  ? JSON.stringify(selectedJob.llmCalls, null, 2)
                  : logTab === 'api'
                    ? JSON.stringify(selectedJob.apiCalls, null, 2)
                    : JSON.stringify(selectedJob.status, null, 2)}
          </pre>
        </div>
      </section>
    </div>
  );
}
