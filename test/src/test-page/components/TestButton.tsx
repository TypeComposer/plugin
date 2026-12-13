import { Component } from "typecomposer";


export class TestButton extends Component {


    onInit() {
        console.log("TestButton initialized");
        //@ ts-ignore
        // TypeComposer.injectTemplate(this);
    }

    onCreate() {
        console.log("TestButton created");
    }

    template() {
        console.log("TestButton template rendered");
        return <button>Test Button</button>;
    }
}