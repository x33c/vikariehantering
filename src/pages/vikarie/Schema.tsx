const SCHEMA_URL =
  import.meta.env.VITE_SCHEMA_URL ??
  'https://web.skola24.se/timetable/timetable-viewer/sundbyberg.skola24.se/Ursvikskolan/';

export default function Schema() {
  return (
    <div className="flex min-h-full flex-col p-3 sm:p-6">
      <div className="mb-4">
        <h1 className="text-xl font-semibold" style={{ color: 'var(--text)' }}>
          Schema
        </h1>
        <p className="text-sm" style={{ color: 'var(--text-muted)' }}>
          Ursvikskolan · Skola24
        </p>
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
    </div>
  );
}
