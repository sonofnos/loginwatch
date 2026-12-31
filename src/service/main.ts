import { Redis } from "ioredis";
import { Engine } from "../engine/engine.js";
import { createService } from "./app.js";

const need = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error(`${name} is not set`);
  return value;
};

const engine = new Engine(new Redis(need("REDIS_URL")), need("LOGINWATCH_SECRET"));
createService(engine, { sdk: need("SDK_KEY"), dashboard: need("DASHBOARD_KEY") })
  .listen(Number(process.env.PORT ?? 4600), process.env.HOST ?? "127.0.0.1");
