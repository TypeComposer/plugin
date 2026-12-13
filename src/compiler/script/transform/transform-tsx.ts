import { ProjectBuild } from "../../base/ProjectBuild";
import { TransformStream } from "../../../utils/transform-stream";
import { ClassDeclaration, JsxAttribute, JsxOpeningElement, JsxSelfClosingElement, SyntaxKind, Node, JsxExpression, ts, CallExpression, Expression, Identifier, ScriptKind } from "ts-morph";
import { ClassInfo, FileInfo, FileInfoScript } from "../../../typings";
import { basename, join } from "node:path";
import { Debuger } from "../../../plugin/Debug/Log";
import { TransformRef } from "./transform-ref";
import { writeFileSync } from "fs";

type TransformationsType = { node: JsxExpression | JsxAttribute | Expression<ts.Expression>; newText: string; args: string[] };

export class TransformTsx {
  static files: Map<string, { path: string; className: string }> = new Map();
  public static readonly EXTENSION = ".template";

  constructor(readonly project: ProjectBuild) { }

  private async transformBindThis(fileInfo: FileInfo, originalClass?: ClassDeclaration) {
    const jsxAttributes = fileInfo.sourceFile.getDescendantsOfKind(SyntaxKind.JsxAttribute);
    for (const attr of jsxAttributes) {
      const initializer = attr.getInitializer();
      if (initializer && initializer.isKind(SyntaxKind.JsxExpression)) {
        const expression = initializer.getExpression();
        if (expression && expression.isKind(SyntaxKind.PropertyAccessExpression)) {
          const propAccess = expression.asKindOrThrow(SyntaxKind.PropertyAccessExpression);
          const text = propAccess.getText();
          if (text.startsWith("this.")) {
            const classDeclaration = originalClass ?? fileInfo.sourceFile.getFirstDescendantByKind(SyntaxKind.ClassDeclaration);
            if (classDeclaration) {
              const method = classDeclaration.getInstanceMethod(propAccess.getName());
              if (method) {
                attr.setInitializer(`{${text}.bind(this)}`);
              }
            }
          }
        }
      }
    }
  }

  public generateUniqueKey(text: string) {
    let key = "_c__tc_";
    let i = 1;
    while (text.includes(key)) {
      key = `_c__tc_${i++}_`;
    }
    return key;
  }

  private async transformAtributtesRef(jsxElements: (JsxSelfClosingElement | JsxOpeningElement)[]) {
    for await (const element of jsxElements) {
      const wasForgotten = (element as any).wasForgotten ? (element as any).wasForgotten() : false;
      if (wasForgotten) continue;
      const refAttr = element.getAttribute("ref");
      if (refAttr && refAttr.getKind() === SyntaxKind.JsxAttribute) {
        const jsxAttr = refAttr as JsxAttribute;
        const refValue = jsxAttr.getInitializer()?.getText();
        if (refValue) {
          const newRefValue = `{(e) => (${refValue.slice(1, -1)} = e)}`;
          try {
            jsxAttr.remove();
            element.addAttribute({ name: "ref", initializer: newRefValue });
          } catch (e) {
            continue;
          }
        }
      }
    }
  }

  private async transformAtributtesKey(expression: CallExpression<ts.CallExpression> | Node<ts.Node>, computedKey: string, transformations: TransformationsType[]) {
    const selfClosingElements = expression.getDescendantsOfKind(SyntaxKind.JsxSelfClosingElement) as JsxSelfClosingElement[];
    const openingElements = expression.getDescendantsOfKind(SyntaxKind.JsxOpeningElement) as JsxOpeningElement[];
    const jsxElements = [...selfClosingElements, ...openingElements];
    for await (const element of jsxElements) {
      const wasForgotten = (element as any).wasForgotten ? (element as any).wasForgotten() : false;
      if (wasForgotten) continue;
      const keyAttr = element.getAttribute("key");
      if (keyAttr && keyAttr.getKind() === SyntaxKind.JsxAttribute) {
        const jsxAttr = keyAttr as JsxAttribute;
        const keyValue = jsxAttr.getInitializer()?.getText().trim().replace(/^\{|\}$/g, '');
        if (keyValue) {
          const newKeyValue = `{${computedKey}.cache(${keyValue})}`;
          jsxAttr.replaceWithText(`key=${newKeyValue}`);
        }
      }
    }
  }

