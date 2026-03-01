// ── Tool declarations for YouTube channel JSON data ──────────────────────────
// These are sent to Gemini so it knows what functions exist.

export const JSON_TOOL_DECLARATIONS = [
    {
        name: 'generateImage',
        description:
            'Generate an image based on a text prompt. Use when the user asks to create, generate, or design an image, thumbnail, or visual.',
        parameters: {
            type: 'OBJECT',
            properties: {
                prompt: {
                    type: 'STRING',
                    description: 'A descriptive text prompt for the image to generate.',
                },
            },
            required: ['prompt'],
        },
    },
    {
        name: 'plot_metric_vs_time',
        description:
            'Plot any numeric field from the loaded YouTube channel JSON data against time (releaseDate). ' +
            'Use when the user asks to plot, chart, graph, or visualize a metric over time. ' +
            'Available metrics typically include: viewCount, likeCount, commentCount, duration.',
        parameters: {
            type: 'OBJECT',
            properties: {
                metric: {
                    type: 'STRING',
                    description:
                        'The exact field name to plot on the Y axis. Must match a field in the JSON data (e.g., "viewCount", "likeCount", "commentCount", "duration").',
                },
                title: {
                    type: 'STRING',
                    description: 'Optional custom chart title. Defaults to "{metric} vs Time".',
                },
            },
            required: ['metric'],
        },
    },
    {
        name: 'play_video',
        description:
            'Display a clickable video card in the chat. Clicking opens the video on YouTube in a new tab. ' +
            'Use when the user asks to play, open, watch, or show a specific video. ' +
            'The user may specify by title, ordinal (first, 3rd), or metric rank (most viewed, least liked).',
        parameters: {
            type: 'OBJECT',
            properties: {
                query: {
                    type: 'STRING',
                    description: "The user's description of which video to play.",
                },
                videoIndex: {
                    type: 'NUMBER',
                    description:
                        'The 0-based index of the video in the loaded JSON array. You must determine this from the query and the loaded data.',
                },
            },
            required: ['query', 'videoIndex'],
        },
    },
    {
        name: 'compute_stats_json',
        description:
            'Compute descriptive statistics (mean, median, std, min, max) for any numeric field in the loaded channel JSON. ' +
            'Use when the user asks for statistics, average, mean, distribution, or range of a numeric field ' +
            'like viewCount, likeCount, commentCount, or duration.',
        parameters: {
            type: 'OBJECT',
            properties: {
                field: {
                    type: 'STRING',
                    description:
                        'The exact field name in the JSON data (e.g., "viewCount", "likeCount", "commentCount", "duration").',
                },
            },
            required: ['field'],
        },
    },
];

// ── Math helpers ──────────────────────────────────────────────────────────────

