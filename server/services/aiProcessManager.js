const { spawn } = require('child_process');
const path = require('path');
const http = require('http');
const https = require('https');

let aiProcess = null;

function getAiHealthUrl() {
  const base = (process.env.AI_SERVICE_URL || 'http://127.0.0.1:8001').trim().replace(/\/+$/, '');
  return `${base}/health`;
}

function isRemoteAiUrl(urlStr) {
  return !urlStr.includes('127.0.0.1') && !urlStr.includes('localhost');
}

function checkHealth() {
  const healthUrl = getAiHealthUrl();
  let parsed;
  try {
    parsed = new URL(healthUrl);
  } catch {
    console.warn(`[AI Supervisor] AI_SERVICE_URL không hợp lệ: "${healthUrl}". Bỏ qua kiểm tra AI Service.`);
    return Promise.resolve(false);
  }
  const client = parsed.protocol === 'https:' ? https : http;
  return new Promise((resolve) => {
    try {
      const req = client.get(healthUrl, { timeout: 2500 }, (res) => {
        resolve(res.statusCode === 200);
      });
      req.on('error', () => resolve(false));
      req.on('timeout', () => {
        req.destroy();
        resolve(false);
      });
    } catch {
      resolve(false);
    }
  });
}

async function ensureAIServiceRunning() {
  const healthUrl = getAiHealthUrl();
  const isHealthy = await checkHealth();
  if (isHealthy) {
    console.log(`[AI Supervisor] Python AI service is reachable at ${healthUrl}.`);
    return;
  }

  // Khi deploy Backend lên Railway và trỏ AI_SERVICE_URL về tunnel máy cá nhân -> không spawn python cục bộ trên Railway
  if (isRemoteAiUrl(healthUrl)) {
    console.warn(`[AI Supervisor] Remote AI_SERVICE_URL (${healthUrl}) chưa phản hồi. Bỏ qua spawn Python nội bộ; hãy bật ai/service.py + cloudflared tunnel trên máy cá nhân.`);
    return;
  }

  const serverDir = path.resolve(__dirname, '..');
  const scriptPath = path.join(serverDir, 'ai', 'service.py');

  console.log('[AI Supervisor] Starting Python AI service (ArcFace / FaceNet) on port 8001...');
  
  try {
    aiProcess = spawn('python', [scriptPath], {
      cwd: serverDir,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: false,
      windowsHide: true,
    });

    aiProcess.stdout.on('data', (data) => {
      const msg = data.toString().trim();
      if (msg) console.log(`[AI Service] ${msg}`);
    });

    aiProcess.stderr.on('data', (data) => {
      const msg = data.toString().trim();
      if (msg && !msg.includes('INFO:')) {
        console.warn(`[AI Service Warning] ${msg}`);
      }
    });

    aiProcess.on('error', (err) => {
      console.error('[AI Supervisor] Failed to launch Python AI process:', err.message);
    });

    aiProcess.on('exit', (code, signal) => {
      console.log(`[AI Supervisor] Python AI process exited with code ${code}, signal ${signal}`);
      aiProcess = null;
    });

    // Clean exit on node termination
    const cleanup = () => {
      if (aiProcess) {
        try {
          aiProcess.kill();
        } catch {}
        aiProcess = null;
      }
    };

    process.on('SIGINT', cleanup);
    process.on('SIGTERM', cleanup);
    process.on('exit', cleanup);
  } catch (err) {
    console.error('[AI Supervisor] Could not start AI service:', err.message);
  }
}

module.exports = { ensureAIServiceRunning, checkHealth };
