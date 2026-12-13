import { PluginOption } from "vite";
import { Debuger } from "./plugin/Debug/Log";
import { TypeComposerVitePlugin } from "./plugin";
import { Options } from "./typings";



/**
 * TypeComposer Vite Plugin
 * @param options Options for configuring the plugin
 * @default { assetsDir: 'src/assets', otimize: true, styles: { include: 'all' } }
 * @returns PluginOption
 */
export default function typeComposer(options: Options = {
  translation: {
    defaulLocale: 'en', Locales: ['en'], translationPath: 'src/translations',
    compiler: "STATIC"
  }
  , assetsDir: "src/assets", otimize: true, styles: { include: "all" }
}): PluginOption {
  Debuger.isDebug = (options.debugger !== undefined && options.debugger !== false);
  Debuger.config = options.debugger && typeof options.debugger === "object" ? options.debugger : {
    component: true, ref: true, route: true, service: true, style: true, template: true, tsx: true
  };
  Debuger.warn("Activate TypeComposer debugger");
  if (options.otimize) {
    Debuger.log("SISTEM", "activate otimize build");
  }
  return TypeComposerVitePlugin.plugin(options);
}
