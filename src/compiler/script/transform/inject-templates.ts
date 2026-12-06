import { writeFileSync } from "node:fs";
import { ProjectBuild } from "../../base/ProjectBuild";
import { FileInfo, ClassInfo } from "../../../typings";
import { Debuger } from "../../../plugin/Debug/Log";



export class InjectTemplates {

  constructor(private readonly project: ProjectBuild) { }

  private async injectImport(fileInfo: FileInfo, classInfo: ClassInfo) {
    const importPath = "./" + classInfo.className + ".template";
    fileInfo.sourceFile.addImportDeclaration({
      moduleSpecifier: importPath,
    });

  }

  private async injectTemplate(fileInfo: FileInfo, classInfo: ClassInfo) {
    const templatePath = fileInfo.pathFolder + "/" + classInfo.className + ".template";
    const info = this.project.getTemplate(templatePath);
    if (info && info.code) {
      const existingMethod = classInfo.classDeclaration.getInstanceMethod("template");
      if (existingMethod) {
        existingMethod.setBodyText(`return (${info.code});`);
      }
      else {
        classInfo.classDeclaration.addMethod({
          name: "template",
          isAsync: false,
          isStatic: false,
          returnType: "any",
          statements: [`return (${info.code});`],
        });
      }
    }
    if (Debuger.isDebug && Debuger.isOperationEnabled("TEMPLATE")) {
      const code = fileInfo.sourceFile.getFullText();
      const testFilePath = fileInfo.pathFolder + "/" + classInfo.className + ".test.tsx";
      writeFileSync(testFilePath, code, "utf-8");
    }
  }

  public async inject(fileInfo: FileInfo) {
    for await (const classInfo of fileInfo.classes) {
      if (classInfo.isComponent && classInfo.hasTemplate) {
        await this.injectImport(fileInfo, classInfo);
        await this.injectTemplate(fileInfo, classInfo);
      }
    }
  }
}
