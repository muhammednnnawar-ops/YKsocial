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

  app.post('/api/ai/report-summary', requireAuth, async (req, res) => {
    const {
      businessName = 'Novel Social',
      brandVoice = '',
      language = 'ar',
      rangeLabel = '30d',
      metrics = {},
      topPosts = [],
    } = req.body || {};
    const impressions = Number(metrics.impressions) || 0;
    const engagements = Number(metrics.engagements) || 0;
    const engagementRate = Number(metrics.engagementRate) || 0;
    const publishedCount = Number(metrics.publishedCount) || 0;
    const followers = Number(metrics.followers) || 0;

    if (process.env.GEMINI_API_KEY) {
      const topSnippet = Array.isArray(topPosts)
        ? topPosts.slice(0, 3).map((p) => `"${String(p.title || '').slice(0, 60)}" (${Number(p.engagements) || 0} engagements)`).join('; ')
        : '';
      const ai = await generateWithGemini(
        `Write an executive social media performance summary for client "${businessName}" (${brandVoice ? `Voice: ${brandVoice}. ` : ''}Period: ${rangeLabel}). Real KPIs: ${followers} total followers, ${publishedCount} published posts, ${impressions} impressions, ${engagements} total engagements (${engagementRate}% rate). Top posts: ${topSnippet || 'none'}. Respond in ${language === 'ar' ? 'clear professional Arabic' : 'concise executive English'}. Return JSON: {"summary": string (2-3 crisp sentences), "recommendations": [3 specific actionable next-month recommendations]}.`
      );
      if (ai?.summary) {
        return res.json({
          summary: String(ai.summary).slice(0, 1200),
          recommendations: Array.isArray(ai.recommendations) ? ai.recommendations.slice(0, 4).map(String) : [],
          provider: 'gemini',
        });
      }
    }

    const isAr = language === 'ar';
    const summary = isAr
      ? `خلال فترة التقرير (${rangeLabel}) لبراند ${businessName}، تم نشر ${publishedCount} منشور بإجمالي وصول ${impressions.toLocaleString('en-US')} وتفاعل ${engagements.toLocaleString('en-US')} (معدل تفاعل ${engagementRate}%). إجمالي قاعدة المتابعين الحالية عبر القنوات المرتبطة وصل إلى ${followers.toLocaleString('en-US')} متابع.`
      : `During the reporting period (${rangeLabel}) for ${businessName}, ${publishedCount} posts generated ${impressions.toLocaleString('en-US')} impressions and ${engagements.toLocaleString('en-US')} total engagements (${engagementRate}% engagement rate) across ${followers.toLocaleString('en-US')} followers.`;
    const recommendations = isAr
      ? [
          'مضاعفة صيغ المحتوى الأعلى تفاعلاً (الفيديوهات القصيرة والألبومات التفاعلية) في نفس توقيت الذروة.',
          'تثبيت جدول نشر منتظم أسبوعياً مع تضمين أول تعليق يدعو للنقاش لرفع الوصول العضوي.',
          'متابعة التعليقات والرسائل الواردة والرد خلال أول ساعة لتعزيز إشارات الخوارزمية.',
        ]
      : [
          'Double down on top-performing formats (Reels and multi-slide Carousels) during peak engagement hours.',
          'Maintain a consistent weekly publishing cadence paired with conversational first comments.',
          'Respond to incoming comments and DMs within the first hour to maximize organic reach signals.',
        ];
    res.json({ summary, recommendations, provider: 'template', reason: templateReason() });
  });
}