  public getFullRefText(id: Identifier): string {
    let node: Node = id;
    while (
      node.getParent()?.isKind(SyntaxKind.PropertyAccessExpression)
    ) {
      node = node.getParent()!;
      return node.getText();
    }
    return node.getText();
  }

  isSimpleRefExpression(expr: Expression): boolean {
    if (Node.isPropertyAccessExpression(expr)) {
      const type = expr.getType();
      return TransformRef.isRefType(type, undefined);
    }

    if (Node.isIdentifier(expr)) {
      const type = expr.getType();
      return TransformRef.isRefType(type, undefined);
    }

    return false;
  }

  // AQUI
  private async transformJsxCondition(
    fileInfo: FileInfo,
    project: ProjectBuild
  ) {
    const transformations: TransformationsType[] = [];

    for await (const classInfo of fileInfo.classes) {
      const method = classInfo.classDeclaration.getMethod("template");
      if (!method) continue;

      for (const jsxExpr of method.getDescendantsOfKind(SyntaxKind.JsxExpression)) {
        const expression = jsxExpr.getExpression();
        if (!expression) continue;

        if (
          Node.isCallExpression(expression) &&
          (expression.getExpression().getText() === "TypeComposer.computed"
            || expression.getExpression().getText() === "computed")
        ) {
          continue;
        }

        // 🚫 nunca mexer em funções
        if (
          expression.isKind(SyntaxKind.ArrowFunction) ||
          expression.isKind(SyntaxKind.FunctionExpression)
        ) {
          continue;
        }

        // 🚫 NÃO envolver ref simples
        if (this.isSimpleRefExpression(expression)) {
          continue;
        }

        const refs = new Set<string>();

        const identifiers = expression.getDescendantsOfKind(SyntaxKind.Identifier);
        for (const id of identifiers) {
          const type = id.getType();
          if (TransformRef.isRefType(type, undefined)) {
            refs.add(this.getFullRefText(id));
          }
        }

        if (!refs.size) continue;

        const originalText = expression.getText();
        const computedKey = this.generateUniqueKey(originalText);

        Debuger.log("TSX", "Transforming JSX Expression with Refs:", originalText);

        const finalText =
          `TypeComposer.computed((${computedKey}) => { return (${originalText}); })`;

        transformations.push({
          node: expression,
          newText: finalText,
          args: [computedKey],
        });
      }
    }

    const outermostTransformations = transformations.filter((transformation) => {
      const start = transformation.node.getStart();
      const end = transformation.node.getEnd();
      return !transformations.some((other) => {
        if (other === transformation) return false;
        return other.node.getStart() <= start && other.node.getEnd() >= end;
      });
    });

    const transformationsKeyAttrs: TransformationsType[] = [];

    for (const { node, newText, args } of outermostTransformations) {
      const wasForgotten = (node as any).wasForgotten ? (node as any).wasForgotten() : false;
      if (wasForgotten) continue;

      try {
        const newNode = node.replaceWithText(newText);
        await this.transformAtributtesKey(newNode, args[0], transformationsKeyAttrs);
      } catch (error) {
        Debuger.error("Unable to transform JSX expression:", error);
      }
    }
  }




