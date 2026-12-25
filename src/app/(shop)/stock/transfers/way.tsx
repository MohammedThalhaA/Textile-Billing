import { Icon } from "@/ui/parts";
/** Made, sent, receive, in stock. at = the step that is next */
export const Way = ({ at }: { at: number }) => (
  <ol className="steps-line">
    {["Made", "Sent", "Receive", "In stock"].map((name, i) => <li key={name} className={i + 1 < at ? "done" : i + 1 === at ? "now" : ""}><b>{i + 1 < at ? <Icon name="check" /> : i + 1}</b>{name}</li>)}
  </ol>
);
