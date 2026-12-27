export interface ProjectSource {
  /** Editor text with LF line breaks, without the original UTF-8 preamble. */
  text:string;
  /** Opaque revision for this path, content and file mode. */
  revision:string;
}

export interface ProjectSources {
  /** Sorted portable paths under src plus known root configuration and documentation, plus explicitly selected text assets. */
  list():string[];
  /** Reads up to 64 KiB of editor-compatible UTF-8. */
  read(path:string):ProjectSource;
  /** Replace an existing file using the revision returned by read or the previous save. */
  save(path:string,change:ProjectSource):ProjectSource;
}

/** Local development in a trusted checkout. Read-only unless writable is explicitly true. */
export function openProjectSources(options?:{
  directory?:string;
  writable?:boolean;
  /** Up to 16 existing .txt, .md or .json paths under assets/. No directory discovery. */
  assets?:readonly string[];
}):Readonly<ProjectSources>;
