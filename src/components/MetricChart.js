import { useState, useRef } from 'react';
import {
    LineChart,
    Line,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    ResponsiveContainer,
} from 'recharts';

const ACCENT = '#f59e0b'; // amber-500

function CustomTooltip({ active, payload, label }) {
    if (!active || !payload?.length) return null;
    return (
        <div style={{
            background: 'rgba(15, 15, 35, 0.95)',
            border: '1px solid rgba(255,255,255,0.12)',
            borderRadius: 10,
            padding: '0.65rem 0.9rem',
            fontSize: '0.82rem',
            fontFamily: 'Inter, sans-serif',
            color: '#e2e8f0',
            boxShadow: '0 8px 24px rgba(0,0,0,0.5)',
            maxWidth: 260,
        }}>
            {/* Label is now an integer index, so we hide it and rely on the custom fields below */}
            {payload.map((p) => (
                <p key={p.dataKey} style={{ margin: '0.12rem 0', color: ACCENT }}>
                    {p.name}: <strong>{Number(p.value).toLocaleString()}</strong>
                </p>
            ))}
            {payload[0]?.payload?.title && (
                <p style={{ margin: '0.3rem 0 0', opacity: 0.6, fontSize: '0.72rem' }}>
                    {payload[0].payload.title}
                </p>
            )}
            <p style={{ margin: '0.3rem 0 0', opacity: 0.8, fontSize: '0.72rem' }}>
                Date: {payload[0]?.payload?.dateLabel}
            </p>
        </div>
    );
}

function formatDate(d) {
    if (!d) return '';
    // Handle YYYYMMDD format
    if (/^\d{8}$/.test(d)) {
        return `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
    }
    // Handle ISO or standard date strings
    try {
        const date = new Date(d);
        if (!isNaN(date)) {
            return date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
        }
    } catch { }
    return d;
}

function formatYAxis(val) {
    if (val >= 1e9) return `${(val / 1e9).toFixed(1)}B`;
    if (val >= 1e6) return `${(val / 1e6).toFixed(1)}M`;
    if (val >= 1e3) return `${(val / 1e3).toFixed(1)}K`;
    return val;
}

export default function MetricChart({ data, metric, title }) {
    const [enlarged, setEnlarged] = useState(false);
    const chartRef = useRef(null);

    if (!data?.length) return null;

    const chartData = data.map((d, i) => ({
        ...d,
        index: i,
        dateLabel: formatDate(d.date),
    }));

    const handleDownload = () => {
        const svg = chartRef.current?.querySelector('svg');
        if (!svg) return;
        const clone = svg.cloneNode(true);
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        const blob = new Blob([clone.outerHTML], { type: 'image/svg+xml' });
        const a = document.createElement('a');
        a.href = URL.createObjectURL(blob);
        a.download = `${metric}_vs_time.svg`;
        a.click();
        URL.revokeObjectURL(a.href);
    };

    const chartContent = (
        <div ref={chartRef} className="metric-chart-inner">
            <ResponsiveContainer width="100%" height={enlarged ? 450 : 280}>
                <LineChart data={chartData} margin={{ top: 8, right: 16, left: 0, bottom: 48 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="rgba(255,255,255,0.07)" vertical={false} />
                    <XAxis
                        dataKey="index"
                        tickFormatter={(i) => chartData[i]?.dateLabel || ''}
                        tick={{ fill: 'rgba(255,255,255,0.6)', fontSize: 10, fontFamily: 'Inter,sans-serif' }}
                        axisLine={{ stroke: 'rgba(255,255,255,0.12)' }}
                        tickLine={false}
                        angle={-30}
                        textAnchor="end"
                        interval={0}
                    />
                    <YAxis
                        tickFormatter={formatYAxis}
                        tick={{ fill: 'rgba(255,255,255,0.5)', fontSize: 11, fontFamily: 'Inter,sans-serif' }}
                        axisLine={false}
                        tickLine={false}
                        width={55}
                    />
                    <Tooltip content={<CustomTooltip />} />
                    <Line
                        type="monotone"
                        dataKey="value"
                        name={metric}
                        stroke={ACCENT}
                        strokeWidth={2.5}
                        dot={{ fill: ACCENT, r: 4, strokeWidth: 0 }}
                        activeDot={{ r: 6, fill: '#fff', stroke: ACCENT, strokeWidth: 2 }}
                    />
                </LineChart>
            </ResponsiveContainer>
        </div>
    );

    return (
        <>
            <div
                className="metric-chart-wrap"
                onClick={() => setEnlarged(true)}
                title="Click to enlarge"
                style={{ cursor: 'pointer' }}
            >
                <p className="metric-chart-label">📊 {title || `${metric} vs Time`}</p>
                {chartContent}
            </div>

            {enlarged && (
                <div className="chart-overlay" onClick={() => setEnlarged(false)}>
                    <div className="chart-overlay-content" onClick={(e) => e.stopPropagation()}>
                        <div className="chart-overlay-header">
                            <h3>{title || `${metric} vs Time`}</h3>
                            <div>
                                <button className="chart-download-btn" onClick={handleDownload}>⬇ Download SVG</button>
                                <button className="chart-close-btn" onClick={() => setEnlarged(false)}>✕</button>
                            </div>
                        </div>
                        {chartContent}
                    </div>
                </div>
            )}
        </>
    );
}
