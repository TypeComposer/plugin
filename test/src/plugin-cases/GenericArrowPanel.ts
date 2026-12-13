import { Component, ref, refList } from "typecomposer";
import { TemplateImportChild } from "./TemplateImportComponents";

const shared = ref(3);

export class GenericArrowPanel extends Component {
  private readonly count = ref(1);
  private readonly items = refList(["a", "b"]);
  private readonly svg = `<defs>
    <clipPath id="${"clip"}"><path d="${"M0 0"}" transform="${"scale(1)"}"/></clipPath>
    <linearGradient id="${"gradient"}"><stop offset="0" stop-color="#f9dfa0"/></linearGradient>
  </defs>`;

  handleClick() {}

  template(): any {
    return "old template";
  }

  pick() {
    const first = <T>(items: T[]): T => items[0];
    return first(<string[]>["a", "b"]);
  }

}

class HiddenPanel extends Component {
  private readonly count = ref(2);
}
