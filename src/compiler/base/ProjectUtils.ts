import { ClassDeclaration, Decorator, Project, ScriptKind, SourceFile, Symbol, SyntaxKind, ts, Node } from "ts-morph";
import path, { isAbsolute, join, resolve } from "node:path";
import { readdirSync, statSync, existsSync, readFileSync, utimesSync, realpathSync } from "node:fs";
import { ResolvedConfig, ViteDevServer } from "vite";
import { FileCache, FileInfo, IComponentInfo, Options, ProjectContext, TranslationOption } from "../../typings";
import { Debuger } from "../../plugin/Debug/Log";

export class ProjectUtils extends Project {
  public files: Map<string, FileInfo> = new Map<string, FileInfo>();
  private templateFiles = new Map<String, FileCache>();
  private styleFiles = new Map<String, FileCache>();
  public pathName: string;
  public mainPath: string = "";
  public rootPath: string = "";
  public typecomposerDir: string = "";
  public nodeModulesDir: string = "";
  public projectDir: string = "";
  public translationPath: string = "";
  public indexPath: string = "";
  public stylePath: string;
  public styleCode: string = "";
  public pathClassMain: string = "";
  public routerPath: string = "";
  public outputDir: string = "";
  public server: ViteDevServer | undefined;
  public tsconfigPath: string = "";
  public isLibMode: boolean = false;
  public cssCodeSplit: boolean = false;
  public isBuilding: boolean = false;
  public staticTags = new Set<string>();
  public dynamicTags = new Map<string, Set<string>>();
  public readonly components = new Map<string, { isStatic: boolean; info: Map<string, IComponentInfo> }>();
  public readonly enabledTemplate: boolean;
  public jsx: ts.JsxEmit;
  public context!: ProjectContext;

  constructor(public options: Options) {
    super({
      tsConfigFilePath: "tsconfig.json",
      skipAddingFilesFromTsConfig: false,
      //useInMemoryFileSystem: true,
    });
    const tsConfig = this.getCompilerOptions();
    this.jsx = tsConfig.jsx || ts.JsxEmit.None;
    this.enabledTemplate = tsConfig.jsx === ts.JsxEmit.Preserve || tsConfig.jsxFactory === "TypeComposer.createElement" || tsConfig.jsxFragmentFactory === "TypeComposer.Fragment";
    Debuger.log("SISTEM", "EnabledTemplate", this.enabledTemplate, tsConfig.jsx, " jsxFactory: ", tsConfig.jsxFactory, " jsxFragmentFactory: ", tsConfig.jsxFragmentFactory);
    this.pathName =
      this.getSourceFiles()
        .find((e) => e.getFilePath().includes("node_modules/typecomposer-plugin"))
        ?.getFilePath() || "";
    if (this.pathName != "") this.pathName = this.pathName.split("node_modules/typecomposer-plugin/")[0] + "node_modules/typecomposer-plugin/";
    this.stylePath = this.pathName + "public/style.scss";
  }


  deleteTemplate(filePath: string) {
    this.templateFiles.delete(filePath);
  }

  getTemplate(filePath: string): FileCache | undefined {
    const info = this.templateFiles.get(filePath);
    let timestamp = info ? info.timestamp : 0;
    let code = info ? info.code : "";
    if (existsSync(filePath)) {
      const stat = statSync(filePath);
      if (stat.mtimeMs > timestamp) {
        code = readFileSync(filePath, "utf-8");
        timestamp = stat.mtimeMs;
      }
    }
    const data = { code: code.trim(), className: path.basename(filePath).replace(".template", ""), timestamp };
    this.templateFiles.set(filePath, data);
    return data;
  }

  deleteStyle(filePath: string) {
    this.styleFiles.delete(filePath);
  }

  getStyle(filePath: string): FileCache | undefined {
    return this.styleFiles.get(filePath) || { code: "", className: "", timestamp: 0 };
  }

