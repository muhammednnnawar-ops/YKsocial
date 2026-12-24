import { ALLOWED_GEMINI_MODELS, safeJsonParse } from './config.js';
import { isDbReady, pool } from './db.js';

export const POST_LANGUAGES = {
  ar: 'Arabic',
  en: 'English',
  bilingual: 'both Arabic and English (content and firstComment: the full Arabic text first, then a blank line, then the full English text)',
};

// Why the answer is ready-made text instead of AI
export const templateReason = () => (process.env.GEMINI_API_KEY ? 'failed' : 'not-configured');

export async function getActiveGeminiModel() {
  try {
    if (isDbReady()) {
      const [rows] = await pool.query('SELECT gemini_model FROM app_settings WHERE id = ? LIMIT 1', ['global']);
      const saved = rows[0]?.gemini_model;
      if (saved && ALLOWED_GEMINI_MODELS.includes(saved)) return saved;
    }
  } catch {
    // Fallback to env/default
  }
  return process.env.GEMINI_MODEL || 'gemini-2.5-flash';
}

// Returns null when Gemini did not give a usable answer
export async function generateWithGemini(promptText) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  try {
    const model = await getActiveGeminiModel();
    const resp = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: promptText }] }],
        generationConfig: { temperature: 0.7, responseMimeType: 'application/json' },
      }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!resp.ok) {
      console.error('Gemini request failed:', resp.status);
      return null;
    }
    const data = await resp.json();
    const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text;
    return raw ? safeJsonParse(raw, null) : null;
  } catch (err) {
    console.error('Gemini request failed:', err?.name || 'error');
    return null;
  }
}
