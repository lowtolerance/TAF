export interface ShareLinks {
  /** Public snapshot in the URL fragment. Never include credentials or private data. */
  href(state: unknown): string;
  read<T>(link: string, validate: (state: unknown) => state is T): T | undefined;
  read(link: string, validate: (state: unknown) => boolean): unknown;
}
/** Without a trusted public page URL, produces a portable fragment only. */
export function createShareLinks(options: {app: string; baseURL?: string; version?: number}): ShareLinks;
export interface PageShare {
  /** Display the link for an explicit copy or native share action. */
  open(state: unknown): void;
  /** Read the current fragment once the app has supplied its own validator. */
  read<T>(validate: (state: unknown) => state is T): T | undefined;
  read(validate: (state: unknown) => boolean): unknown;
}
