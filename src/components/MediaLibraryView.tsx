import React, { useMemo, useRef, useState } from 'react';
import { Folder, Plus, Send, Trash2, Upload } from 'lucide-react';
import type { TranslationBundle } from '../i18n/translations';
import type { Language, MediaAsset } from '../types/social';

interface MediaLibraryViewProps {
  t: TranslationBundle;
  lang: Language;
  onNotice: (message: string) => void;
  assets: MediaAsset[];
  onUseAsset: (asset: MediaAsset) => void;
  onAddAsset: (payload: {
    title: string;
    url: string;
    type: MediaAsset['type'];
    folder: string;
    aspectRatio: string;
    tags: string[];
  }) => Promise<boolean>;
  onUploadFile: (payload: {
    dataUrl: string;
    title: string;
    folder: string;
    aspectRatio: string;
    tags: string[];
  }) => Promise<boolean>;
  onDeleteAsset: (assetId: string) => Promise<void>;
  mayEdit: boolean;
}

const UPLOAD_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
const MAX_UPLOAD_MB = 5;

export const MediaLibraryView: React.FC<MediaLibraryViewProps> = ({
  t,
  lang,
  onNotice,
  assets,
  onUseAsset,
  onAddAsset,
  onUploadFile,
  onDeleteAsset,
  mayEdit,
}) => {
  const [folderFilter, setFolderFilter] = useState<string>('all');
  const [showModal, setShowModal] = useState(false);
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [folder, setFolder] = useState('Campaigns');
  const [type, setType] = useState<MediaAsset['type']>('image');
  const [aspectRatio, setAspectRatio] = useState('16:9');
  const [tagsText, setTagsText] = useState('');
  const [uploading, setUploading] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const folders = useMemo(() => {
    const set = new Set<string>();
    assets.forEach((a) => set.add(a.folder));
    return Array.from(set);
  }, [assets]);

  const filtered =
    folderFilter === 'all' ? assets : assets.filter((a) => a.folder === folderFilter);

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    if (!UPLOAD_TYPES.includes(file.type)) {
      onNotice(lang === 'ar' ? 'نوع الملف مش مدعوم. استخدم صورة JPG أو PNG أو WebP أو GIF.' : 'This file type is not supported. Use a JPG, PNG, WebP or GIF image.');
      return;
    }
    if (file.size > MAX_UPLOAD_MB * 1024 * 1024) {
      const size = (file.size / 1024 / 1024).toFixed(1);
      onNotice(
        lang === 'ar'
          ? `الصورة حجمها ${size} ميجا، والحد الأقصى ${MAX_UPLOAD_MB} ميجا. صغّرها وجرّب تاني.`
          : `This image is ${size} MB and the limit is ${MAX_UPLOAD_MB} MB. Make it smaller and try again.`
      );
      return;
    }
    setUploading(true);
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });
      await onUploadFile({
        dataUrl,
        title: file.name.replace(/\.[^.]+$/, '').slice(0, 120) || 'Uploaded Image',
        folder: folderFilter === 'all' ? 'Uploads' : folderFilter,
        aspectRatio: '16:9',
        tags: ['upload'],
      });
    } catch {
      onNotice(lang === 'ar' ? 'مش قادرين نقرا الملف ده. جرّب ملف تاني.' : 'This file could not be read. Try another one.');
    } finally {
      setUploading(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim() || !url.trim()) return;
    const tags = tagsText
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 15);
    const added = await onAddAsset({
      title: title.trim().slice(0, 120),
      url: url.trim().slice(0, 500),
      type,
      folder: (folder.trim() || 'General').slice(0, 60),
      aspectRatio: aspectRatio.slice(0, 20),
      tags,
    });
    if (!added) return;
    setTitle('');
    setUrl('');
    setTagsText('');
    setShowModal(false);
  };

  return (
    <>
      <div className="page-header">
        <div>
          <h1 className="page-title">{t.media.title}</h1>
          <p className="page-subtitle">{t.media.subtitle}</p>
        </div>
        {mayEdit ? <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <input
            ref={fileInputRef}
            type="file"
            accept={UPLOAD_TYPES.join(',')}
            style={{ display: 'none' }}
            onChange={handleFileChange}
          />
          <button
            id="media-upload-device-btn"
            className="btn btn-primary"
            disabled={uploading}
            onClick={() => fileInputRef.current?.click()}
          >
            <Upload size={15} /> {uploading ? '...' : t.actions.uploadDevice}
          </button>
          <button id="media-add-btn" className="btn btn-secondary" onClick={() => setShowModal(true)}>
            <Plus size={15} /> {t.actions.addMedia}
          </button>
        </div> : null}
      </div>

      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        <button
          className={`chip chip-btn ${folderFilter === 'all' ? 'selected' : ''}`}
          onClick={() => setFolderFilter('all')}
        >
          <Folder size={13} /> {t.media.allFolders}
        </button>
        {folders.map((f) => (
          <button
            key={f}
            className={`chip chip-btn ${folderFilter === f ? 'selected' : ''}`}
            onClick={() => setFolderFilter(f)}
          >
            <Folder size={13} /> {f}
          </button>
        ))}
        <span style={{ marginInlineStart: 'auto', fontSize: 12, color: 'var(--text-muted)' }}>
          {t.media.uploadHint}
        </span>
      </div>

      <div className="media-grid">
        {filtered.map((asset) => (
          <article key={asset.id} className="card media-card">
            <img src={asset.url} alt={asset.title} className="media-thumb" />
            <div style={{ padding: 14, display: 'flex', flexDirection: 'column', gap: 8, flex: 1 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                <span className="chip">{asset.folder}</span>
                <span className="mono" style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                  {asset.aspectRatio}
                </span>
              </div>
              <strong style={{ fontSize: 14.5 }}>{asset.title}</strong>
              <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                {(asset.tags || []).map((tag) => (
                  <span key={tag} style={{ fontSize: 11.5, color: 'var(--text-muted)' }}>
                    #{tag}
                  </span>
                ))}
              </div>
              {mayEdit ? <div style={{ display: 'flex', gap: 6, marginTop: 'auto', paddingTop: 6 }}>
                <button
                  className="btn btn-primary btn-sm"
                  style={{ flex: 1 }}
                  onClick={() => onUseAsset(asset)}
                >
                  <Send size={13} /> {t.actions.useInComposer}
                </button>
                <button
                  className="btn btn-danger-soft btn-sm"
                  onClick={() => onDeleteAsset(asset.id)}
                  aria-label={t.actions.delete}
                >
                  <Trash2 size={13} />
                </button>
              </div> : null}
            </div>
          </article>
        ))}
      </div>

      {showModal ? (
        <div className="modal-backdrop" onClick={() => setShowModal(false)}>
          <form className="modal-card" onSubmit={handleSubmit} onClick={(e) => e.stopPropagation()}>
            <h3 style={{ margin: '0 0 14px' }}>{t.actions.addMedia}</h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <label className="field">
                <span className="field-label">{t.media.assetTitle}</span>
                <input
                  className="input"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={120}
                />
              </label>
              <label className="field">
                <span className="field-label">{t.media.assetUrl}</span>
                <input
                  className="input"
                  required
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="https://... or /media/campaign-launch.jpg"
                  maxLength={500}
                />
              </label>
              <div className="grid-2">
                <label className="field">
                  <span className="field-label">{t.media.folder}</span>
                  <input
                    className="input"
                    value={folder}
                    onChange={(e) => setFolder(e.target.value)}
                    maxLength={60}
                  />
                </label>
                <label className="field">
                  <span className="field-label">{t.media.aspectRatio}</span>
                  <select
                    className="select"
                    value={aspectRatio}
                    onChange={(e) => setAspectRatio(e.target.value)}
                  >
                    <option value="16:9">16:9</option>
                    <option value="1:1">1:1</option>
                    <option value="4:5">4:5</option>
                    <option value="9:16">9:16 (Reels/TikTok)</option>
                  </select>
                </label>
              </div>
              <div className="grid-2">
                <label className="field">
                  <span className="field-label">{t.media.type}</span>
                  <select
                    className="select"
                    value={type}
                    onChange={(e) => setType(e.target.value as MediaAsset['type'])}
                  >
                    <option value="image">{t.media.image}</option>
                    <option value="video">{t.media.video}</option>
                  </select>
                </label>
                <label className="field">
                  <span className="field-label">{t.media.tags}</span>
                  <input
                    className="input"
                    value={tagsText}
                    onChange={(e) => setTagsText(e.target.value)}
                    placeholder="launch, promo, summer"
                  />
                </label>
              </div>
              <div style={{ display: 'flex', gap: 8, justifyContent: 'flex-end' }}>
                <button type="button" className="btn btn-subtle" onClick={() => setShowModal(false)}>
                  {t.actions.cancel}
                </button>
                <button type="submit" className="btn btn-primary">
                  {t.actions.save}
                </button>
              </div>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
};
