import { Component, Router } from "typecomposer";
import { TemplateImportChild } from "./TemplateImportComponents";

export class TemplateImportMergePanel extends Component {
  navigate(): void {
    Router.go("/");
  }
}
