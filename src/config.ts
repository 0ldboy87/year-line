export type Kind = "project" | "event";
export type Shape = "circle" | "square" | "triangle" | "diamond";

export interface Category {
  name: string;
  color: string;
  shape: Shape;
  /** Folders whose notes belong here, unless the note names a category itself. */
  folders: string[];
  tags: string[];
}

/** What the plugin does with a status, whatever it is called. */
export type StatusRole = "idea" | "active" | "paused" | "done";

export interface Status {
  name: string;
  description: string;
  role: StatusRole;
}

/** Where a click on the calendar opens a note. */
export type OpenIn = "split" | "tab" | "same";

export interface Settings {
  openIn: OpenIn;
  statusKey: string;
  areaKey: string;
  areaFolder: string;
  areaPrefix: string;
  archiveFolder: string;
  statuses: Status[];
  startKey: string;
  eventEndKey: string;
  projectEndKey: string;
  sometimeKey: string;
  categoryKeys: string[];
  includeFolders: string[];
  excludeFolders: string[];
  dimFolders: string[];
  eventFolder: string;
  /** Keep events in a folder per year inside the event folder. */
  eventYears: boolean;
  eventTemplate: string;
  projectFolder: string;
  projectTemplate: string;
  projectPrefix: string;
  categories: Category[];
  hiddenCategories: string[];
  hiddenKinds: Kind[];
  /** Fade every project that is not active. */
  focus: boolean;
}

/** Name used to filter notes without a category. */
export const NO_CATEGORY = "";

export const DEFAULTS: Settings = {
  openIn: "split",
  statusKey: "status",
  areaKey: "area",
  areaFolder: "Areas",
  areaPrefix: "",
  archiveFolder: "Archive",
  statuses: [
    { name: "idea", role: "idea", description: "Might do this. Nothing promised." },
    { name: "active", role: "active", description: "Working on it now. Has a next action." },
    { name: "paused", role: "paused", description: "Deliberately stopped. Will come back to it." },
    { name: "done", role: "done", description: "Finished or dropped. Ready to archive." },
  ],
  startKey: "start-date",
  eventEndKey: "end-date",
  projectEndKey: "deadline",
  sometimeKey: "yl-sometime",
  categoryKeys: ["category", "area"],
  includeFolders: [],
  excludeFolders: ["Templates"],
  dimFolders: ["Archive"],
  eventFolder: "Events",
  eventYears: true,
  eventTemplate: "",
  projectFolder: "Projects",
  projectTemplate: "",
  projectPrefix: "",
  categories: [
    { name: "Work", color: "#4c6ef5", shape: "circle", folders: [], tags: [] },
    { name: "Personal", color: "#e8622c", shape: "square", folders: [], tags: [] },
    { name: "Health", color: "#17a06a", shape: "diamond", folders: [], tags: [] },
  ],
  hiddenCategories: [],
  hiddenKinds: [],
  focus: false,
};
