import { Btn, Empty } from "@/ui/parts";
export default function NotFound() {
  return <main className="alone ground"><Empty icon="search" title="This is not here" tools={<Btn href="/">To the start</Btn>}>The page may have moved, or this belongs to another branch.</Empty></main>;
}
