import { mock } from "bun:test";

// `server-only` throws outside a React Server Components bundle; tests run server code directly.
mock.module("server-only", () => ({}));
