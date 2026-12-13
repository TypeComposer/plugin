import { writeFileSync } from "node:fs";
import { ProjectBuild } from "../../base/ProjectBuild";
import { FileInfo, FileInfoScript, ClassInfo } from "../../../typings";
import { Debuger } from "../../../plugin/Debug/Log";
import { ClassDeclaration, ScriptKind } from "ts-morph";
import { TransformTsx } from "./transform-tsx";



export class InjectTemplates {

  constructor(private readonly project: ProjectBuild, private readonly transformTsx: TransformTsx) { }

  private async injectImport(fileInfo: FileInfo, classInfo: ClassInfo) {
    const importPath = "./" + classInfo.className + ".template";
    fileInfo.sourceFile.addImportDeclaration({
      moduleSpecifier: importPath,
    });

  }

  private hasRenderableContent(template: string): boolean {
    return template
      .replace(/<!--[\s\S]*?-->/g, "")
      .replace(/\{\s*\/\*[\s\S]*?\*\/\s*\}/g, "")
      .trim().length > 0;
  }

  private async injectTemplate(fileInfo: FileInfo, classInfo: ClassInfo, body?: string) {
    if (body !== undefined) {
      const existingMethod = classInfo.classDeclaration.getInstanceMethod("template");
      if (existingMethod) {
        existingMethod.setBodyText(body);
      }
      else {
        classInfo.classDeclaration.addMethod({
          name: "template",
          isAsync: false,
          isStatic: false,
          returnType: "any",
          statements: [body],
        });
      }
    }
    if (Debuger.isDebug && Debuger.isOperationEnabled("TEMPLATE")) {
      const code = fileInfo.sourceFile.getFullText();
      const testFilePath = fileInfo.pathFolder + "/" + classInfo.className + ".test.tsx";
      writeFileSync(testFilePath, code, "utf-8");
    }
  }

  public async inject(fileInfo: FileInfoScript): Promise<Set<ClassDeclaration>> {
    const convertedTemplates = new Set<ClassDeclaration>();
    for await (const classInfo of fileInfo.classes) {
      if (classInfo.isComponent && classInfo.hasTemplate) {
        const templatePath = fileInfo.pathFolder + "/" + classInfo.className + ".template";
        const template = this.project.getTemplate(templatePath)?.code;
        if (template && this.hasRenderableContent(template)) {
          const isolated = fileInfo.sourceFile.getScriptKind() === ScriptKind.TS || fileInfo.sourceFile.getScriptKind() === ScriptKind.JS;
          const body = isolated
            ? await this.transformTsx.transformExternalTemplate(fileInfo, classInfo, template)
            : `return (${template});`;
          await this.injectImport(fileInfo, classInfo);
          await this.injectTemplate(fileInfo, classInfo, body);
          if (isolated) convertedTemplates.add(classInfo.classDeclaration);
        } else {
          await this.injectTemplate(fileInfo, classInfo);
        }
      }
    }
    return convertedTemplates;
  }
}
