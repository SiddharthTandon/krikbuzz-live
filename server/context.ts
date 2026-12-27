import type { Ai } from "./ai/ai";
import type { Config } from "./config";
import type { Db } from "./db";
import type { Hub } from "./live/hub";
import type { Infra } from "./live/infra";
import type { MatchStates } from "./live/store";
import type { Simulator } from "./sim/simulator";

export interface Ctx {
  config: Config;
  db: Db;
  infra: Infra;
  hub: Hub;
  ai: Ai;
  sim: Simulator;
  states: MatchStates;
}
