import { randomBytes } from "node:crypto";
import { Redis } from "ioredis";
import { Engine } from "../engine/engine.js";
import { createService } from "../service/app.js";
import { createDemo } from "./app.js";

const key = () => randomBytes(18).toString("base64url");
const keys = { sdk: key(), dashboard: key() };
const redis = new Redis(process.env.REDIS_URL ?? "redis://127.0.0.1:6390");
createService(new Engine(redis, key()), keys).listen(4600, "127.0.0.1");
createDemo({ url: "http://127.0.0.1:4600", key: keys.sdk }).listen(4601, "127.0.0.1");
console.log(`demo login   http://127.0.0.1:4601   (ada@example.com / correct horse)`);
console.log(`dashboard    http://127.0.0.1:4600/#${keys.dashboard}`);
