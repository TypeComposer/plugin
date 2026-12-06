import assert from "node:assert/strict";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { after, before, test } from "node:test";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
let server;

before(async () => {
  server = await createServer({
    configFile: resolve(root, "vite.config.ts"),
    root,
    server: { middlewareMode: true },
    appType: "custom",
    logLevel: "silent",
  });
});

after(async () => {
  await server?.close();
});

async function transform(id) {
  const result = await server.transformRequest(id);
  assert.ok(result, `Vite did not transform ${id}`);
  return result.code;
}

test("TypeComposer Vite plugin integration", async (t) => {
  await t.test("transforms components, lifecycle, JSX, computed refs, and styles", async () => {
    const code = await transform("/src/app-page/AppPage.tsx");

    assert.match(code, /Component\.initComponent\(this, AppPage\)/);
    assert.match(code, /static TAG = "app-page"/);
    assert.match(code, /TypeComposer\.defineElement\(AppPage\.TAG, AppPage\)/);
    assert.match(code, /TypeComposer\.injectTemplate\(this\)/);
    assert.match(code, /this\.setAttribute\("tc-style", "app-page"\)/);
    assert.match(code, /TypeComposer\.createElement\("div"/);
    assert.match(code, /TypeComposer\.computed/);
    assert.match(code, /_c__tc_\.put\(this\.step\)/);
    assert.doesNotMatch(code, /return\s*\(\s*<div/);

    const style = await transform("/src/app-page/AppPage.scss");
    assert.ok(style.includes("[tc-style~=app-page] h1"));
    assert.ok(style.includes("color: yellow !important"));
  });

  await t.test("injects router and locale loaders into the entry module", async () => {
    const code = await transform("/src/main.ts");

    assert.match(code, /TypeComposerTranslations\.Locales = \[\s*"en",\s*"pt",\s*"es"/);
    assert.match(code, /TypeComposerTranslations\.registerTranslation\("pt"/);
    assert.match(code, /import "\/src\/router\/router\.ts"/);
    assert.match(code, /typecomposer\/theme\.css/);
  });

  await t.test("registers custom tags and transforms service injection and event bindings", async () => {
    const code = await transform("/src/plugin-cases/ServiceInjectionPanel.tsx");

    assert.match(code, /static TAG = "service-injection-panel"/);
    assert.match(code, /TypeComposer\.defineElement\(ServiceInjectionPanel\.TAG, ServiceInjectionPanel\)/);
    assert.match(code, /testService = TypeComposer\.inject\(TestService, InjectedType\.SELF, this\)/);
    assert.match(code, /this\.handleClick\.bind\(this\)/);
    assert.doesNotMatch(code, /@Register|@Inject/);
  });

  await t.test("injects external JSX templates into TypeScript components", async () => {
    const code = await transform("/src/plugin-cases/TemplatePanel.ts");

    assert.match(code, /TypeComposer\.defineElement\(TemplatePanel\.TAG, TemplatePanel\)/);
    assert.match(code, /TypeComposer\.createElement\("div"/);
    assert.match(code, /TypeComposer\.createElement\("span"/);
    assert.doesNotMatch(code, /return\s*\(\s*<div/);
  });

  await t.test("initializes typed refs and tracks refs inside computed values", async () => {
    const code = await transform("/src/plugin-cases/RefDefaultsPanel.ts");

    assert.match(code, /count = ref\(0\)/);
    assert.match(code, /profile = ref\(\{\s*name: "",\s*score: 0,\s*active: false,\s*tags: \[\]\s*\}\)/);
    assert.match(code, /score = computed\(\(_c__tc_\) => _c__tc_\.put\(this\.count\)\.value \+ 1\)/);
  });

  await t.test("adds new translation keys to every configured locale", async () => {
    const locales = ["en", "pt", "es"];
    const paths = locales.map((locale) => resolve(root, "src/translations", `${locale}.json`));
    const originalFiles = paths.map((path) => readFileSync(path, "utf8"));
    const key = "plugin_integration_test_phrase";

    try {
      const code = await transform("/src/plugin-cases/TranslationProbe.ts");
      assert.match(code, /t\("Plugin integration test phrase"\)/);

      for (const [index, path] of paths.entries()) {
        const translations = JSON.parse(readFileSync(path, "utf8"));
        assert.equal(translations[key], "Plugin integration test phrase", locales[index]);
      }
    } finally {
      for (const [index, path] of paths.entries()) {
        writeFileSync(path, originalFiles[index], "utf8");
      }
    }
  });

  await t.test("does not write debug snapshots when debugging is disabled", async () => {
    const snapshots = [
      "src/app-page/AppPage.tsx.test.tsx",
      "src/plugin-cases/ServiceInjectionPanel.tsx.test.tsx",
      "src/plugin-cases/TemplatePanel.test.tsx",
      "src/plugin-cases/TemplatePanel.tsx.test.tsx",
    ];

    for (const snapshot of snapshots) {
      assert.equal(existsSync(resolve(root, snapshot)), false, snapshot);
    }
  });
});
