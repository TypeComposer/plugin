import { Component, ElementType } from "typecomposer";
import { TestButton } from "./components/TestButton";

export class TestPage extends Component {

    constructor(props?: ElementType<TestPage>) {
        super(props);
        // this.append(new TestButton());
    }



    onInit() {
        console.log("TestPage initialized");
    }

    onCreate() {
        console.log("TestPage created");
        // this.appendChild(new TestButton());
    }


}