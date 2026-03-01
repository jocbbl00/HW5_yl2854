require('dotenv').config();
const express = require('express');
const { MongoClient, ObjectId } = require('mongodb');
const bcrypt = require('bcryptjs');
const cors = require('cors');

const app = express();
app.use(cors());
app.use(express.json({ limit: '10mb' }));

const URI = process.env.REACT_APP_MONGODB_URI || process.env.MONGODB_URI || process.env.REACT_APP_MONGO_URI;
const DB = 'chatapp';

let db;

async function connect() {
  const client = await MongoClient.connect(URI);
  db = client.db(DB);
  console.log('MongoDB connected');
}

app.get('/', (req, res) => {
  res.send(`
    <html>
      <body style="font-family:sans-serif;padding:2rem;background:#00356b;color:white;min-height:100vh;display:flex;align-items:center;justify-content:center;margin:0">
        <div style="text-align:center">
          <h1>Chat API Server</h1>
          <p>Backend is running. Use the React app at <a href="http://localhost:3000" style="color:#ffd700">localhost:3000</a></p>
          <p><a href="/api/status" style="color:#ffd700">Check DB status</a></p>
        </div>
      </body>
    </html>
  `);
});

app.get('/api/status', async (req, res) => {
  try {
    const usersCount = await db.collection('users').countDocuments();
    const sessionsCount = await db.collection('sessions').countDocuments();
    res.json({ usersCount, sessionsCount });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Users ────────────────────────────────────────────────────────────────────

app.post('/api/users', async (req, res) => {
  try {
    const { username, password, email, firstName, lastName } = req.body;
    if (!username || !password)
      return res.status(400).json({ error: 'Username and password required' });
    const name = String(username).trim().toLowerCase();
    const existing = await db.collection('users').findOne({ username: name });
    if (existing) return res.status(400).json({ error: 'Username already exists' });
    const hashed = await bcrypt.hash(password, 10);
    await db.collection('users').insertOne({
      username: name,
      password: hashed,
      email: email ? String(email).trim().toLowerCase() : null,
      firstName: firstName ? String(firstName).trim() : '',
      lastName: lastName ? String(lastName).trim() : '',
      createdAt: new Date().toISOString(),
    });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/users/login', async (req, res) => {
  try {
    const { username, password } = req.body;
    if (!username || !password)
      return res.status(400).json({ error: 'Username and password required' });
    const name = username.trim().toLowerCase();
    const user = await db.collection('users').findOne({ username: name });
    if (!user) return res.status(401).json({ error: 'User not found' });
    const ok = await bcrypt.compare(password, user.password);
    if (!ok) return res.status(401).json({ error: 'Invalid password' });
    res.json({
      ok: true,
      username: name,
      firstName: user.firstName || '',
      lastName: user.lastName || '',
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Sessions ─────────────────────────────────────────────────────────────────

app.get('/api/sessions', async (req, res) => {
  try {
    const { username } = req.query;
    if (!username) return res.status(400).json({ error: 'username required' });
    const sessions = await db
      .collection('sessions')
      .find({ username })
      .sort({ createdAt: -1 })
      .toArray();
    res.json(
      sessions.map((s) => ({
        id: s._id.toString(),
        agent: s.agent || null,
        title: s.title || null,
        createdAt: s.createdAt,
        messageCount: (s.messages || []).length,
      }))
    );
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/sessions', async (req, res) => {
  try {
    const { username, agent } = req.body;
    if (!username) return res.status(400).json({ error: 'username required' });
    const { title } = req.body;
    const result = await db.collection('sessions').insertOne({
      username,
      agent: agent || null,
      title: title || null,
      createdAt: new Date().toISOString(),
      messages: [],
    });
    res.json({ id: result.insertedId.toString() });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/sessions/:id', async (req, res) => {
  try {
    await db.collection('sessions').deleteOne({ _id: new ObjectId(req.params.id) });
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.patch('/api/sessions/:id/title', async (req, res) => {
  try {
    const { title } = req.body;
    await db.collection('sessions').updateOne(
      { _id: new ObjectId(req.params.id) },
      { $set: { title } }
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── Messages ─────────────────────────────────────────────────────────────────

app.post('/api/messages', async (req, res) => {
  try {
    const { session_id, role, content, imageData, charts, toolCalls } = req.body;
    if (!session_id || !role || content === undefined)
      return res.status(400).json({ error: 'session_id, role, content required' });
    const msg = {
      role,
      content,
      timestamp: new Date().toISOString(),
      ...(imageData && {
        imageData: Array.isArray(imageData) ? imageData : [imageData],
      }),
      ...(charts?.length && { charts }),
      ...(toolCalls?.length && { toolCalls }),
    };
    await db.collection('sessions').updateOne(
      { _id: new ObjectId(session_id) },
      { $push: { messages: msg } }
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/messages', async (req, res) => {
  try {
    const { session_id } = req.query;
    if (!session_id) return res.status(400).json({ error: 'session_id required' });
    const doc = await db
      .collection('sessions')
      .findOne({ _id: new ObjectId(session_id) });
    const raw = doc?.messages || [];
    const msgs = raw.map((m, i) => {
      const arr = m.imageData
        ? Array.isArray(m.imageData)
          ? m.imageData
          : [m.imageData]
        : [];
      return {
        id: `${doc._id}-${i}`,
        role: m.role,
        content: m.content,
        timestamp: m.timestamp,
        images: arr.length
          ? arr.map((img) => ({ data: img.data, mimeType: img.mimeType }))
          : undefined,
        charts: m.charts?.length ? m.charts : undefined,
        toolCalls: m.toolCalls?.length ? m.toolCalls : undefined,
      };
    });
    res.json(msgs);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── YouTube Channel Data Download (Server-Sent Events) ─────────────────────

app.get('/api/youtube/channel-stream', async (req, res) => {
  const { channelUrl, maxVideos } = req.query;
  if (!channelUrl) {
    return res.status(400).json({ error: 'channelUrl required' });
  }

  const max = Math.min(Math.max(parseInt(maxVideos, 10) || 10, 1), 100);

  // SSE headers
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.flushHeaders();

  const { spawn } = require('child_process');

  const send = (event, data) => {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  };

  try {
    send('progress', { pct: 2, msg: `Fetching playlist from ${channelUrl}…` });

    // Step 1: Get list of video IDs from the channel's /videos page
    const playlistUrl = channelUrl.replace(/\/$/, '') + '/videos';
    const ids = await new Promise((resolve, reject) => {
      const args = [
        '-m', 'yt_dlp',
        '--flat-playlist',
        '--playlist-end', String(max),
        '--print', 'id',
        '--no-warnings',
        '--quiet',
        playlistUrl,
      ];
      const child = spawn('python3', args);
      let out = '';
      child.stdout.on('data', (d) => { out += d.toString(); });
      child.stderr.on('data', () => { });
      child.on('close', (code) => {
        const list = out.trim().split('\n').filter(Boolean);
        if (!list.length) reject(new Error('No videos found. Check the channel URL.'));
        else resolve(list);
      });
    });

    send('progress', { pct: 10, msg: `Found ${ids.length} video IDs. Downloading metadata…` });

    const videos = [];
    for (let i = 0; i < ids.length; i++) {
      const videoId = ids[i];
      const videoUrl = `https://www.youtube.com/watch?v=${videoId}`;
      const pct = 10 + Math.round(((i + 1) / ids.length) * 85);
      send('progress', { pct, msg: `[${i + 1}/${ids.length}] ${videoId}` });

      try {
        // Get full metadata JSON
        const meta = await new Promise((resolve, reject) => {
          const args = ['-m', 'yt_dlp', '-j', '--no-warnings', '--quiet', videoUrl];
          const child = spawn('python3', args);
          let out = '';
          child.stdout.on('data', (d) => { out += d.toString(); });
          child.stderr.on('data', () => { });
          child.on('close', () => {
            try { resolve(JSON.parse(out)); }
            catch { reject(new Error('Failed to parse video metadata')); }
          });
        });

        // Try to get transcript (auto-captions)
        let transcript = null;
        try {
          transcript = await new Promise((resolve) => {
            const args = [
              '-m', 'yt_dlp',
              '--write-auto-sub',
              '--sub-lang', 'en',
              '--sub-format', 'srv3',
              '--skip-download',
              '--no-warnings',
              '--quiet',
              '-o', `/tmp/yt_transcript_${videoId}`,
              videoUrl,
            ];
            const child = spawn('python3', args);
            child.on('close', () => {
              const fs = require('fs');
              const path = `/tmp/yt_transcript_${videoId}.en.srv3`;
              if (fs.existsSync(path)) {
                try {
                  const raw = fs.readFileSync(path, 'utf8');
                  // Extract plain text from srv3 XML
                  const texts = [];
                  const re = /<p[^>]*>(.*?)<\/p>/g;
                  let m;
                  while ((m = re.exec(raw)) !== null) {
                    texts.push(m[1].replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").trim());
                  }
                  resolve(texts.join(' ').slice(0, 5000));
                  fs.unlinkSync(path);
                } catch { resolve(null); }
              } else {
                resolve(null);
              }
            });
          });
        } catch { /* transcript optional */ }

        videos.push({
          title: meta.title || '',
          description: (meta.description || '').slice(0, 2000),
          transcript: transcript || null,
          duration: meta.duration || null,
          releaseDate: meta.upload_date || null,
          viewCount: meta.view_count || null,
          likeCount: meta.like_count || null,
          commentCount: meta.comment_count || null,
          videoUrl: meta.webpage_url || videoUrl,
          thumbnail: meta.thumbnail || null,
        });
      } catch (err) {
        send('progress', { pct, msg: `  ⚠ Skipped ${videoId}: ${err.message}` });
      }
    }

    // Auto-save to a downloads/ folder (NOT public/ to prevent React dev server from refreshing)
    const path = require('path');
    const fs = require('fs');
    const downloadsDir = path.join(__dirname, '..', 'downloads');
    if (!fs.existsSync(downloadsDir)) {
      fs.mkdirSync(downloadsDir, { recursive: true });
    }
    // Extract channel name from URL for the filename
    const channelHandle = channelUrl.replace(/https?:\/\/(www\.)?youtube\.com\/@?/, '').split('/')[0] || 'channel';
    const safeHandle = channelHandle.replace(/[^a-zA-Z0-9_-]/g, '_');
    const jsonPath = path.join(downloadsDir, `${safeHandle}_channel_data.json`);
    try {
      fs.writeFileSync(jsonPath, JSON.stringify(videos, null, 2), 'utf8');
      send('progress', { pct: 99, msg: `💾 Saved to downloads/${safeHandle}_channel_data.json` });
    } catch (fsErr) {
      send('progress', { pct: 99, msg: `⚠ Could not auto-save: ${fsErr.message}` });
    }

    send('progress', { pct: 98, msg: 'Finalizing…' });
    send('done', { videos, savedPath: `${safeHandle}_channel_data.json` });
    res.end();
  } catch (err) {
    send('error-event', { error: err.message });
    res.end();
  }
});

// ── Save JSON to downloads/ folder (explicit save endpoint) ────────────────────

app.post('/api/youtube/save-json', (req, res) => {
  const { filename, data } = req.body;
  if (!filename || !data) {
    return res.status(400).json({ error: 'filename and data required' });
  }

  const path = require('path');
  const fs = require('fs');
  const downloadsDir = path.join(__dirname, '..', 'downloads');
  if (!fs.existsSync(downloadsDir)) {
    fs.mkdirSync(downloadsDir, { recursive: true });
  }
  const safeName = filename.replace(/[^a-zA-Z0-9_.-]/g, '_');
  const filePath = path.join(downloadsDir, safeName);

  try {
    fs.writeFileSync(filePath, JSON.stringify(data, null, 2), 'utf8');
    res.json({ ok: true, path: safeName });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ─────────────────────────────────────────────────────────────────────────────

const PORT = process.env.PORT || 3001;

connect()
  .then(() => {
    app.listen(PORT, () => console.log(`Server on http://localhost:${PORT}`));
  })
  .catch((err) => {
    console.error('MongoDB connection failed:', err.message);
    process.exit(1);
  });
