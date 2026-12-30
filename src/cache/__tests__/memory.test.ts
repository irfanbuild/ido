import { MemoryCache } from "../memoryCache.ts";
import { cacheSuite } from "./cacheSuite.ts";

cacheSuite("in memory", async () => new MemoryCache());
