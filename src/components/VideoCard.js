import { useState } from 'react';

function formatDuration(seconds) {
    if (!seconds) return '';
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    return `${m}:${String(s).padStart(2, '0')}`;
}

function formatCount(n) {
    if (n === null || n === undefined) return '';
    const num = Number(n);
    if (isNaN(num)) return '';
    if (num >= 1e6) return `${(num / 1e6).toFixed(1)}M`;
    if (num >= 1e3) return `${(num / 1e3).toFixed(1)}K`;
    return num.toLocaleString();
}

export default function VideoCard({ title, thumbnail, videoUrl, duration, viewCount }) {
    const [imgError, setImgError] = useState(false);

    return (
        <a
            href={videoUrl || '#'}
            target="_blank"
            rel="noopener noreferrer"
            className="video-card"
            title={`Open "${title}" on YouTube`}
        >
            <div className="video-card-thumb">
                {thumbnail && !imgError ? (
                    <img
                        src={thumbnail}
                        alt={title}
                        onError={() => setImgError(true)}
                    />
                ) : (
                    <div className="video-card-placeholder">▶</div>
                )}
                {duration && (
                    <span className="video-card-duration">{formatDuration(duration)}</span>
                )}
            </div>
            <div className="video-card-info">
                <p className="video-card-title">{title || 'Untitled Video'}</p>
                {viewCount !== null && viewCount !== undefined && (
                    <span className="video-card-views">{formatCount(viewCount)} views</span>
                )}
            </div>
        </a>
    );
}
