import {
  emptyTestDatabase,
  pointAtTestDatabase,
  setTestRealtimeSecret,
} from "@incidex/core/testing";
import { beforeAll } from "vitest";

pointAtTestDatabase();
// Tokens signed here (through core) are checked by the server processes the tests start.
setTestRealtimeSecret();
beforeAll(emptyTestDatabase);
