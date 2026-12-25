export interface Plugin<Opts = any> {
  priority: number;
  canHandleResults(): boolean;
  hideFromSelection?: boolean;
  // getPersistentSettings?: () => any;
  label?: string;
  options?: Opts;

  initialize?(): Promise<void>;
  destroy?(): void;
  draw(persistentConfig: any, runtimeConfig?: any): Promise<void> | void;
  getIcon(): Element | undefined;
  download?(filename?: string): DownloadInfo | undefined;
  helpReference?: string;
}

/**
 * A plugin class, as passed to `Yasr.registerPlugin()`. Yasr creates one instance per results view with
 * `new PluginClass(yasr)`.
 */
export interface PluginConstructor {
  // `options` is left out: plugins may keep it private. `priority` may be a static member of the class instead
  new (yasr: any, ...args: any[]): Omit<Plugin<any>, "options" | "priority"> & { priority?: number };
  /** Priority of the plugin, when its instances have none */
  priority?: number;
  /** Default options of the plugin, merged with `plugins.<name>` of the Yasr configuration */
  defaults?: any;
}
export interface DownloadInfo {
  contentType: string;
  /**
   * File contents as a string or a data url
   */
  getData: () => string;
  filename: string;
  title: string;
}
