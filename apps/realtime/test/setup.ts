import { emptyTestDatabase, pointAtTestDatabase } from "@incidex/core/testing";
import { beforeAll } from "vitest";

pointAtTestDatabase();
beforeAll(emptyTestDatabase);
