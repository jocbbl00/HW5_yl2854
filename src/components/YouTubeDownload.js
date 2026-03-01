import { useState, useRef } from 'react';
import './YouTubeDownload.css';

export default function YouTubeDownload({ onJsonReady }) {
    const [channelUrl, setChannelUrl] = useState('');
    const [maxVideos, setMaxVideos] = useState(10);
    const [loading, setLoading] = useState(false);
    const [progress, setProgress] = useState(0);          // 0-100
    const [progressLabel, setProgressLabel] = useState('');
    const [log, setLog] = useState('');
    const [result, setResult] = useState(null);            // array of video objects
    const [error, setError] = useState('');
    const [savedPath, setSavedPath] = useState('');
    const abortRef = useRef(null);
    const logRef = useRef(null);

    const appendLog = (line) => {
        setLog((prev) => prev + line + '\n');
        setTimeout(() => {
            if (logRef.current) logRef.current.scrollTop = logRef.current.scrollHeight;
        }, 50);
    };

    const handleDownload = async () => {
        const url = channelUrl.trim();
        if (!url) return;
        setError('');
        setResult(null);
        setLog('');
        setProgress(0);
        setProgressLabel('Connecting…');
        setLoading(true);
        setSavedPath('');

        const max = Math.min(Math.max(parseInt(maxVideos, 10) || 10, 1), 100);
        const searchParams = new URLSearchParams({ channelUrl: url, maxVideos: max });

        // Connect directly to backend — CRA proxy buffers SSE and breaks the stream
        const backendUrl = 'http://localhost:3001';
        const es = new EventSource(`${backendUrl}/api/youtube/channel-stream?${searchParams}`);
        abortRef.current = es;

        es.addEventListener('progress', (e) => {
            const data = JSON.parse(e.data);
            setProgress(data.pct || 0);
            setProgressLabel(data.msg || '');
            appendLog(data.msg || '');
        });

        es.addEventListener('done', (e) => {
            const data = JSON.parse(e.data);
            setResult(data.videos);
            setProgress(100);
            setProgressLabel(`Done! ${data.videos.length} videos fetched.`);
            appendLog(`✅ Complete — ${data.videos.length} videos downloaded.`);
            if (data.savedPath) {
                setSavedPath(data.savedPath);
                appendLog(`💾 Auto-saved to downloads/${data.savedPath}`);
            }
            setLoading(false);
            es.close();
            // Auto-share with chat
            if (onJsonReady && data.videos) {
                const channelName = channelUrl.replace(/https?:\/\/(www\.)?youtube\.com\/@?/, '').split('/')[0] || 'channel';
                onJsonReady(data.videos, `${channelName}_channel_data.json`);
            }
        });

        es.addEventListener('error-event', (e) => {
            const data = JSON.parse(e.data);
            setError(data.error || 'Download failed.');
            appendLog(`❌ Error: ${data.error}`);
            setLoading(false);
            es.close();
        });

        es.onerror = () => {
            setError('Connection to server lost.');
            setLoading(false);
            es.close();
        };
    };

    const handleStop = () => {
        if (abortRef.current) {
            abortRef.current.close();
        }
        setLoading(false);
        setProgressLabel('Stopped.');
    };

    const handleSaveJson = async () => {
        if (!result) return;
        const channelName = channelUrl.replace(/https?:\/\/(www\.)?youtube\.com\/@?/, '').split('/')[0] || 'channel';
        const defaultName = `${channelName}_channel_data.json`;
        const blob = new Blob([JSON.stringify(result, null, 2)], { type: 'application/json' });

        // Try modern File System Access API (user chooses folder)
        if (window.showSaveFilePicker) {
            try {
                const handle = await window.showSaveFilePicker({
                    suggestedName: defaultName,
                    types: [{ description: 'JSON', accept: { 'application/json': ['.json'] } }],
                });
                const writable = await handle.createWritable();
                await writable.write(blob);
                await writable.close();
                return;
            } catch (err) {
                // User cancelled or API not supported — fall through to traditional download
                if (err.name === 'AbortError') return;
            }
        }

        // Fallback: traditional download
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = defaultName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    return (
        <div className="yt-panel">
            <h2>▶ YouTube Channel Download</h2>

            <div className="yt-form">
                <div>
                    <div className="yt-label">Channel URL</div>
                    <input
                        className="yt-input"
                        type="url"
                        placeholder="https://www.youtube.com/@veritasium"
                        value={channelUrl}
                        onChange={(e) => setChannelUrl(e.target.value)}
                        disabled={loading}
                    />
                </div>

                <div className="yt-row">
                    <div className="yt-field">
                        <div className="yt-label">Max Videos (1–100)</div>
                        <input
                            className="yt-max-input"
                            type="number"
                            min={1}
                            max={100}
                            value={maxVideos}
                            onChange={(e) => setMaxVideos(e.target.value)}
                            disabled={loading}
                        />
                    </div>
                    {loading ? (
                        <button className="yt-btn" onClick={handleStop}>■ Stop</button>
                    ) : (
                        <button className="yt-btn" onClick={handleDownload} disabled={!channelUrl.trim()}>
                            ⬇ Download
                        </button>
                    )}
                </div>
            </div>

            {(loading || progress > 0) && (
                <div className="yt-progress-wrap">
                    <div className="yt-progress-label">{progressLabel}</div>
                    <div className="yt-progress-bar-bg">
                        <div className="yt-progress-bar-fill" style={{ width: `${progress}%` }} />
                    </div>
                    <div className="yt-log" ref={logRef}>{log}</div>
                </div>
            )}

            {error && <div className="yt-error">⚠ {error}</div>}

            {result && (
                <div className="yt-result">
                    <div className="yt-result-badge ok">✓ {result.length} videos ready</div>
                    {savedPath && (
                        <div className="yt-saved-path">💾 Auto-saved: <code>downloads/{savedPath}</code></div>
                    )}
                    <button className="yt-download-btn" onClick={handleSaveJson}>
                        ⬇ Save JSON File
                    </button>
                    {onJsonReady && (
                        <button className="yt-download-btn yt-use-btn" onClick={() => {
                            const channelName = channelUrl.replace(/https?:\/\/(www\.)?youtube\.com\/@?/, '').split('/')[0] || 'channel';
                            onJsonReady(result, `${channelName}_channel_data.json`);
                        }}>
                            💬 Use in Chat
                        </button>
                    )}
                </div>
            )}

        </div>
    );
}
