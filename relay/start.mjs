import { relay } from "./server.mjs";

const app = await relay({
  origin: process.env.SIMPRESENTARY_RELAY,
  secret: process.env.SIMPRESENTARY_RELAY_KEY,
  port: Number(process.env.PORT ?? 8787),
  assets: new URL("./public/", import.meta.url),
});
for (const signal of ["SIGINT", "SIGTERM"]) process.once(signal, () => void app.close());
