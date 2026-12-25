import { ports } from "./hold.ts";

/** Порт проверки и девять следующих. Раздаёт их test/run.ts, а запустили одну руками, найдёт свободные сама */
export const PORT = Number(process.env.TEST_PORT) || ports();
