import { useEffect, useMemo, useState } from 'react';
import { BarChart3, Download } from 'lucide-react';
import {
  fetchStatsCsvExport,
  fetchStatsReport,
  type ApiFetchFn,
} from '../api/attendanceApi.ts';
import { buildSeasonStatsPdfmeInputs } from '../services/stats.ts';
import type { StatsReport } from '../types.ts';
import { PdfmeExportMenu } from './PdfmeExportMenu.tsx';

export function StatsView({
  spaceId,
  spaceName,
  season,
  seasonLabel,
  isStaff,
  apiFetch,
  navigateToUri,
  locale = 'de',
}: {
  spaceId: string;
  spaceName: string;
  season: string;
  seasonLabel?: string;
  isStaff: boolean;
  apiFetch?: ApiFetchFn;
  navigateToUri?: (uriOrPath: string) => void;
  locale?: string;
}) {
  const isEn = locale.startsWith('en');
  const [fromDate, setFromDate] = useState('');
  const [toDate, setToDate] = useState('');
  const [report, setReport] = useState<StatsReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [groupTab, setGroupTab] = useState<'GROUP' | 'POSITION'>('GROUP');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    fetchStatsReport(
      spaceId,
      {
        season,
        from: fromDate ? new Date(`${fromDate}T00:00:00.000Z`).toISOString() : undefined,
        to: toDate ? new Date(`${toDate}T23:59:59.999Z`).toISOString() : undefined,
      },
      apiFetch
    )
      .then((data) => {
        if (active) setReport(data);
      })
      .catch((err) => {
        if (active) {
          setError(
            err instanceof Error ? err.message : 'Statistiken konnten nicht geladen werden.'
          );
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [spaceId, season, fromDate, toDate, apiFetch]);

  async function handleExportCsv() {
    try {
      const { filename, csv } = await fetchStatsCsvExport(
        spaceId,
        {
          season,
          from: fromDate ? new Date(`${fromDate}T00:00:00.000Z`).toISOString() : undefined,
          to: toDate ? new Date(`${toDate}T23:59:59.999Z`).toISOString() : undefined,
        },
        apiFetch
      );
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Export fehlgeschlagen.');
    }
  }

  const summary = useMemo(() => {
    if (!report) return null;
    let totalInvited = 0;
    let totalPresent = 0;
    let totalOpen = 0;
    for (const p of report.players) {
      totalInvited += p.invitedCount;
      totalPresent += p.presentCount;
      totalOpen += p.unansweredCount;
    }
    const avgRate = totalInvited > 0 ? (totalPresent / totalInvited) * 100 : 0;
    return { totalInvited, totalPresent, totalOpen, avgRate };
  }, [report]);

  const groups = groupTab === 'GROUP' ? report?.byGroup ?? [] : report?.byPosition ?? [];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-lg font-semibold text-sl-heading">
          {isEn ? 'Attendance Statistics' : 'Statistiken'}
        </h2>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex flex-wrap items-center gap-2 rounded-lg border border-sl-border bg-sl-surface px-3 py-1.5">
            <label className="text-xs text-sl-muted inline-flex items-center gap-1.5">
              <span>{isEn ? 'From' : 'Von'}</span>
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="px-2 py-1 text-xs font-mono tabular-nums rounded border border-sl-border bg-sl-canvas text-sl-heading"
              />
            </label>
            <label className="text-xs text-sl-muted inline-flex items-center gap-1.5">
              <span>{isEn ? 'To' : 'Bis'}</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="px-2 py-1 text-xs font-mono tabular-nums rounded border border-sl-border bg-sl-canvas text-sl-heading"
              />
            </label>
            {(fromDate || toDate) && (
              <button
                type="button"
                onClick={() => {
                  setFromDate('');
                  setToDate('');
                }}
                className="px-2 py-1 text-xs text-sl-accent hover:underline"
              >
                {isEn ? 'Reset' : 'Zurücksetzen'}
              </button>
            )}
          </div>

          {report && (
            <PdfmeExportMenu
              activeScopeType="space"
              spaceId={spaceId}
              fileName={`anwesenheit-statistik-${season.replace(/[^a-zA-Z0-9_-]/g, '_')}`}
              buildInputs={() =>
                buildSeasonStatsPdfmeInputs({
                  report,
                  spaceName,
                  seasonLabel: seasonLabel ?? season,
                  locale,
                })
              }
              locale={locale}
              label={isEn ? 'Season PDF Report' : 'Saisonbericht (PDF)'}
              apiFetch={apiFetch}
              navigateToUri={navigateToUri}
            />
          )}

          {isStaff && (
            <button
              type="button"
              onClick={handleExportCsv}
              className="min-h-[38px] px-3.5 py-2 rounded-lg bg-sl-accent hover:bg-sl-accent-hover text-xs font-semibold text-sl-accent-contrast inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>CSV Export</span>
            </button>
          )}
        </div>
      </div>

      {error && <p className="text-xs text-sl-danger-text">{error}</p>}

      {loading || !report ? (
        <div className="rounded-xl border border-sl-border bg-sl-surface p-10 text-center text-xs text-sl-muted">
          {isEn ? 'Calculating attendance metrics…' : 'Statistiken werden berechnet…'}
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            <section className="lg:col-span-4 rounded-xl border border-sl-border bg-sl-surface p-5 flex flex-col justify-between gap-4">
              <div className="space-y-1">
                <h3 className="text-sm font-semibold text-sl-heading">
                  {isEn ? 'Season Summary' : 'Saison-Zusammenfassung'}
                </h3>
                <p className="text-xs text-sl-muted">
                  {isEn ? 'Based on invited events only' : 'Berechnet auf Basis eingeladener Termine'}
                </p>
              </div>

              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-lg border border-sl-border bg-sl-canvas p-3">
                  <dt className="text-sl-muted">{isEn ? 'Avg. Rate' : 'Ø Quote'}</dt>
                  <dd className="mt-1 text-xl font-bold font-mono tabular-nums text-sl-success-text">
                    {summary ? `${summary.avgRate.toFixed(1)}%` : '0.0%'}
                  </dd>
                </div>
                <div className="rounded-lg border border-sl-border bg-sl-canvas p-3">
                  <dt className="text-sl-muted">{isEn ? 'Events' : 'Termine'}</dt>
                  <dd className="mt-1 text-xl font-bold font-mono tabular-nums text-sl-heading">
                    {report.totalEventsEvaluated}
                  </dd>
                </div>
                <div className="rounded-lg border border-sl-border bg-sl-canvas p-3">
                  <dt className="text-sl-muted">{isEn ? 'Members' : 'Mitglieder'}</dt>
                  <dd className="mt-1 text-xl font-bold font-mono tabular-nums text-sl-primary">
                    {report.players.length}
                  </dd>
                </div>
                <div className="rounded-lg border border-sl-border bg-sl-canvas p-3">
                  <dt className="text-sl-muted">{isEn ? 'Open Replies' : 'Offene Antw.'}</dt>
                  <dd className="mt-1 text-xl font-bold font-mono tabular-nums text-sl-warning-text">
                    {summary?.totalOpen ?? 0}
                  </dd>
                </div>
              </dl>
            </section>

            <section className="lg:col-span-8 rounded-xl border border-sl-border bg-sl-surface p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <BarChart3 className="w-4 h-4 text-sl-accent" />
                  <h3 className="text-sm font-semibold text-sl-heading">
                    {isEn ? 'Tag / Group Comparison' : 'Gruppierte Beteiligung'}
                  </h3>
                </div>

                <div className="flex items-center gap-1 p-1 rounded-lg bg-sl-canvas border border-sl-border">
                  <button
                    type="button"
                    onClick={() => setGroupTab('GROUP')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                      groupTab === 'GROUP'
                        ? 'bg-sl-elevated text-sl-heading'
                        : 'text-sl-muted hover:text-sl-heading'
                    }`}
                  >
                    {isEn ? 'Tags / Groups' : 'Gruppen / Tags'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setGroupTab('POSITION')}
                    className={`px-3 py-1 text-xs font-medium rounded-md transition-colors ${
                      groupTab === 'POSITION'
                        ? 'bg-sl-elevated text-sl-heading'
                        : 'text-sl-muted hover:text-sl-heading'
                    }`}
                  >
                    {isEn ? 'Positions' : 'Positionen'}
                  </button>
                </div>
              </div>

              {groups.length === 0 ? (
                <p className="text-xs text-sl-muted py-4">
                  {isEn ? 'No tag or position data available.' : 'Keine Gruppen- oder Positionsdaten vorhanden.'}
                </p>
              ) : (
                <div className="space-y-3.5">
                  {groups.map((g) => (
                    <div key={g.groupKey} className="space-y-1.5">
                      <div className="flex items-center justify-between text-xs gap-2">
                        <span className="font-semibold text-sl-heading truncate">
                          {g.groupKey}{' '}
                          <span className="text-sl-muted font-normal">
                            · {g.memberCount} {isEn ? 'Members' : 'Mitglieder'} ·{' '}
                            <span className="font-mono tabular-nums">{g.invitedSlots}</span>{' '}
                            {isEn ? 'invitations' : 'Einladungen'}
                          </span>
                        </span>
                        <span className="font-mono tabular-nums font-semibold text-sl-heading shrink-0">
                          {g.attendanceRatePercent.toFixed(1)}%
                        </span>
                      </div>
                      <div className="h-2 rounded-full bg-sl-canvas border border-sl-border overflow-hidden">
                        <div
                          className="h-full bg-sl-success transition-all"
                          style={{ width: `${Math.min(100, g.attendanceRatePercent)}%` }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>

          <section className="rounded-xl border border-sl-border bg-sl-surface overflow-hidden">
            <div className="px-5 py-4 border-b border-sl-border flex items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-sl-heading">
                {isEn
                  ? 'Attendance per Member (Invited Events Only)'
                  : 'Beteiligung pro Person (nur eingeladene Termine)'}
              </h3>
              <span className="px-2.5 py-0.5 rounded-md bg-sl-elevated border border-sl-border text-xs font-mono tabular-nums font-semibold text-sl-heading">
                {report.players.length}
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-sl-border text-sl-muted bg-sl-canvas">
                  <tr>
                    <th className="py-3 px-4 font-medium">{isEn ? 'Member' : 'Name'}</th>
                    <th className="py-3 px-3 font-medium">
                      {isEn ? 'Tags · Pos' : 'Tags · Pos'}
                    </th>
                    <th className="py-3 px-3 font-medium text-right">
                      {isEn ? 'Invited' : 'Eingel.'}
                    </th>
                    <th className="py-3 px-3 font-medium text-right text-sl-success-text">
                      {isEn ? 'Present' : 'Anw.'}
                    </th>
                    <th className="py-3 px-3 font-medium text-right text-sl-primary">
                      {isEn ? 'Inactive' : 'Inakt.'}
                    </th>
                    <th className="py-3 px-3 font-medium text-right text-sl-danger-text">
                      {isEn ? 'Absent' : 'Abw.'}
                    </th>
                    <th className="py-3 px-3 font-medium text-right text-sl-warning-text">
                      {isEn ? 'Open' : 'Offen'}
                    </th>
                    <th className="py-3 px-4 font-medium text-right">
                      {isEn ? 'Rate' : 'Quote'}
                    </th>
                    <th className="py-3 px-4 font-medium text-right">Check-In</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-sl-border">
                  {report.players.map((p) => {
                    const groupPos = [p.tags.join(', '), p.position].filter(Boolean).join(' · ');
                    return (
                      <tr key={p.userUuid} className="hover:bg-sl-elevated/40">
                        <td className="py-3 px-4 font-semibold text-sl-heading whitespace-nowrap">
                          {p.trikotNummer && (
                            <span className="font-mono tabular-nums text-sl-muted font-normal mr-1.5">
                              #{p.trikotNummer}
                            </span>
                          )}
                          {p.vollerName}
                        </td>
                        <td className="py-3 px-3 text-sl-muted whitespace-nowrap">
                          {groupPos || '—'}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-sl-primary">
                          {p.invitedCount}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-sl-success-text">
                          {p.presentCount}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-sl-primary">
                          {p.inactiveCount}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-sl-danger-text">
                          {p.absentCount}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-sl-warning-text">
                          {p.unansweredCount}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums font-semibold text-sl-heading">
                          {p.attendanceRatePercent.toFixed(1)}%
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-sl-primary">
                          {p.checkinTotal > 0 ? `${p.checkinPresentCount}/${p.checkinTotal}` : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
      )}
    </div>
  );
}