  putStyle(filePath: string, data: FileCache) {
    this.styleFiles.set(filePath, data);
  }

  validTag(tag: string, file: string): boolean {
    if (tag.includes("-") == false) return false;
    const d = this.dynamicTags.get(file);
    if (d && d.has(tag)) return true;
    const remove: string[] = [];
    for (const ds of this.dynamicTags.values()) {
      if (ds.has(tag)) {
        if (existsSync(file)) return false;
        else remove.push(file);
      }
    }
    for (const file of remove) this.dynamicTags.delete(file);
    return !this.staticTags.has(tag);
  }

  putTag(tag: string, file: string) {
    const d = this.dynamicTags.get(file);
    if (d) d.add(tag);
    else this.dynamicTags.set(file, new Set([tag]));
  }

  public async viteResolve(id: string, importer: string): Promise<string | null> {
    throw new Error("Method not implemented.");
  }

  public getFileInfo(pathName: string): FileInfo | undefined {
    return this.files.get(pathName);
  }

  public getFilesInfos(pathFolder: string) {
    return Array.from(this.files.values()).filter((e) => e.pathFolder == pathFolder);
  }

  public static sendServerUpdate(fileInfo: FileInfo) {
    const now = new Date();
    utimesSync(fileInfo.path, now, now);
  }

  public async invalidateModule(url: string) {
    const server = this.server;
    if (!server) {
      const now = new Date();
      utimesSync(url, now, now);
      return;
    }

    const filePath = url.replace(this.rootPath, "");
    const module = await server.moduleGraph.getModuleByUrl(filePath);
    if (module) {
      server.moduleGraph.invalidateModule(module);
      await server.transformRequest(filePath);
    }
  }

  protected async normalizeImport(pathName: string, code: string, scriptKind: ScriptKind) {
    const sourceFile: SourceFile = this.createSourceFile(pathName, code, { overwrite: true, scriptKind: scriptKind });
    for (const imp of sourceFile.getImportDeclarations()) {
      const oldModuleSpecifier = imp.getModuleSpecifierValue();

      const moduleSpecifier: string = (await this.viteResolve(imp.getModuleSpecifierValue(), sourceFile.getFilePath())) || imp.getModuleSpecifierValue();
      if (!moduleSpecifier.includes("node_modules/") && oldModuleSpecifier != moduleSpecifier) {
        imp.setModuleSpecifier(moduleSpecifier);
      }
    }
    return sourceFile;
  }

  private getDefineElements() {
    const sourceFiles = this.getSourceFiles();
    this.staticTags = new Set<string>();

    function getStaticTagValue(classDecl: ClassDeclaration): string | undefined {
      const tagProp = classDecl.getStaticMember("TAG");

      if (!tagProp) return;

      if (tagProp.getKindName() === "PropertyDeclaration") {
        const initializer = (tagProp as any).getInitializer?.();
        if (initializer && initializer.getKindName() === "StringLiteral") {
          return initializer.getLiteralValue();
        }
      }
      return;
    }

    for (const sourceFile of sourceFiles) {
      if (!sourceFile.getText().includes("TypeComposer.defineElement")) continue;
      const classDeclarations = sourceFile.getClasses();
      for (const classDeclaration of classDeclarations) {
        const tag = getStaticTagValue(classDeclaration);
        if (tag) this.staticTags.add(tag);
      }
    }
    return this.staticTags;
  }

  public async load_node_modules_dependencys() {
    const listDependencies: any[] = ["node_modules/typecomposer"];
    try {
      const items = readdirSync("node_modules");
      const packets = items
        .filter((item) => statSync(path.join("node_modules", item)).isDirectory() && item !== "." && item !== "..")
        .map((item) => path.join("node_modules", path.join(item, "package.json")))
        .filter((item) => existsSync(item));
      await Promise.all(
        packets.map((packageJsonPath) => {
          const packageJsonContent = readFileSync(packageJsonPath, "utf-8");
          const packageJson = JSON.parse(packageJsonContent);
          const dependencies = packageJson.dependencies || {};
          const devDependencies = packageJson.devDependencies || {};
          if (dependencies?.typecomposer || devDependencies?.typecomposer) listDependencies.push(packageJsonPath.replace("package.json", ""));
        })
      );
    } catch (error) {
      Debuger.error("error load_node_modules_dependencys: ", error);
    }
    for (const dependencies of listDependencies) {
      this.addSourceFilesAtPaths(join(dependencies, "**/*.{d.ts,js}"));
    }
    Debuger.warn("Project:Components ", this.getDefineElements().size);
  }

