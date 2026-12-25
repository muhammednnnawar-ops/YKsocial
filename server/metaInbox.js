import { newId } from './config.js';
import { pool } from './db.js';
import { PublishError, callGraph, findMetaCredentials, getGraph, trySilentMetaRefresh } from './publishing.js';
import { sealText } from './security.js';

const COMPLAINT_RE = /(مشكل|سيء|سيئ|وحش|نصب|تأخير|تاخير|زفت|غالي|مكسور|بايظ|شكو|رديء|worst|broken|scam|refund|angry|horrible|late|bad|terrible|issue|complaint|disappointed)/i;
const LEAD_RE = /(السعر|سعر|بكام|بكم|تفاصيل|حجز|اطلب|أطلب|شراء|توصيل|باقات|اشتراك|الرقم|واتس|عنوان|price|cost|how much|order|buy|book|quote|package|interested|dm me|details)/i;
const PRAISE_RE = /(ممتاز|رائع|تحفة|جميل|شكر|برافو|أحسن|احسن|عاش|مبدع|awesome|great|love|amazing|thank|best|perfect|bravo|fantastic)/i;
const INQUIRY_RE = /(\?|؟|ازاي|إزاي|كيف|فين|امتى|إمتى|هل|ممكن|where|when|how|what|can i|do you)/i;

export function classifyInboxMessage(text = '') {
  const s = String(text || '').trim();
  if (COMPLAINT_RE.test(s)) return { sentiment: 'urgent', category: 'complaint' };
  if (LEAD_RE.test(s)) return { sentiment: 'positive', category: 'lead' };
  if (PRAISE_RE.test(s)) return { sentiment: 'positive', category: 'praise' };
  if (INQUIRY_RE.test(s)) return { sentiment: 'neutral', category: 'inquiry' };
  return { sentiment: 'neutral', category: 'general' };
}

async function upsertInboxItem({
  ownerId,
  businessId,
  channelId,
  platform,
  type,
  sourceType,
  externalId,
  externalPostId,
  senderName,
  senderHandle,
  message,
  createdAt,
}) {
  if (!externalId || !String(message || '').trim()) return false;
  const [exists] = await pool.query(
    'SELECT id FROM inbox_items WHERE owner_id = ? AND external_id = ? LIMIT 1',
    [ownerId, externalId]
  );
  if (exists.length) return false;

  const { sentiment, category } = classifyInboxMessage(message);
  await pool.query(
    `INSERT INTO inbox_items
      (id, owner_id, business_id, channel_id, platform, type, source_type, external_id, external_post_id, sender_name, sender_handle, message, sentiment, category, status, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'unread', ?)`,
    [
      newId('inb_'),
      ownerId,
      businessId || '',
      channelId || '',
      platform,
      type,
      sourceType,
      String(externalId).slice(0, 190),
      String(externalPostId || '').slice(0, 190),
      String(senderName || 'Customer').slice(0, 100),
      String(senderHandle || '@user').slice(0, 80),
      sealText(String(message).trim().slice(0, 2000)),
      sentiment,
      category,
      createdAt || new Date().toISOString(),
    ]
  );
  return true;
}

/**
 * Pulls live comments & DMs from connected Facebook Pages and Instagram Business accounts.
 * Deduplicates by external_id and gracefully reports optional permission gaps (e.g. pages_messaging).
 */