const median = (sorted) =>
    sorted.length % 2 === 0
        ? (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2
        : sorted[Math.floor(sorted.length / 2)];

const fmt = (n) => (n === null || n === undefined ? null : +n.toFixed(4));

// ── Tool executor ─────────────────────────────────────────────────────────────
// videos: array of video objects from the JSON file.
// Returns a result object that the Gemini model can read as a function response.

export const executeJsonTool = (toolName, args, videos) => {
    console.group(`[JSON Tool] ${toolName}`);
    console.log('args:', args);
    console.log('videos loaded:', videos?.length);
    console.groupEnd();

    switch (toolName) {
        // ── compute_stats_json ──────────────────────────────────────────────────
        case 'compute_stats_json': {
            const rawField = args.field;
            // Try exact field name first, then common variations
            const fieldVariations = [
                rawField,
                rawField.toLowerCase(),
                ...(rawField.toLowerCase().includes('view') ? ['viewCount', 'views', 'view_count'] : []),
                ...(rawField.toLowerCase().includes('like') ? ['likeCount', 'likes', 'like_count'] : []),
                ...(rawField.toLowerCase().includes('comment') ? ['commentCount', 'comments', 'comment_count'] : []),
                ...(rawField.toLowerCase().includes('duration') ? ['duration', 'lengthSeconds'] : []),
            ];
            const sampleVideo = videos?.[0] || {};
            const field = fieldVariations.find((f) => f in sampleVideo) || rawField;

            const vals = (videos || [])
                .map((v) => parseFloat(v[field]))
                .filter((n) => !isNaN(n));

            if (!vals.length) {
                const available = videos?.length ? Object.keys(videos[0]).join(', ') : 'none';
                return { error: `No numeric values found for "${field}". Available fields: ${available}` };
            }

            const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
            const sorted = [...vals].sort((a, b) => a - b);
            const variance = vals.reduce((a, b) => a + (b - mean) ** 2, 0) / vals.length;

            return {
                field,
                count: vals.length,
                mean: fmt(mean),
                median: fmt(median(sorted)),
                std: fmt(Math.sqrt(variance)),
                min: Math.min(...vals),
                max: Math.max(...vals),
            };
        }

        // ── plot_metric_vs_time ─────────────────────────────────────────────────
        case 'plot_metric_vs_time': {
            const rawMetric = args.metric;
            const chartTitle = args.title || `${rawMetric} vs Time`;

            // Try exact field name first, then common variations
            const fieldVariations = [
                rawMetric,
                rawMetric.toLowerCase(),
                // Common aliases
                ...(rawMetric.toLowerCase().includes('view') ? ['viewCount', 'views', 'view_count'] : []),
                ...(rawMetric.toLowerCase().includes('like') ? ['likeCount', 'likes', 'like_count'] : []),
                ...(rawMetric.toLowerCase().includes('comment') ? ['commentCount', 'comments', 'comment_count'] : []),
                ...(rawMetric.toLowerCase().includes('duration') ? ['duration', 'lengthSeconds'] : []),
            ];

            // Find the field that actually exists in the data
            const sampleVideo = videos?.[0] || {};
            const metric = fieldVariations.find((f) => f in sampleVideo) || rawMetric;
            console.log(`[plot_metric_vs_time] resolved metric: "${rawMetric}" → "${metric}"`);

            // Format YYYYMMDD → YYYY-MM-DD for display
            const formatDate = (d) => {
                if (!d) return '';
                const s = String(d);
                if (s.length === 8 && /^\d{8}$/.test(s)) {
                    return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}`;
                }
                return s;
            };

            // Build data points — include all videos, sorted by date
            const dataPoints = (videos || [])
                .filter((v) => {
                    const val = parseFloat(v[metric]);
                    const hasDate = v.releaseDate || v.publishedAt || v.date;
                    return hasDate && !isNaN(val);
                })
                .map((v) => ({
                    date: formatDate(v.releaseDate || v.publishedAt || v.date),
                    value: parseFloat(v[metric]),
                    title: (v.title || '').slice(0, 40),
                }))
                .sort((a, b) => a.date.localeCompare(b.date));

            console.log(`[plot_metric_vs_time] ${dataPoints.length} data points for "${metric}"`);

            if (!dataPoints.length) {
                const available = Object.keys(sampleVideo).join(', ');
                return { error: `No data for "${rawMetric}". Available fields: ${available}` };
            }

            return {
                _chartType: 'metric_vs_time',
                metric,
                title: chartTitle,
                data: dataPoints,
            };
        }

        // ── play_video ──────────────────────────────────────────────────────────
        case 'play_video': {
            const idx = args.videoIndex;
            if (!videos?.length) return { error: 'No videos loaded.' };

            const video = videos[idx];
            if (!video) return { error: `Video at index ${idx} not found. ${videos.length} videos loaded.` };

            return {
                _cardType: 'video_card',
                title: video.title || 'Untitled',
                thumbnail: video.thumbnail || null,
                videoUrl: video.videoUrl || null,
                duration: video.duration || null,
                viewCount: video.viewCount || null,
                index: idx,
            };
        }

        // ── generateImage ───────────────────────────────────────────────────────
        case 'generateImage': {
            // The actual image generation happens in the UI layer (Chat.js calls the
            // Gemini image generation API). Here we just pass through the prompt so
            // the function-call loop can return it back to the UI for rendering.
            return {
                _actionType: 'generate_image',
                prompt: args.prompt,
            };
        }

        default:
            return { error: `Unknown tool: ${toolName}` };
    }
};

// ── Build a summary of the loaded JSON for Gemini context ────────────────────

export const computeJsonSummary = (videos) => {
    if (!videos?.length) return '';

    const fields = Object.keys(videos[0]);
    const numericFields = fields.filter((f) => {
        const vals = videos.map((v) => parseFloat(v[f])).filter((n) => !isNaN(n));
        return vals.length > videos.length * 0.5;
    });

    const lines = [`**YouTube Channel Data: ${videos.length} videos**`];
    lines.push(`**Fields:** ${fields.join(', ')}`);

    if (numericFields.length) {
        lines.push('\n**Numeric fields (available for stats & plotting):**');
        for (const f of numericFields) {
            const vals = videos.map((v) => parseFloat(v[f])).filter((n) => !isNaN(n));
            const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
            lines.push(`  • "${f}": mean=${fmt(mean)}, min=${Math.min(...vals)}, max=${Math.max(...vals)}, n=${vals.length}`);
        }
    }

    lines.push('\n**Video titles** (showing first 10):');
    const displayCount = Math.min(videos.length, 10);
    for (let i = 0; i < displayCount; i++) {
        const v = videos[i];
        lines.push(`  ${i}. "${v.title || 'Untitled'}" (${v.releaseDate || 'no date'})`);
    }
    if (videos.length > 10) {
        lines.push(`  ... and ${videos.length - 10} more videos.`);
    }

    return lines.join('\n');
};
