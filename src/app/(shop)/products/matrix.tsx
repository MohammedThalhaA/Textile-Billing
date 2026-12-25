type V = { size: string; colour: string; stock: number; reorder: number };
/** Pieces by colour and size at one look */
export function SizeMatrix({ sizes }: { sizes: V[] }) {
  const cols = [...new Set(sizes.map((v) => v.size))], rows = [...new Set(sizes.map((v) => v.colour))];
  if (cols.length < 2 && rows.length < 2) return null;
  return (
    <div className="matrix-box">
      <table className="matrix" aria-label="Pieces by colour and size" style={{ "--n": cols.length } as React.CSSProperties}>
        <thead><tr><th />{cols.map((c) => <th key={c}>{c || "One"}</th>)}</tr></thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r}><th title={r || undefined}>{r || "All"}</th>{cols.map((c) => { const v = sizes.find((x) => x.size === c && x.colour === r); return <td key={c} className={!v ? "gap-cell" : v.stock <= 0 ? "none" : v.stock < v.reorder ? "low" : ""}>{v ? v.stock : ""}</td>; })}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