export async function syncMetaInbox(ownerId, { businessId = '' } = {}) {
  const summary = {
    imported: 0,
    skipped: 0,
    channelsScanned: 0,
    failedChannels: 0,
    dmPermissionMissing: false,
  };

  const sql = businessId
    ? "SELECT * FROM social_accounts WHERE owner_id = ? AND business_id = ? AND platform IN ('facebook', 'instagram') AND oauth_connected = 1 AND status = 'connected'"
    : "SELECT * FROM social_accounts WHERE owner_id = ? AND platform IN ('facebook', 'instagram') AND oauth_connected = 1 AND status = 'connected'";
  const [accounts] = await pool.query(sql, businessId ? [ownerId, businessId] : [ownerId]);
  if (!accounts.length) return summary;

  for (const account of accounts) {
    summary.channelsScanned += 1;
    let creds;
    try {
      creds = await findMetaCredentials(account);
    } catch {
      summary.failedChannels += 1;
      continue;
    }

    const { id: extAccountId, token } = creds;
    try {
      if (account.platform === 'facebook') {
        // 1) Facebook Page post comments
        const postsData = await getGraph(`${extAccountId}/posts`, {
          access_token: token,
          fields: 'id,message,comments.limit(15){id,from,message,created_time}',
          limit: '10',
        });
        for (const p of postsData?.data || []) {
          for (const c of p?.comments?.data || []) {
            if (!c?.id || !c?.message) continue;
            if (String(c.from?.id || '') === String(extAccountId)) continue; // skip page's own replies
            const inserted = await upsertInboxItem({
              ownerId,
              businessId: account.business_id || '',
              channelId: account.id,
              platform: 'facebook',
              type: 'comment',
              sourceType: 'meta_comment',
              externalId: `fb_cmt_${c.id}`,
              externalPostId: p.id,
              senderName: c.from?.name || 'Facebook User',
              senderHandle: c.from?.id ? `fb:${c.from.id}` : '@facebook',
              message: c.message,
              createdAt: c.created_time ? new Date(c.created_time).toISOString() : new Date().toISOString(),
            });
            if (inserted) summary.imported += 1;
            else summary.skipped += 1;
          }
        }

        // 2) Facebook Page DMs / Messenger conversations (optional permission)
        try {
          const convs = await getGraph(`${extAccountId}/conversations`, {
            access_token: token,
            fields: 'id,participants,messages.limit(6){id,from,message,created_time}',
            limit: '10',
          });
          for (const conv of convs?.data || []) {
            for (const msg of conv?.messages?.data || []) {
              if (!msg?.id || !msg?.message) continue;
              if (String(msg.from?.id || '') === String(extAccountId)) continue;
              const inserted = await upsertInboxItem({
                ownerId,
                businessId: account.business_id || '',
                channelId: account.id,
                platform: 'facebook',
                type: 'dm',
                sourceType: 'meta_dm',
                externalId: `fb_dm_${msg.id}`,
                externalPostId: String(msg.from?.id || ''), // recipient PSID for direct Messenger reply
                senderName: msg.from?.name || 'Messenger User',
                senderHandle: msg.from?.id ? `psid:${msg.from.id}` : '@messenger',
                message: msg.message,
                createdAt: msg.created_time ? new Date(msg.created_time).toISOString() : new Date().toISOString(),
              });
              if (inserted) summary.imported += 1;
              else summary.skipped += 1;
            }
          }
        } catch {
          summary.dmPermissionMissing = true;
        }
      } else if (account.platform === 'instagram') {
        // Instagram Business media comments
        const ownHandle = String(account.handle || '').replace(/^@/, '').toLowerCase();
        const mediaData = await getGraph(`${extAccountId}/media`, {
          access_token: token,
          fields: 'id,caption,comments.limit(15){id,username,text,timestamp}',
          limit: '10',
        });
        for (const m of mediaData?.data || []) {
          for (const c of m?.comments?.data || []) {
            if (!c?.id || !c?.text) continue;
            const user = String(c.username || '').trim();
            if (ownHandle && user.toLowerCase() === ownHandle) continue; // skip brand's own comments
            const inserted = await upsertInboxItem({
              ownerId,
              businessId: account.business_id || '',
              channelId: account.id,
              platform: 'instagram',
              type: 'comment',
              sourceType: 'meta_comment',
              externalId: `ig_cmt_${c.id}`,
              externalPostId: m.id,
              senderName: user || 'Instagram User',
              senderHandle: user ? `@${user}` : '@instagram',
              message: c.text,
              createdAt: c.timestamp ? new Date(c.timestamp).toISOString() : new Date().toISOString(),
            });
            if (inserted) summary.imported += 1;
            else summary.skipped += 1;
          }
        }
      }
    } catch (err) {
      console.error('Meta inbox sync error:', account.id, err instanceof Error ? err.message : err);
      summary.failedChannels += 1;
    }
  }

  return summary;
}

/**
 * Sends a direct reply to a Meta comment or Facebook DM using the stored Page Access Token.
 * Automatically attempts one silent token refresh if Meta returns error 190.
 */
export async function replyToMetaInboxItem(item, replyText) {
  let account = null;
  if (item.channel_id) {
    const [rows] = await pool.query('SELECT * FROM social_accounts WHERE id = ? AND owner_id = ? LIMIT 1', [
      item.channel_id,
      item.owner_id,
    ]);
    account = rows[0] || null;
  }
  if (!account) {
    const [rows] = await pool.query(
      'SELECT * FROM social_accounts WHERE owner_id = ? AND platform = ? AND oauth_connected = 1 ORDER BY updated_at DESC LIMIT 1',
      [item.owner_id, item.platform]
    );
    account = rows[0] || null;
  }
  if (!account) return { ok: false, error: 'channel_missing' };

  const sendOnce = async () => {
    const { id: extAccountId, token } = await findMetaCredentials(account);
    const rawExtId = String(item.external_id || '')
      .replace(/^fb_cmt_/, '')
      .replace(/^ig_cmt_/, '')
      .replace(/^fb_dm_/, '');
    if (!rawExtId) throw new PublishError('platform_error', 'Missing Meta object ID');

    if (item.source_type === 'meta_dm' && item.platform === 'facebook') {
      const recipientPsid = String(item.external_post_id || '').trim();
      if (!recipientPsid) throw new PublishError('platform_error', 'Missing Messenger recipient ID');
      await callGraph(`${extAccountId}/messages`, {
        access_token: token,
        messaging_type: 'RESPONSE',
        recipient: JSON.stringify({ id: recipientPsid }),
        message: JSON.stringify({ text: replyText }),
      });
      return true;
    }

    if (item.platform === 'instagram') {
      await callGraph(`${rawExtId}/replies`, { access_token: token, message: replyText });
      return true;
    }

    await callGraph(`${rawExtId}/comments`, { access_token: token, message: replyText });
    return true;
  };

  try {
    await sendOnce();
    return { ok: true };
  } catch (err) {
    if (err instanceof PublishError && err.code === 'reconnect_needed' && (await trySilentMetaRefresh(item.owner_id))) {
      try {
        await sendOnce();
        return { ok: true };
      } catch (retryErr) {
        return { ok: false, error: retryErr instanceof Error ? retryErr.message : 'meta_reply_failed' };
      }
    }
    return { ok: false, error: err instanceof Error ? err.message : 'meta_reply_failed' };
  }
}
