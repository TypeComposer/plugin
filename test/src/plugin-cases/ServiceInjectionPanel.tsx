import { Component, Inject, InjectedType, Register } from "typecomposer";
import { TestService } from "../app-page/services/TestService";

@Register({ tag: "service-injection-panel" })
export class ServiceInjectionPanel extends Component {
  @Inject(InjectedType.SELF)
  testService!: TestService;

  handleClick(): void {}

  template() {
    return (
      <button onclick={this.handleClick}>
        {this.testService.getCount()}
      </button>
    );
  }
}
