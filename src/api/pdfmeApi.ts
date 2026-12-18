import type { PdfmeTemplateInfo } from '../types.ts';

export interface PdfmeScopeContext {
  activeScopeType: 'user' | 'space';
  spaceId: string | null;
}

export function buildPdfmeExportBaseUrl(ctx: PdfmeScopeContext): string {
  if (ctx.activeScopeType === 'user' || !ctx.spaceId) {
    return '/api/v3/plugins/pdfme/me/export';
  }
  return `/api/v3/plugins/pdfme/spaces/${encodeURIComponent(ctx.spaceId)}/export`;
}

/**
 * Lädt alle für `attendance` freigegebenen pdfme-Vorlagen (hierarchie- & grant-übergreifend).
 * Ist `pdfme` nicht installiert oder nicht aktiv (`404`/`403`), wird still ein leeres Array zurückgegeben.
 */
export async function fetchPdfmeTemplatesForAttendance(
  ctx: PdfmeScopeContext
): Promise<{ available: boolean; templates: PdfmeTemplateInfo[] }> {
  const url = `${buildPdfmeExportBaseUrl(ctx)}/templates?module=attendance`;
  try {
    const res = await fetch(url, {
      credentials: 'include',
      headers: { 'X-Requested-With': 'XMLHttpRequest' },
    });
    if (res.status === 404 || res.status === 403) {
      return { available: false, templates: [] };
    }
    if (!res.ok) {
      return { available: false, templates: [] };
    }
    const data = (await res.json()) as { templates?: PdfmeTemplateInfo[] };
    return {
      available: true,
      templates: Array.isArray(data.templates) ? data.templates : [],
    };
  } catch {
    return { available: false, templates: [] };
  }
}

/**
 * Option A: Direktes serverseitiges PDF-Rendering und Browser-Download über `SidelineOS-pdfme`.
 */
export async function exportDirectPdfViaPdfme(
  ctx: PdfmeScopeContext,
  params: {
    templateId: string;
    fileName: string;
    inputs: Record<string, unknown>[];
  }
): Promise<{ fileName: string; pageCount: number; byteLength: number }> {
  const url = `${buildPdfmeExportBaseUrl(ctx)}/templates/${encodeURIComponent(params.templateId)}/render`;
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({
      fileName: params.fileName,
      inputs: params.inputs,
    }),
  });

  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { fehler?: string };
    throw new Error(err.fehler ?? `PDF-Export fehlgeschlagen (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as {
    pdfBase64: string;
    fileName: string;
    pageCount?: number;
    byteLength?: number;
  };

  if (typeof window !== 'undefined' && data.pdfBase64) {
    const bin = atob(data.pdfBase64);
    const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    const blobUrl = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const link = document.createElement('a');
    link.href = blobUrl;
    link.download = data.fileName || `${params.fileName}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(blobUrl), 10_000);
  }

  return {
    fileName: data.fileName || `${params.fileName}.pdf`,
    pageCount: data.pageCount ?? 1,
    byteLength: data.byteLength ?? 0,
  };
}

/**
 * Option C: Legt einen 30-Minuten-Handoff in `SidelineOS-pdfme` an und liefert den Zielpfad
 * (`/modules/pdfme?handoff=...` bzw. `openQuery`).
 */
export async function createPdfmeHandoff(
  ctx: PdfmeScopeContext,
  params: {
    templateId: string;
    fileName: string;
    inputs: Record<string, unknown>[];
  }
): Promise<{ handoffId: string; openQuery: string; targetPath: string }> {
  const url = `${buildPdfmeExportBaseUrl(ctx)}/handoffs`;
  const res = await fetch(url, {
    method: 'POST',
    credentials: 'include',
    headers: {
      'Content-Type': 'application/json',
      'X-Requested-With': 'XMLHttpRequest',
    },
    body: JSON.stringify({
      templateId: params.templateId,
      sourceModule: 'attendance',
      fileName: params.fileName,
      inputs: params.inputs,
    }),
  });

  if (!res.ok) {
    const err = (await res.json().catch(() => ({}))) as { fehler?: string };
    throw new Error(err.fehler ?? `PDF-Übergabe fehlgeschlagen (HTTP ${res.status}).`);
  }

  const data = (await res.json()) as { handoffId: string; openQuery: string };
  const query = data.openQuery || `?handoff=${encodeURIComponent(data.handoffId)}`;
  const targetPath =
    ctx.activeScopeType === 'space' && ctx.spaceId
      ? `/spaces/${encodeURIComponent(ctx.spaceId)}/modules/pdfme${query}`
      : `/modules/pdfme${query}`;

  return {
    handoffId: data.handoffId,
    openQuery: query,
    targetPath,
  };
}
