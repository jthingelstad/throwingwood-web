// A number that counts to its new value (web 3.1.25, src/ui/motion.ts): the chips in
// the top bar, the Locker and the Shop, and the end card's balance. The first value it
// shows is shown as it is, unless `from` says where to count from; each later value
// counts from the one before. Under Reduce Motion it is simply the new number.
//
//   <CountUp value={1240} from={1200} format={fmt} cls="lk-chips-n" test="…" />
import { localeFor } from "../../game/translate.ts";
import { useLayoutEffect, useRef } from "preact/hooks";
import { countTo } from "../motion.ts";

const plain = (n: any) => Number(n || 0).toLocaleString(localeFor("en-US"));

export function CountUp({
  value,
  from,
  format = plain,
  cls,
  test,
  tag = "span",
}: {
  value?: any;
  from?: any;
  format?: (...args: any[]) => any;
  cls?: any;
  test?: any;
  tag?: string;
}) {
  const el = useRef<any>(null);
  const last = useRef(from ?? value);
  const stop = useRef<any>(null);
  useLayoutEffect(() => {
    const start = last.current;
    last.current = value;
    stop.current?.();
    stop.current = countTo(el.current, start, value, { format });
  }, [value]);
  useLayoutEffect(() => () => stop.current?.(), []);
  const Tag = tag as any;
  // No children: the text is the count's alone, so a render never writes over it.
  return <Tag class={cls} data-test={test} ref={el} />;
}
