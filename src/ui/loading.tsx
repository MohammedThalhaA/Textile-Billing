import { shirtShape } from "./art";
import { vars } from "./parts";

/** A shirt is sewn: the needle runs round, the cloth comes, the buttons go on */
export function Sew() {
  const collar = "M70 40 82 30Q100 38 118 30L130 40 113 65 100 51 87 65Z";
  return (
    <svg className="sew" viewBox="16 26 168 156" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <mask id="sewn"><path className="run" pathLength={1} d={shirtShape} stroke="#fff" strokeWidth={12} /></mask>
      <g className="all">
        <path className="cloth" d={shirtShape} fill="var(--color-orange)" />
        <path className="thread" d={shirtShape} stroke="var(--thread, #fff)" strokeWidth={2.6} strokeDasharray="6 5" mask="url(#sewn)" />
        <g className="seams"><path d={collar} fill="#ff6a45" /><path d={`${collar}M100 51V177M114 92h20v20l-10 6-10-6zM27 116l21 8M173 116l-21 8`} stroke="#fff" strokeWidth={2.2} /></g>
        {[72, 94, 116, 138, 160].map((y, i) => <circle key={y} className="knob" style={vars({ "--i": i })} cx={94} cy={y} r={3.6} fill="#fff" />)}
        <g className="needle" style={vars({ "--path": `path('${shirtShape}')` })}><path d="M0 0 15-26" stroke="var(--needle, #fff)" strokeWidth={3} /><path d="M12.5-21.5 14-24" stroke="var(--eye, var(--color-ink))" strokeWidth={1.4} /><circle r={2.6} fill="var(--thread, #fff)" /></g>
      </g>
    </svg>
  );
}
export const SewLoading = ({ text = "Opening the shop" }: { text?: string }) => <main className="sew-screen" aria-busy="true"><Sew /><h2>{text}</h2></main>;