  public getSourceFileSymbol(symbol: Symbol | undefined): SourceFile | undefined {
    if (!symbol) return undefined;
    const realSymbol = symbol.getAliasedSymbol() ?? symbol;
    const [decl] = realSymbol.getDeclarations();
    if (!decl) return undefined;
    const sourceFile = decl.getSourceFile();
    if (sourceFile.getFilePath().endsWith(".d.ts")) {
      const originalFilePath = sourceFile.getFilePath().replace(/\.d\.ts$/, ".js");
      return this.addSourceFileAtPathIfExists(originalFilePath) || sourceFile;
    }
    return decl.getSourceFile();
  }

  // public async getImportInfo(sourceFile: SourceFile): Promise<ImportInfo[]> {
  //   const imports: ImportInfo[] = [];
  //   for await (const imp of sourceFile.getImportDeclarations()) {
  //     const moduleSpecifier: string = (await this.viteResolve(imp.getModuleSpecifierValue(), sourceFile.getFilePath())) || imp.getModuleSpecifierValue();

  //     for await (const named of imp.getNamedImports()) {
  //       const nameNode = named.getNameNode();
  //       const symbol = nameNode.getSymbol()?.getAliasedSymbol() ?? nameNode.getSymbol();
  //       if (!symbol) continue;
  //       const decl = symbol.getDeclarations()[0];
  //       imports.push({
  //         moduleSpecifier: moduleSpecifier,
  //         namedImport: named.getText(),
  //         symbol: symbol,
  //         moduleSourcePath: decl?.getSourceFile().getFilePath() || "",
  //         isDefaultImport: imp.getDefaultImport() != undefined,
  //       });
  //     }

  //     const ns = imp.getNamespaceImport();
  //     if (ns) {
  //       imports.push({
  //         moduleSpecifier: moduleSpecifier,
  //         namedImport: ns.getText(),
  //         moduleSourcePath: "",
  //         namespaceImport: ns.getText(),
  //         symbol: ns.getSymbol(),
  //         isDefaultImport: false,
  //       });
  //     }
  //   }
  //   for (const imp of imports) {
  //     if (imp.moduleSourcePath.includes("?v=")) imp.moduleSourcePath = imp.moduleSourcePath.split("?v=")[0];
  //   }
  //   return imports;
  // }

  public isClassFromModule(classDeclaration: ClassDeclaration, moduleName: string): boolean {
    const sourceFile = classDeclaration.getSourceFile();
    return sourceFile.getImportDeclarations().some((importDeclaration) => {
      return importDeclaration.getNamedImports().some((namedImport) => {
        return namedImport.getText() === classDeclaration.getName() && importDeclaration.getModuleSpecifierValue() === moduleName;
      });
    });
  }

  public static getScriptKind(filePath: string) {
    if (filePath.endsWith(".ts")) {
      return ScriptKind.TSX;
    } else if (filePath.endsWith(".tsx")) {
      return ScriptKind.TSX;
    } else if (filePath.endsWith(".js")) {
      return ScriptKind.JSX;
    } else if (filePath.endsWith(".jsx")) {
      return ScriptKind.JSX;
    }
    return ScriptKind.Unknown;
  }

  public static isScriptFile(filePath: string) {
    return filePath.endsWith(".ts") || filePath.endsWith(".tsx") || filePath.endsWith(".js") || filePath.endsWith(".jsx");
  }

