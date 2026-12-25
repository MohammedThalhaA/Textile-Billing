import { Icon } from "@/ui/parts";
export const Way = ({ at }: { at: 1 | 2 | 3 | 4 }) => (
  <ol className="way">{["Choose the file", "Match the columns", "Check and import"].map((w, i) => <li key={w} aria-current={at === i + 1 ? "step" : undefined}><b>{at > i + 1 ? <Icon name="check" w={3.4} /> : i + 1}</b>{w}</li>)}</ol>
);
