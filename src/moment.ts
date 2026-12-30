import { moment as bundled } from "obsidian";

/** Obsidian types its moment as a namespace, which hides that it can be called. */
export const moment = bundled as unknown as typeof bundled.default;
