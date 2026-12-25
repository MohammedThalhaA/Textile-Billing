import { Btn, Empty } from "@/ui/parts";
export default function Forbidden() {
  return <main className="alone"><Empty icon="lock" title="This page is not open for you" tools={<Btn href="/">To the start</Btn>}>Please ask the owner or the manager. This part may also be switched off in the settings.</Empty></main>;
}
