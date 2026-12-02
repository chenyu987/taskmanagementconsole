import ELK from "elkjs/lib/elk-api";
import ElkWorker from "elkjs/lib/elk-worker.min.js?worker";
import type { Elk } from "./mindmap";

/** 布局在 Web Worker 里算，节点多时也不卡界面；整个应用共用一个 worker */
let elk: Elk | undefined;
export function getElk(): Elk {
  elk ??= new ELK({ workerFactory: () => new ElkWorker() });
  return elk;
}
