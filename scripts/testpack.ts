import { SLObjPack } from "../src/utils/objpack.ts";
const q1 = JSON.parse((await Bun.file("C:/Users/nypd/AppData/Local/Temp/q1.txt").text()).trim());
const q2 = JSON.parse((await Bun.file("C:/Users/nypd/AppData/Local/Temp/q2.txt").text()).trim());
const body = JSON.parse(q1 + q2);
const lyr = body.queries.find((q: any) => q.operation === "lyrics");
const data = lyr.result.data;
console.log("data isArray:", Array.isArray(data), "len:", data.length, "el0 isArray:", Array.isArray(data[0]));
try {
  const out = new SLObjPack().unpack(data);
  const o = out as any;
  console.log("UNPACK OK — keys:", Object.keys(o));
  console.log("source:", o.source, "| Type:", o.Type, "| Content len:", o.Content?.length, "| first:", JSON.stringify(o.Content?.[0])?.slice(0,200));
} catch (e: any) {
  console.log("UNPACK FAILED:", e.message);
}
