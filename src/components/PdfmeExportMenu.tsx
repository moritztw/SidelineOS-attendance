import { useEffect, useRef, useState } from 'react';
import { ChevronDown, Download, ExternalLink, FileText, Loader2 } from 'lucide-react';
import { emitPdfmeExportMetric, type ApiFetchFn } from '../api/attendanceApi.ts';
import {
  createPdfmeHandoff,
  exportDirectPdfViaPdfme,
  fetchPdfmeTemplatesForAttendance,
} from '../api/pdfmeApi.ts';
import type { PdfmeTemplateInfo } from '../types.ts';

export interface PdfmeExportMenuProps {
  activeScopeType: 'user' | 'space';
  spaceId: string | null;
  fileName: string;
  buildInputs: () => Record<string, unknown>[];
  locale?: string;
  label?: string;
  apiFetch?: ApiFetchFn;
  navigateToUri?: (uriOrPath: string) => void;
  compact?: boolean;
}

export function PdfmeExportMenu({
  activeScopeType,
  spaceId,
  fileName,
  buildInputs,
  locale = 'de',
  label,
  apiFetch,
  navigateToUri,
  compact = false,
}: PdfmeExportMenuProps) {
  const isEn = locale.startsWith('en');
  const [templates, setTemplates] = useState<PdfmeTemplateInfo[] | null>(null);
  const [open, setOpen] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    let active = true;
    void fetchPdfmeTemplatesForAttendance({ activeScopeType, spaceId }).then((res) => {
      if (!active) return;
      setTemplates(res.available ? res.templates : []);
    });
    return () => {
      active = false;
    };
  }, [activeScopeType, spaceId]);

  useEffect(() => {
    if (!open) return;
    function handleOutsideClick(e: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    }
    document.addEventListener('mousedown', handleOutsideClick);
    return () => document.removeEventListener('mousedown', handleOutsideClick);
  }, [open]);

  if (!templates || templates.length === 0) {
    return null;
  }

  async function handleDirectDownload(tpl: PdfmeTemplateInfo) {
    setBusyKey(`render:${tpl.id}`);
    setError(null);
    setFeedback(null);
    try {
      const inputs = buildInputs();
      const res = await exportDirectPdfViaPdfme(
        { activeScopeType, spaceId },
        { templateId: tpl.id, fileName, inputs }
      );
      void emitPdfmeExportMetric(spaceId, apiFetch);
      setFeedback(
        isEn ? `PDF downloaded (${res.fileName}).` : `PDF erstellt (${res.fileName}).`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'PDF-Export fehlgeschlagen.');
    } finally {
      setBusyKey(null);
    }
  }

  async function handleHandoff(tpl: PdfmeTemplateInfo) {
    setBusyKey(`handoff:${tpl.id}`);
    setError(null);
    setFeedback(null);
    try {
      const inputs = buildInputs();
      const res = await createPdfmeHandoff(
        { activeScopeType, spaceId },
        { templateId: tpl.id, fileName, inputs }
      );
      void emitPdfmeExportMetric(spaceId, apiFetch);
      setOpen(false);
      if (navigateToUri) {
        navigateToUri(res.targetPath);
      } else if (typeof window !== 'undefined') {
        window.location.assign(res.targetPath);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Übergabe an pdfme fehlgeschlagen.');
    } finally {
      setBusyKey(null);
    }
  }

  const buttonLabel = label ?? (isEn ? 'PDF Export' : 'PDF-Export');

  return (
    <div ref={containerRef} className="relative inline-block">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className={`inline-flex items-center gap-1.5 rounded-lg border border-sl-border bg-sl-surface hover:bg-sl-elevated text-sl-heading font-medium whitespace-nowrap transition-colors ${
          compact ? 'min-h-[32px] px-2.5 py-1 text-[11px]' : 'min-h-[38px] px-3 py-2 text-xs'
        }`}
      >
        <FileText className="w-3.5 h-3.5 text-sl-accent shrink-0" />
        <span>{buttonLabel}</span>
        <ChevronDown className={`w-3.5 h-3.5 text-sl-muted transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>

      {open && (
        <div className="absolute right-0 mt-1.5 z-30 w-80 max-w-[90vw] rounded-xl border border-sl-border bg-sl-surface shadow-lg p-3 space-y-2.5">
          <div className="flex items-center justify-between gap-2 pb-1.5 border-b border-sl-border">
            <span className="text-xs font-semibold text-sl-heading">
              {isEn ? 'pdfme Templates' : 'pdfme-Vorlagen'}
            </span>
            <span className="text-[11px] font-mono tabular-nums text-sl-muted">
              {templates.length}
            </span>
          </div>

          <ul className="space-y-2 max-h-64 overflow-y-auto">
            {templates.map((tpl) => {
              const isRendering = busyKey === `render:${tpl.id}`;
              const isHandingOff = busyKey === `handoff:${tpl.id}`;
              const isBusy = busyKey !== null;

              return (
                <li
                  key={tpl.id}
                  className="rounded-lg border border-sl-border bg-sl-canvas/60 p-2.5 space-y-2"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-sl-heading truncate">
                      {tpl.name}
                    </div>
                    {tpl.description && (
                      <p className="text-[11px] text-sl-muted line-clamp-2">{tpl.description}</p>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleDirectDownload(tpl)}
                      className="flex-1 min-h-[30px] px-2 py-1 rounded-md bg-sl-accent hover:bg-sl-accent-hover text-sl-accent-contrast text-[11px] font-semibold inline-flex items-center justify-center gap-1 whitespace-nowrap disabled:opacity-50"
                    >
                      {isRendering ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <Download className="w-3 h-3" />
                      )}
                      <span>{isEn ? 'Direct PDF' : 'Direkt-PDF'}</span>
                    </button>

                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleHandoff(tpl)}
                      className="flex-1 min-h-[30px] px-2 py-1 rounded-md border border-sl-border bg-sl-surface hover:bg-sl-elevated text-sl-heading text-[11px] font-medium inline-flex items-center justify-center gap-1 whitespace-nowrap disabled:opacity-50"
                    >
                      {isHandingOff ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <ExternalLink className="w-3 h-3" />
                      )}
                      <span>{isEn ? 'Open in pdfme' : 'In pdfme öffnen'}</span>
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>

          {feedback && <p className="text-[11px] text-sl-success-text">{feedback}</p>}
          {error && <p className="text-[11px] text-sl-danger-text">{error}</p>}
        </div>
      )}
    </div>
  );
}
