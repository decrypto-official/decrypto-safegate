export function PageHeader({
  title,
  lead,
  stats = [],
}: {
  title: string;
  lead: string;
  stats?: Array<{ label: string; value: string | number }>;
}) {
  return (
    <header>
      <h1 className="page-title">{title}</h1>
      <p className="lead">{lead}</p>
      {stats.length > 0 && <p className="stats">{stats.map((s) => (s.label === 'version' ? `version ${s.value}` : `${s.value} ${s.label}`)).join(' · ')}</p>}
    </header>
  );
}
