import { CDP } from "./cdp.ts";

const cdp = await CDP.connectToPage();
const res = await cdp.send("Page.captureScreenshot", { format: "png" });
await Bun.write(process.argv[2] ?? "shot.png", Buffer.from(res.data, "base64"));
console.log("saved", process.argv[2] ?? "shot.png");
cdp.close();
process.exit(0);
