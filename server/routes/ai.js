import { POST_LANGUAGES, generateWithGemini, templateReason } from '../ai.js';
import { requireAuth } from '../db.js';

export function registerAiRoutes(app) {
  app.post('/api/ai/generate', requireAuth, async (req, res) => {
    const {
      topic = '',
      language = 'ar',
      tone = 'professional',
      platforms = ['instagram'],
      businessName = 'Novel Social',
      brandVoice = '',
      defaultHashtags = [],
    } = req.body || {};
    if (!String(topic).trim()) return res.status(400).json({ error: 'Topic is required' });
    const voiceHint = String(brandVoice || '').trim().slice(0, 200);
    const cleanDefaultTags = Array.isArray(defaultHashtags)
      ? defaultHashtags.map((h) => String(h).trim()).filter(Boolean).slice(0, 10)
      : [];
    if (process.env.GEMINI_API_KEY) {
      const voiceClause = voiceHint ? ` Brand voice: "${voiceHint}".` : '';
      const tagClause = cleanDefaultTags.length ? ` Include relevant brand hashtags such as: ${cleanDefaultTags.join(', ')}.` : '';
      const ai = await generateWithGemini(
        `You are a senior social media strategist for "${businessName}".${voiceClause} Write a ${tone} post in ${POST_LANGUAGES[language] || POST_LANGUAGES.en} about: "${topic}". Platforms: ${platforms.join(', ')}.${tagClause} Return JSON: {"title": string, "content": string, "firstComment": string, "hashtags": string[]}.`
      );
      if (ai?.content) {
        return res.json({
          title: String(ai.title || topic).slice(0, 120),
          content: String(ai.content).slice(0, 4800),
          firstComment: String(ai.firstComment || '').slice(0, 900),
          hashtags: Array.isArray(ai.hashtags) ? ai.hashtags.slice(0, 10).map(String) : cleanDefaultTags.length ? cleanDefaultTags : ['#NovelSocial'],
          provider: 'gemini',
        });
      }
    }
    const isAr = language !== 'en';
    const inLanguage = (ar, en, separator) => (language === 'bilingual' ? `${ar}${separator}${en}` : isAr ? ar : en);
    res.json({
      title: isAr ? `حملة: ${String(topic).slice(0, 80)}` : `Campaign: ${String(topic).slice(0, 80)}`,
      content: `${topic}\n\n${inLanguage(
        `اكتشف التفاصيل الكاملة مع ${businessName} وشاركنا رأيك في التعليقات!`,
        `Explore the full story with ${businessName} and share your thoughts below!`,
        '\n\n'
      )}`,
      firstComment: inLanguage('راسلنا في الخاص للتفاصيل الكاملة.', 'DM us for full details.', '\n'),
      hashtags: cleanDefaultTags.length ? cleanDefaultTags : ['#NovelSocial', '#DigitalMarketing', '#Growth'],
      provider: 'template',
      reason: templateReason(),
    });
  });

  app.post('/api/ai/reply-suggest', requireAuth, async (req, res) => {
    const { message = '', platform = 'instagram', language = 'ar', businessName = 'Novel Social', brandVoice = '' } = req.body || {};
    if (!String(message).trim()) return res.status(400).json({ error: 'Message required' });
    const voiceHint = String(brandVoice || '').trim().slice(0, 200);
    if (process.env.GEMINI_API_KEY) {
      const voiceClause = voiceHint ? ` Brand voice: "${voiceHint}".` : '';
      const ai = await generateWithGemini(
        `Customer care for "${businessName}" on ${platform}.${voiceClause} Message: "${message}". Return JSON: {"sentiment": "positive"|"neutral"|"urgent", "suggestions": [3 concise replies in ${language === 'ar' ? 'Arabic' : 'English'}]}`
      );
      if (Array.isArray(ai?.suggestions) && ai.suggestions.length) {
        return res.json({ sentiment: ai.sentiment || 'neutral', suggestions: ai.suggestions.slice(0, 3), provider: 'gemini' });
      }
    }
    const isAr = language === 'ar';
    res.json({
      sentiment: 'neutral',
      suggestions: isAr
        ? ['أهلاً بك! يسعدنا مساعدتك، تواصل معنا في الخاص لنرسل لك كل التفاصيل فوراً.', 'شكراً لتواصلك مع فريقنا! سنرد عليك بكافة التفاصيل خلال لحظات.', 'نقدّر اهتمامك! يمكنك إرسال رقم التواصل وسيتواصل معك المختص مباشرة.']
        : ['Hi there! We would love to help — please DM us for all the details.', 'Thanks for reaching out! Our team will share the full info right away.', 'Appreciate your interest! Let us know how we can assist you further.'],
      provider: 'template',
      reason: templateReason(),
    });
  });
}
