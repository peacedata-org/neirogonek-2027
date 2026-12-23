import type { PartName, StoryName } from "../../shared.ts";
import { Guide } from "./guide.ts";
import { News } from "./news.ts";
import { Moment, type Air } from "./moment.ts";
import type { Ctx } from "./part.ts";
import { Party } from "./party.ts";

/** Какая часть готовит передачу */
export const OWNER: Record<StoryName, PartName> = {
  news: "news",
  missions: "party",
  awards: "party",
  moment: "moment",
  guide: "guide",
};

export const makeParts = (ctx: Ctx, air: Air, saved: Partial<Record<PartName, unknown>> = {}) => ({
  news: new News(ctx, saved.news),
  party: new Party(ctx, saved.party),
  moment: new Moment(air, saved.moment),
  guide: new Guide(),
});