  public reloadNodeModule(moduleName: string) {
    const server = this.server;
    if (!server) return;

    const modulePath = path.join(this.rootPath, "node_modules", ".vite/deps", `${moduleName}.js`);
    const modules = server.moduleGraph.getModulesByFile(modulePath);
    if (modules) {
      modules.forEach((module) => {
        server.moduleGraph.invalidateModule(module);
      });

      server.ws.send({
        type: "update",
        updates: Array.from(modules).map((module: any) => ({
          type: "js-update",
          path: module.url,
          acceptedPath: module.url,
          timestamp: Date.now(),
        })),
      });
    }
  }

  /**
   * Attempt to resolve the import/module/file where a decorator identifier
   * was declared or imported from.
   *
   * Returns either the import module specifier (e.g. 'my-lib') or the
   * absolute path to the source file that declares the decorator.
   */
  isDecoratorTypeComposer(decorator: Decorator): boolean {
    try {
      const expr = decorator.getExpression();
      // If the decorator is called like @Dec(...) the expression is a CallExpression
      const ident = Node.isCallExpression(expr) ? expr.getExpression() : expr;

      // Only identifiers and property access expressions can have symbols we care about
      if (!Node.isIdentifier(ident) && !Node.isPropertyAccessExpression(ident)) return false;

      const sym = ident.getSymbol();
      if (!sym) return false;

      const decls = sym.getDeclarations();
      for (const d of decls) {
        const importDecl = d.getFirstAncestorByKind(SyntaxKind.ImportDeclaration);
        if (importDecl) {
          // getModuleSpecifierValue returns the raw module string without quotes
          return importDecl.getModuleSpecifier().getLiteralText() === "typecomposer";
        }
      }

      // Fallback: return the file path where the symbol is declared
      if (decls.length > 0) return decls[0].getSourceFile().getFilePath().includes("typecomposer");
    } catch (e) {
      // ignore resolution errors
    }
    return false;
  }




  findExistingFile(
    root: string,
    candidates: string[],
  ): string | undefined {
    return candidates
      .map(file => resolve(root, file))
      .find(file => existsSync(file));
  }

  async configResolved(
    config: ResolvedConfig,
  ): Promise<ProjectContext> {
    const rootPath = realpathSync(config.root);

    const isBuilding = config.command === 'build';
    const isLibMode = Boolean(config.build.lib);

    const indexPath = this.findExistingFile(
      rootPath,
      ['index.html'],
    );

    const mainPath = this.findExistingFile(
      rootPath,
      [
        'src/main.ts',
        'src/main.tsx',
        'src/main.js',
        'src/main.jsx',
      ],
    );

    const tsconfigPath = this.findExistingFile(
      rootPath,
      [
        'tsconfig.app.json',
        'tsconfig.json',
      ],
    );

    const outputDir = isAbsolute(config.build.outDir)
      ? config.build.outDir
      : resolve(rootPath, config.build.outDir);

    const publicDir = config.publicDir
      ? resolve(rootPath, config.publicDir)
      : undefined;

    this.context = {
      command: config.command,
      mode: config.mode,
      isBuilding,
      isDev: config.command === 'serve',
      isProduction: config.isProduction,
      isLibMode,

      rootPath,
      projectDir: rootPath,
      indexPath,
      mainPath,
      tsconfigPath,
      outputDir,
      publicDir,

      cssCodeSplit:
        config.build.cssCodeSplit ??
        !isLibMode,
    };
    return this.context;
  }


  public getTranslationOption(): TranslationOption | undefined {
    if (!this.options.translation) return undefined;
    if (!this.options.translation.translationPath) { this.options.translation.translationPath = path.join(this.rootPath, "src", "translations"); }
    return this.options.translation;
  }

  public isMainFile(fileInfo: FileInfo): boolean {
    const mainPath = this.mainPath;
    if (!mainPath) return false;
    return fileInfo.path === mainPath;
  }

}


