import { CheckCircle2, AlertTriangle, ExternalLink } from "lucide-react";

export interface GithubBackupSummaryData {
  timestamp: string;
  filesCount: number;
  commitSha: string;
  commitUrl: string;
  verified: boolean;
  changes: { added: string[]; modified: string[]; removed: string[]; incomplete: boolean } | null;
}

function FileList({ title, files, className }: { title: string; files: string[]; className: string }) {
  if (files.length === 0) return null;
  return (
    <div>
      <p className={`text-xs font-semibold ${className}`}>{title} ({files.length})</p>
      <ul className="mt-0.5 space-y-0.5">
        {files.map(f => (
          <li key={f} className="text-xs font-mono text-gray-700 break-all">{f}</li>
        ))}
      </ul>
    </div>
  );
}

export function GithubBackupSummary({ summary }: { summary: GithubBackupSummaryData }) {
  const when = new Date(summary.timestamp).toLocaleString("de-DE", { dateStyle: "short", timeStyle: "short" });
  const c = summary.changes;
  const total = c ? c.added.length + c.modified.length + c.removed.length : 0;

  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 space-y-2" data-testid="github-backup-summary">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <p className="text-sm font-semibold text-gray-800">Zusammenfassung letzter Upload ({when})</p>
        <a
          href={summary.commitUrl}
          target="_blank"
          rel="noreferrer"
          className="text-xs text-blue-600 hover:underline inline-flex items-center gap-1"
        >
          Auf GitHub ansehen <ExternalLink size={12} />
        </a>
      </div>

      {summary.verified ? (
        <p className="text-sm text-green-700 flex items-center gap-1.5">
          <CheckCircle2 size={14} className="shrink-0" />
          Von GitHub bestätigt: Upload vollständig übernommen ({summary.filesCount} Dateien gesichert).
        </p>
      ) : (
        <p className="text-sm text-orange-700 flex items-center gap-1.5">
          <AlertTriangle size={14} className="shrink-0" />
          GitHub hat den Upload nicht bestätigt. Bitte Backup erneut starten.
        </p>
      )}

      {!c ? (
        <p className="text-sm text-gray-600">Änderungsliste konnte nicht von GitHub geladen werden.</p>
      ) : total === 0 ? (
        <p className="text-sm text-gray-600">Keine Änderungen seit dem vorherigen Upload.</p>
      ) : (
        <details>
          <summary className="text-sm text-gray-700 cursor-pointer select-none">
            {c.added.length} neu · {c.modified.length} geändert · {c.removed.length} entfernt
            <span className="text-gray-500"> – Dateien anzeigen</span>
          </summary>
          <div className="mt-2 space-y-2 max-h-64 overflow-y-auto">
            <FileList title="Neu" files={c.added} className="text-green-700" />
            <FileList title="Geändert" files={c.modified} className="text-blue-700" />
            <FileList title="Entfernt" files={c.removed} className="text-red-700" />
            {c.incomplete && (
              <p className="text-xs text-gray-500">Liste gekürzt – vollständige Übersicht auf GitHub.</p>
            )}
          </div>
        </details>
      )}
    </div>
  );
}
