import { useRef, useState } from 'react';
import { Download, ExternalLink, FileText, Link2, Plus, Trash2, Upload } from 'lucide-react';
import type { CoreAttachmentBridgeAdapter, EventAttachment } from '../types.ts';

function formatFileSize(bytes: number | null): string {
  if (bytes === null || !Number.isFinite(bytes)) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function AttachmentAdapterPanel({
  eventId,
  attachments,
  canManage,
  isReadOnly = false,
  adapter,
  locale = 'de',
  onChanged,
}: {
  eventId: string;
  attachments: EventAttachment[];
  canManage: boolean;
  isReadOnly?: boolean;
  adapter: CoreAttachmentBridgeAdapter;
  locale?: string;
  onChanged: () => void;
}) {
  const isEn = locale.startsWith('en');
  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const allowEdit = canManage && !isReadOnly;

  async function handleAddLink(e: React.FormEvent) {
    e.preventDefault();
    if (!allowEdit || !title.trim() || !url.trim()) return;
    setSubmitting(true);
    setError(null);
    try {
      await adapter.addLink(eventId, { title: title.trim(), url: url.trim() });
      setTitle('');
      setUrl('');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fehler beim Speichern');
    } finally {
      setSubmitting(false);
    }
  }

  async function handleFileSelected(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !allowEdit) return;
    setUploading(true);
    setError(null);
    try {
      await adapter.uploadFile(eventId, file, title.trim() || file.name);
      setTitle('');
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload fehlgeschlagen');
    } finally {
      setUploading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  }

  async function handleDownload(att: EventAttachment) {
    setDownloadingId(att.id);
    setError(null);
    try {
      const { url: downloadUrl } = await adapter.getDownloadUrl(eventId, att.id);
      const link = document.createElement('a');
      link.href = downloadUrl;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.download = att.title;
      document.body.appendChild(link);
      link.click();
      link.remove();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Download fehlgeschlagen');
    } finally {
      setDownloadingId(null);
    }
  }

  async function handleRemove(attachmentId: string) {
    if (!allowEdit) return;
    setError(null);
    try {
      await adapter.remove(eventId, attachmentId);
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Fehler beim Entfernen');
    }
  }

  return (
    <section className="rounded-xl border border-sl-border bg-sl-surface p-5 space-y-4">
      <div className="flex items-center justify-between gap-4">
        <h3 className="text-base font-semibold text-sl-heading">
          {isEn ? 'Attachments & Links' : 'Anhänge & Links'}
        </h3>
        <span className="text-xs text-sl-muted font-mono tabular-nums">
          {attachments.length}
        </span>
      </div>

      {attachments.length > 0 && (
        <ul className="divide-y divide-sl-border border border-sl-border rounded-lg bg-sl-canvas overflow-hidden">
          {attachments.map((att) => {
            const isFile = att.kind === 'STORAGE_FILE' || att.kind === 'CORE_ATTACHMENT';
            const sizeLabel = formatFileSize(att.fileSizeBytes);
            return (
              <li
                key={att.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
              >
                <div className="min-w-0 flex items-center gap-2.5">
                  {isFile ? (
                    <FileText className="w-4 h-4 text-sl-accent shrink-0" />
                  ) : (
                    <Link2 className="w-4 h-4 text-sl-muted shrink-0" />
                  )}
                  <div className="min-w-0">
                    {att.kind === 'LINK' && att.url ? (
                      <a
                        href={att.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-sl-primary hover:text-sl-accent font-medium inline-flex items-center gap-1.5 truncate max-w-full"
                      >
                        <span className="truncate">{att.title}</span>
                        <ExternalLink className="w-3.5 h-3.5 shrink-0 text-sl-subtle" />
                      </a>
                    ) : (
                      <span className="text-sl-primary font-medium truncate block">
                        {att.title}
                      </span>
                    )}
                    <p className="text-xs text-sl-subtle truncate">
                      {att.kind === 'STORAGE_FILE'
                        ? [att.mimeType || (isEn ? 'File' : 'Datei'), sizeLabel]
                            .filter(Boolean)
                            .join(' · ')
                        : att.kind === 'CORE_ATTACHMENT'
                          ? 'Core-Attachment'
                          : att.url}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  {att.kind === 'STORAGE_FILE' && (
                    <button
                      type="button"
                      disabled={downloadingId === att.id}
                      onClick={() => void handleDownload(att)}
                      className="px-2.5 py-1.5 rounded-md border border-sl-border hover:border-sl-border-strong bg-sl-surface text-xs font-medium text-sl-primary hover:text-sl-heading inline-flex items-center gap-1.5 transition-colors disabled:opacity-45"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>{isEn ? 'Download' : 'Download'}</span>
                    </button>
                  )}
                  {allowEdit && (
                    <button
                      type="button"
                      onClick={() => void handleRemove(att.id)}
                      aria-label={isEn ? 'Remove attachment' : 'Anhang entfernen'}
                      className="p-1.5 rounded-md text-sl-muted hover:text-sl-danger-text hover:bg-sl-elevated transition-colors shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {attachments.length === 0 && !allowEdit && (
        <p className="text-xs text-sl-muted">
          {isEn
            ? 'No links or documents attached to this event yet.'
            : 'Noch keine Links oder Dokumente zu diesem Termin hinterlegt.'}
        </p>
      )}

      {allowEdit && (
        <div className="space-y-3">
          <form
            onSubmit={handleAddLink}
            className="grid grid-cols-1 sm:grid-cols-[1fr_1.2fr_auto] gap-2.5"
          >
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={isEn ? 'Title (e.g. Practice Plan)' : 'Titel (z. B. Trainingsplan)'}
              className="min-h-[40px] px-3 py-2 text-xs rounded-lg border border-sl-border bg-sl-canvas text-sl-heading placeholder:text-sl-subtle focus:outline-none focus:border-sl-accent"
            />
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder="Link (https://...)"
              className="min-h-[40px] px-3 py-2 text-xs rounded-lg border border-sl-border bg-sl-canvas text-sl-heading placeholder:text-sl-subtle focus:outline-none focus:border-sl-accent"
            />
            <button
              type="submit"
              disabled={submitting || !title.trim() || !url.trim()}
              className="min-h-[40px] px-4 py-2 rounded-lg bg-sl-accent hover:bg-sl-accent-hover text-xs font-semibold text-sl-accent-contrast inline-flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-45"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{isEn ? 'Add Link' : 'Link hinzufügen'}</span>
            </button>
          </form>

          {adapter.isStorageAvailable && (
            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-sl-border">
              <span className="text-xs text-sl-muted">
                {isEn
                  ? 'Upload PDF, image, or document directly to team storage'
                  : 'Datei (PDF, Bild, Dokument) direkt im Team-Speicher hinterlegen'}
              </span>
              <label className="min-h-[36px] px-3.5 py-1.5 rounded-lg border border-sl-border-strong bg-sl-elevated hover:text-sl-heading text-xs font-medium text-sl-primary inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap transition-colors">
                <Upload className="w-3.5 h-3.5" />
                <span>
                  {uploading
                    ? isEn
                      ? 'Uploading…'
                      : 'Lädt hoch…'
                    : isEn
                      ? 'Upload File'
                      : 'Datei hochladen'}
                </span>
                <input
                  ref={fileInputRef}
                  type="file"
                  disabled={uploading}
                  onChange={handleFileSelected}
                  className="sr-only"
                />
              </label>
            </div>
          )}
        </div>
      )}

      {error && <p className="text-xs text-sl-danger-text">{error}</p>}
    </section>
  );
}
