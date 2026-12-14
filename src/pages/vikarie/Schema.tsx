import { ExternalLink } from 'lucide-react';

const SCHEMA_URL =
  import.meta.env.VITE_SCHEMA_URL ??
  'https://web.skola24.se/timetable/timetable-viewer/sundbyberg.skola24.se/Ursvikskolan/';

export default function Schema() {
  return (
    <div className="flex min-h-full flex-col p-3 sm:p-6">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-xl font-semibold" style={{ color: 'var(--text)' }}>
            Schema
          </h1>
          <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
            Ursvikskolan · Skola24
          </p>
        </div>

        <a
          href={SCHEMA_URL}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center justify-center rounded-md px-4 py-2 text-sm font-semibold text-white"
          style={{ background: 'var(--blue)' }}
        >
          <ExternalLink size={16} className="mr-2"/>Öppna i ny flik
        </a>
      </div>

      <div
        className="flex flex-1 overflow-hidden rounded-lg border"
        style={{ background: 'var(--bg-card)', borderColor: 'var(--border)' }}
      >
        <iframe
          title="Schema"
          src={SCHEMA_URL}
          className="min-h-[60dvh] w-full flex-1 border-0"
          loading="lazy"
        />
      </div>

      <p className="mt-3 text-xs" style={{ color: 'var(--text-muted)' }}>
      </p>
    </div>
  );
}