  // TemplateExpression
  async transformTemplateExpression(fileInfo: FileInfo) {
    const sourceFile = fileInfo.sourceFile;

    const jsxExpressions = sourceFile.getDescendantsOfKind(
      SyntaxKind.JsxExpression
    );

    for (const jsxExpr of jsxExpressions) {
      const expr = jsxExpr.getExpression();
      if (!expr) continue;

      if (!Node.isTemplateExpression(expr)) continue;

      let hasRef = false;

      for (const span of expr.getTemplateSpans()) {
        const spanExpr = span.getExpression();

        const containsRef = spanExpr
          .getDescendants()
          .some(node => {
            if (!Node.isExpression(node)) return false;

            if (
              Node.isPropertyAccessExpression(node) &&
              Node.isCallExpression(node.getParent())
            ) {
              return false;
            }


            return TransformRef.isRefType(
              node.getType(),
              node.getSymbol()
            );
          });

        if (containsRef) {
          hasRef = true;
          break;
        }
      }

      if (!hasRef) continue;
      expr.replaceWithText(`TypeComposer.computed(() => ${expr.getText().replace(/^C`/, "`")})`);
    }
  }


  public async transform(fileInfo: FileInfo, convertedTemplates = new Set<ClassDeclaration>()) {
    await this.transformTemplateExpression(fileInfo);
    const selfClosingElements = fileInfo.sourceFile.getDescendantsOfKind(SyntaxKind.JsxSelfClosingElement) as JsxSelfClosingElement[];
    const openingElements = fileInfo.sourceFile.getDescendantsOfKind(SyntaxKind.JsxOpeningElement) as JsxOpeningElement[];
    const jsxElements = [...selfClosingElements, ...openingElements];
    await this.transformAtributtesRef(jsxElements);
    await this.transformBindThis(fileInfo);
    await this.transformJsxCondition(fileInfo, this.project);
    for await (const classInfo of fileInfo.classes) {
      if (!convertedTemplates.has(classInfo.classDeclaration)) {
        this.convertTemplate(classInfo.classDeclaration, this.project);
      }
    }

    if (Debuger.isDebug && Debuger.isOperationEnabled("TSX") && (jsxElements.length > 0 || openingElements.length > 0 || selfClosingElements.length > 0)) {
      const code = fileInfo.sourceFile.getFullText();
      const filePath = fileInfo.pathFolder + "/" + fileInfo.path.replace(/\\/g, "/").split("/").pop()?.replace(/\.[^/.]+$/, "") + ".tsx.test.tsx";
      writeFileSync(filePath, code, "utf-8");
    }
  }

  public async transformExternalTemplate(fileInfo: FileInfoScript, classInfo: ClassInfo, template: string): Promise<string> {
    const sourceFile = fileInfo.sourceFile;
    let alias = "__TypeComposerTemplateOwner";
    while (sourceFile.getFullText().includes(alias) || template.includes(alias)) alias += "_";
    let virtualClassName = "__TypeComposerTemplate";
    while (sourceFile.getFullText().includes(virtualClassName) || template.includes(virtualClassName)) virtualClassName += "_";
    const ownerType = sourceFile.addTypeAlias({
      name: alias,
      isExported: true,
      type: `InstanceType<typeof ${classInfo.className}>`,
    });
    try {
      // Expose local bindings only to the temporary TSX file, so ref types remain available.
      const localNames = new Set<string>();
      for (const statement of sourceFile.getVariableStatements()) {
        for (const declaration of statement.getDeclarations()) {
          const name = declaration.getNameNode();
          if (Node.isIdentifier(name)) localNames.add(name.getText());
          else {
            for (const element of name.getDescendantsOfKind(SyntaxKind.BindingElement)) {
              const binding = element.getNameNode();
              if (Node.isIdentifier(binding)) localNames.add(binding.getText());
            }
          }
        }
      }
      for (const declaration of [...sourceFile.getFunctions(), ...sourceFile.getClasses(), ...sourceFile.getEnums()]) {
        const name = declaration.getName();
        if (name) localNames.add(name);
      }
      const locals = [...localNames].map((name, index) => ({ name, alias: `${alias}_${index}` }));
      const localExports = locals.length ? sourceFile.addExportDeclaration({ namedExports: locals }) : undefined;
      try {
        let virtualPath = join(fileInfo.pathFolder, `.${basename(fileInfo.path)}.${classInfo.className}.template.tsx`);
        while (this.project.getSourceFile(virtualPath)) virtualPath += ".tsx";
        const imports = sourceFile.getImportDeclarations().map(declaration => declaration.getText()).join("\n");
        const modulePath = `./${basename(fileInfo.path)}`;
        const localImports = locals.map(local => `${local.alias} as ${local.name}`).join(", ");
        const prefix = `${imports}\nimport type { ${alias} } from ${JSON.stringify(modulePath)};\n` +
          (localImports ? `import { ${localImports} } from ${JSON.stringify(modulePath)};\n` : "") +
          `class ${virtualClassName} {\ntemplate(this: ${alias}) { return (`;
        const virtual = this.project.createSourceFile(virtualPath,
          `${prefix}${template}); }\n}`,
          { scriptKind: ScriptKind.TSX });
        try {
          const diagnostics = this.project.getProgram().compilerObject.getSyntacticDiagnostics(virtual.compilerNode);
          if (diagnostics.length) {
            const diagnostic = diagnostics[0];
            const offset = Math.max(0, (diagnostic.start ?? prefix.length) - prefix.length);
            const line = template.slice(0, offset).split("\n").length;
            throw new Error(`Invalid template ${classInfo.className}.template at line ${line}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`);
          }
          const virtualClass = virtual.getClassOrThrow(virtualClassName);
          const virtualInfo: FileInfoScript = {
            ...fileInfo,
            sourceFile: virtual,
            classes: [{ ...classInfo, classDeclaration: virtualClass }],
          };
          await this.transformTemplateExpression(virtualInfo);
          const elements = [
            ...virtual.getDescendantsOfKind(SyntaxKind.JsxSelfClosingElement),
            ...virtual.getDescendantsOfKind(SyntaxKind.JsxOpeningElement),
          ];
          await this.transformAtributtesRef(elements);
          await this.transformBindThis(virtualInfo, classInfo.classDeclaration);
          await this.transformJsxCondition(virtualInfo, this.project);
          this.convertTemplate(virtualClass, this.project);
          const body = virtualClass.getInstanceMethodOrThrow("template").getBodyText() ?? "";
          if (!this.project.enabledTemplate && (this.project.jsx === ts.JsxEmit.ReactJSX || this.project.jsx === ts.JsxEmit.ReactJSXDev)) {
            let reactName = "__TypeComposerReact";
            while (sourceFile.getFullText().includes(reactName)) reactName += "_";
            const result = ts.transpileModule(`function __template() { ${body} }`, {
              fileName: "template.tsx",
              reportDiagnostics: true,
              compilerOptions: {
                target: ts.ScriptTarget.ESNext,
                module: ts.ModuleKind.ESNext,
                jsx: ts.JsxEmit.React,
                jsxFactory: `${reactName}.createElement`,
                jsxFragmentFactory: `${reactName}.Fragment`,
              },
            });
            if (result.diagnostics?.length) {
              throw new Error(`Could not compile ${classInfo.className}.template: ${ts.flattenDiagnosticMessageText(result.diagnostics[0].messageText, "\n")}`);
            }
            const compiled = ts.createSourceFile("template.js", result.outputText, ts.ScriptTarget.ESNext);
            const fn = compiled.statements.find(ts.isFunctionDeclaration);
            if (!fn?.body) throw new Error(`Could not compile ${classInfo.className}.template`);
            sourceFile.addImportDeclaration({ namespaceImport: reactName, moduleSpecifier: "react" });
            return result.outputText.slice(fn.body.getStart(compiled) + 1, fn.body.getEnd() - 1);
          }
          return body;
        } finally {
          this.project.removeSourceFile(virtual);
        }
      } finally {
        localExports?.remove();
      }
    } finally {
      ownerType.remove();
    }
  }

  private convertTemplate(classDeclaration: ClassDeclaration, project: ProjectBuild) {
    const templateMethod = classDeclaration.getMethod("template");
    if (templateMethod) {
      const html = templateMethod.getBodyText()?.trim() || "";
      Debuger.error("\x1b[31m🔴 Template method already exists, removing itx\x1b[0m");
      templateMethod.remove();
      const templateCallback = classDeclaration.addMethod({
        name: "template",
        isAsync: false,
        isStatic: false,
        statements: [],
        parameters: [],
      });
      if (!project.enabledTemplate) {
        if (project.jsx === ts.JsxEmit.ReactJSX || project.jsx === ts.JsxEmit.ReactJSXDev) {
          const newCode = html.startsWith("return") ? html.replace(/^return\s*/, "").replace(/;$/, "") : html;
          templateCallback?.insertStatements(0, `createRoot(this).render(${newCode}); return null;`);
        }
      } else {
        const newCode = TransformStream.convertTsxToTypeComposer(html);
        templateCallback?.insertStatements(0, newCode ? `return (${newCode});` : html);
      }
    }
  }

  public getTagName(node: JsxSelfClosingElement | JsxOpeningElement): string {
    const symbol = node.getTagNameNode().getSymbol();
    if (symbol && symbol.getDeclarations()) {
      const declaration = symbol.getDeclarations()[0];
      if (declaration?.getKind() !== ts.SyntaxKind.IndexSignature) return node.getTagNameNode().getText();
    }
    return `"${node.getTagNameNode().getText()}"`;
  }

  public isTemplateFile(filePath: string) {
    return filePath.endsWith(TransformTsx.EXTENSION);
  }
}
