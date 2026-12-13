import { createServer } from "vite";
import typecomposer from "typecomposer-plugin";

const server = await createServer({
  configFile: false,
  plugins: [typecomposer({ debugger: false })],
  server: { middlewareMode: true },
  appType: "custom",
  logLevel: "silent",
});

try {
  const result = await server.transformRequest("/src/ReactPanel.ts");
  if (!result) throw new Error("Vite did not transform ReactPanel.ts");
  process.stdout.write(result.code);
} finally {
  await server.close();
}
