import { AppPage } from "@/app-page/AppPage";
import { Router } from "typecomposer";
import { TestPage } from "typecomposer-plugin/test/src/test-page/TestPage.js";

Router.create({
    routes: [
        {
            path: "app",
            component: AppPage
        },
        {
            path: "test",
            component: TestPage
        }

    ]
});