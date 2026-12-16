import { useEffect, useRef, useState } from 'react';
import Chart from 'chart.js/auto';
import { Download, Printer, Search, RefreshCw } from 'lucide-react';
import { apiRequest, downloadAuthenticatedCsv } from '../api';
import type { AnalyticsPayload } from '../types';

interface AnalyticsReportsViewProps {
  token: string;
}

export function AnalyticsReportsView({ token }: AnalyticsReportsViewProps) {
  const [data, setData] = useState<AnalyticsPayload | null>(null);
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [density, setDensity] = useState('');
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const hourlyCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const dailyCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const categoryCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const roadCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const chartsRef = useRef<Chart[]>([]);

  async function loadAnalytics() {
    setLoading(true);
    try {
      const qs = new URLSearchParams();
      if (fromDate) qs.set('from', fromDate);
      if (toDate) qs.set('to', toDate);
      if (density) qs.set('density', density);
      if (search.trim()) qs.set('search', search.trim());

      const payload = await apiRequest<AnalyticsPayload>(
        `/api/analytics?${qs.toString()}`,
        { token }
      );
      setData(payload);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadAnalytics();
  }, [token, fromDate, toDate, density]);

  useEffect(() => {
    chartsRef.current.forEach((c) => c.destroy());
    chartsRef.current = [];
    if (!data) return;

    const textColor = '#94A3B8';
    const gridColor = 'rgba(51, 65, 85, 0.45)';

    if (hourlyCanvasRef.current) {
      chartsRef.current.push(
        new Chart(hourlyCanvasRef.current, {
          type: 'bar',
          data: {
            labels: data.hourly.length > 0 ? data.hourly.map((h) => h.hour_bucket) : ['No Runs'],
            datasets: [
              {
                label: 'Recorded Vehicles / Hour',
                data: data.hourly.length > 0 ? data.hourly.map((h) => h.vehicle_count) : [0],
                backgroundColor: '#06B6D4',
                borderRadius: 6,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { labels: { color: textColor } } },
            scales: {
              x: { ticks: { color: textColor }, grid: { color: gridColor } },
              y: { beginAtZero: true, ticks: { color: textColor }, grid: { color: gridColor } },
            },
          },
        })
      );
    }

    if (dailyCanvasRef.current) {
      chartsRef.current.push(
        new Chart(dailyCanvasRef.current, {
          type: 'line',
          data: {
            labels: data.daily.length > 0 ? data.daily.map((d) => d.day_bucket) : ['No Runs'],
            datasets: [
              {
                label: 'Daily Detected Vehicles',
                data: data.daily.length > 0 ? data.daily.map((d) => d.vehicle_count) : [0],
                borderColor: '#3B82F6',
                backgroundColor: 'rgba(59, 130, 246, 0.18)',
                fill: true,
                tension: 0.3,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { labels: { color: textColor } } },
            scales: {
              x: { ticks: { color: textColor }, grid: { color: gridColor } },
              y: { beginAtZero: true, ticks: { color: textColor }, grid: { color: gridColor } },
            },
          },
        })
      );
    }

    if (categoryCanvasRef.current) {
      const cat = data.categoryTotals;
      const hasAny = cat.cars + cat.motorcycles + cat.buses + cat.trucks > 0;
      chartsRef.current.push(
        new Chart(categoryCanvasRef.current, {
          type: 'doughnut',
          data: {
            labels: ['Cars', 'Motorcycles', 'Buses', 'Trucks'],
            datasets: [
              {
                data: hasAny ? [cat.cars, cat.motorcycles, cat.buses, cat.trucks] : [0, 0, 0, 0],
                backgroundColor: ['#06B6D4', '#10B981', '#F59E0B', '#EF4444'],
                borderColor: '#0E1525',
                borderWidth: 2,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: {
              legend: { position: 'bottom', labels: { color: textColor, padding: 14 } },
            },
          },
        })
      );
    }

    if (roadCanvasRef.current) {
      chartsRef.current.push(
        new Chart(roadCanvasRef.current, {
          type: 'bar',
          data: {
            labels: data.roadDensity.map((r) => r.name.split(' ').slice(0, 2).join(' ')),
            datasets: [
              {
                label: 'Corridor Vehicle Count',
                data: data.roadDensity.map((r) => r.current_vehicle_count),
                backgroundColor: data.roadDensity.map((r) =>
                  r.density_level === 'HIGH'
                    ? '#DC2626'
                    : r.density_level === 'MEDIUM'
                      ? '#D97706'
                      : '#16A34A'
                ),
                borderRadius: 6,
              },
            ],
          },
          options: {
            responsive: true,
            maintainAspectRatio: false,
            plugins: { legend: { labels: { color: textColor } } },
            scales: {
              x: { ticks: { color: textColor }, grid: { color: gridColor } },
              y: { beginAtZero: true, ticks: { color: textColor }, grid: { color: gridColor } },
            },
          },
        })
      );
    }

    return () => {
      chartsRef.current.forEach((c) => c.destroy());
      chartsRef.current = [];
    };
  }, [data]);

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-white">
            Traffic Analytics & Database Reports
          </h1>
          <p className="text-sm text-slate-400 mt-1">
            All charts and exportable reports reflect recorded SQLite detection, signal, and emergency event records.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 no-print shrink-0">
          <button
            type="button"
            onClick={() =>
              void downloadAuthenticatedCsv(
                '/api/reports/export?type=detections',
                'vehicle_detection_report.csv',
                token
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-cyan-500 hover:bg-cyan-400 text-slate-950 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Export Detections CSV
          </button>
          <button
            type="button"
            onClick={() =>
              void downloadAuthenticatedCsv(
                '/api/reports/export?type=signals',
                'signal_activity_report.csv',
                token
              )
            }
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E1525] hover:bg-slate-800 border border-slate-800 text-slate-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Download className="h-3.5 w-3.5" />
            Signals CSV
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-[#0E1525] hover:bg-slate-800 border border-slate-800 text-slate-200 text-xs font-semibold cursor-pointer whitespace-nowrap"
          >
            <Printer className="h-3.5 w-3.5" />
            Print Report
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="p-4 rounded-xl bg-[#0E1525] border border-slate-800/80 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3 no-print">
        <div className="relative lg:col-span-2">
          <Search className="h-4 w-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by video filename or location..."
            className="w-full pl-9 pr-3 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white"
          />
        </div>
        <input
          type="date"
          aria-label="From date"
          value={fromDate}
          onChange={(e) => setFromDate(e.target.value)}
          className="px-3 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white"
        />
        <input
          type="date"
          aria-label="To date"
          value={toDate}
          onChange={(e) => setToDate(e.target.value)}
          className="px-3 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white"
        />
        <div className="flex items-center gap-2">
          <select
            aria-label="Filter by density level"
            value={density}
            onChange={(e) => setDensity(e.target.value)}
            className="flex-1 px-3 py-2 rounded-lg bg-[#090E1A] border border-slate-800 text-sm text-white"
          >
            <option value="">All Densities</option>
            <option value="LOW">LOW</option>
            <option value="MEDIUM">MEDIUM</option>
            <option value="HIGH">HIGH</option>
          </select>
          <button
            type="button"
            onClick={() => void loadAnalytics()}
            aria-label="Apply filters"
            className="p-2.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* 4 Chart.js Canvases */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="p-5 rounded-xl bg-[#0E1525] border border-slate-800/80 print-card">
          <h2 className="font-display text-sm font-semibold text-white mb-4">
            Hourly Vehicle Count (Recorded AI Runs)
          </h2>
          <div className="h-64">
            <canvas ref={hourlyCanvasRef} />
          </div>
        </div>

        <div className="p-5 rounded-xl bg-[#0E1525] border border-slate-800/80 print-card">
          <h2 className="font-display text-sm font-semibold text-white mb-4">
            Daily Congestion & Detection Trend
          </h2>
          <div className="h-64">
            <canvas ref={dailyCanvasRef} />
          </div>
        </div>

        <div className="p-5 rounded-xl bg-[#0E1525] border border-slate-800/80 print-card">
          <h2 className="font-display text-sm font-semibold text-white mb-4">
            Vehicle Category Distribution
          </h2>
          <div className="h-64">
            <canvas ref={categoryCanvasRef} />
          </div>
        </div>

        <div className="p-5 rounded-xl bg-[#0E1525] border border-slate-800/80 print-card">
          <h2 className="font-display text-sm font-semibold text-white mb-4">
            Road-Wise Traffic Density
          </h2>
          <div className="h-64">
            <canvas ref={roadCanvasRef} />
          </div>
        </div>
      </div>

      {/* Recorded Detections Report Table */}
      <div className="rounded-xl bg-[#0E1525] border border-slate-800/80 overflow-hidden print-card">
        <div className="px-6 py-4 border-b border-slate-800/80 flex items-center justify-between">
          <h2 className="font-display text-base font-semibold text-white">
            Recorded AI Detection Summary ({data?.detections.length || 0})
          </h2>
        </div>
        {!data || data.detections.length === 0 ? (
          <div className="p-6 text-sm text-slate-400 text-center">
            No completed detection records match the current filter criteria.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className="border-b border-slate-800/80 text-xs text-slate-400">
                  <th className="py-3 px-6 font-medium">Video File</th>
                  <th className="py-3 px-4 font-medium text-right">Cars</th>
                  <th className="py-3 px-4 font-medium text-right">Motorcycles</th>
                  <th className="py-3 px-4 font-medium text-right">Buses</th>
                  <th className="py-3 px-4 font-medium text-right">Trucks</th>
                  <th className="py-3 px-4 font-medium text-right">Total</th>
                  <th className="py-3 px-6 font-medium">Density</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/60">
                {data.detections.map((d) => (
                  <tr key={d.id}>
                    <td className="py-3 px-6 text-slate-200">{d.video_filename}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{d.cars_count}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{d.motorcycles_count}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{d.buses_count}</td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums">{d.trucks_count}</td>
                    <td className="py-3 px-4 text-right font-mono font-semibold text-white tabular-nums">
                      {d.total_vehicles}
                    </td>
                    <td className="py-3 px-6 text-xs font-semibold">{d.density_level}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
